import { defineApps } from './sdk.ts';
/** Enexia shell v1. No dependency on a host router, storage, auth SDK or database. */
export const version = '18.0.0';

export const apps = defineApps({
  memoire: { name: 'Memoire', purpose: 'Sales and follow-up', available: true },
  atlas: { name: 'Atlas', purpose: 'Knowledge and evidence', available: true },
  helm: { name: 'Helm', purpose: 'Decisions', available: false },
  sentinel: { name: 'Sentinel', purpose: 'Market intelligence', available: false },
  forge: { name: 'Forge', purpose: 'Commitments', available: false },
  flow: { name: 'Flow', purpose: 'Automation', available: false },
});

export type AppId = keyof typeof apps;
export type ActiveApp = {
  [K in AppId]: typeof apps[K]['available'] extends true ? K : never
}[AppId];

// A host projects only presentation data. A display name is never a tenant key.
export type ShellContext = Readonly<{
  app: ActiveApp;
  workspace: string;
  identity: 'local' | 'demo' | 'signed-in';
  // Permission to offer a launch link only. The destination authenticates independently.
  launch: readonly ActiveApp[];
}>;

const localOrigins: Record<ActiveApp, string> = {
  memoire: 'http://localhost:4924',
  atlas: 'http://127.0.0.1:4173',
};

function active(id: AppId): id is ActiveApp {
  return Object.hasOwn(apps, id) && apps[id].available;
}

export function destination(
  context: ShellContext, target: AppId, mode: string, origin: string,
): string | null {
  if (mode !== 'enexia-local' || !active(context.app) || !active(target)
      || context.app === target || origin !== localOrigins[context.app]
      || !context.workspace?.trim() || !Array.isArray(context.launch)
      || !context.launch.includes(target)) return null;

  // Never derive a path, query, fragment or return URL from the current document.
  return localOrigins[target] + '/';
}

export function directory(context: ShellContext, mode: string, origin: string) {
  return (Object.keys(apps) as AppId[]).filter(active).map(id => ({
    id, ...apps[id], current: id === context.app,
    href: destination(context, id, mode, origin),
  }));
}
