// Host-neutral SDK. Manifests are bundled data, never executable entry points.
export const sdkVersion = 1;
export type Manifest = Readonly<{ name: string; purpose: string; available: boolean }>;
export function defineApps<const T extends Record<string, Manifest>>(source: T): Readonly<T> {
  const names = new Set<string>();
  for (const [id, item] of Object.entries(source)) {
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(id) || Object.hasOwn(Object.prototype, id)
      || !item || Object.keys(item).sort().join() !== 'available,name,purpose'
      || typeof item.available !== 'boolean' || ![item.name,item.purpose].every(s =>
        typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= 100 && !/\p{Cc}/u.test(s))
      || names.has(item.name.toLowerCase())) throw Error('Invalid app manifest');
    names.add(item.name.toLowerCase());
    Object.freeze(item);
  }
  return Object.freeze(source);
}

export type Catalog = { revision: number; registered: string[]; installed: string[] };
type Transport = (input: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
export function marketplace(registry: Readonly<Record<string, Manifest>>, host: string,
  organization: string, revision: number, send: Transport) {
  const live = (id: string) => Object.hasOwn(registry, id) && registry[id].available;
  if (!live(host) || !organization || !Number.isSafeInteger(revision) || revision < 1) throw Error('Invalid host');
  let loaded: Catalog | undefined;
  let latest = 0;
  let spent = false;
  async function request(signal: AbortSignal, change?: { key: string; enabled: boolean }) {
    signal.throwIfAborted();
    const data = await send({ action: change ? 'installation' : 'catalog', expected: organization,
      revision, ...change }, signal) as Catalog;
    signal.throwIfAborted();
    if (!data || Object.keys(data).sort().join() !== 'installed,registered,revision'
      || data.revision !== revision + Number(!!change)
      || ![data.registered,data.installed].every(ids => Array.isArray(ids) && ids.includes(host)
        && ids.every(id => typeof id === 'string' && live(id)) && new Set(ids).size === ids.length)
      || data.installed.some(id => !data.registered.includes(id))
      || (change && data.installed.includes(change.key) !== change.enabled)) throw Error('Invalid app catalog');
    Object.freeze(data.registered);
    Object.freeze(data.installed);
    return Object.freeze(data);
  }
  return {
    async list(signal: AbortSignal) {
      if (spent) throw Error('Refresh workspace');
      const ticket = ++latest;
      loaded = undefined;
      const result = await request(signal);
      if (ticket !== latest) throw Error('Stale catalog');
      loaded = result;
      return loaded;
    },
    async setInstalled(key: string, enabled: boolean, signal: AbortSignal) {
      if (!loaded || key === host || !loaded.registered.includes(key) || typeof enabled !== 'boolean'
        || loaded.installed.includes(key) === enabled) throw Error('Unavailable app');
      // A lost response may still mean the issuer committed the change.
      // Require fresh Home data even when the transport rejects.
      const previous = loaded;
      spent = true;
      loaded = undefined;
      const result = await request(signal, { key, enabled });
      if (result.registered.length !== previous.registered.length
        || previous.registered.some(id => !result.registered.includes(id)
          || (id !== key && previous.installed.includes(id) !== result.installed.includes(id)))) {
        throw Error('Invalid app catalog');
      }
      return result;
    },
  };
}
