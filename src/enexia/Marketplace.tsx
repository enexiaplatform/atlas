import { AppMark, FilterField, StatusBadge } from './Design';
import { matchesFilter } from './interaction';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apps, type ActiveApp, type AppId } from './platform';
import { marketplace, type Catalog } from './sdk';
import { workspaceRequest, type Home } from './workspace';

type Props = { host: ActiveApp; home: Home; token?: string; back: () => void;
  launch: (id: ActiveApp) => void; allowed: readonly ActiveApp[]; busy: boolean };
export function Marketplace({ home, host, token, back, launch, allowed, busy }: Props) {
  const owner = home.role === 'owner';
  const client = useMemo(() => marketplace(apps, host, home.active, home.revision,
    (input, signal) => workspaceRequest(host, token, input, signal)), [host, token, home.active, home.revision]);
  const [catalog, show] = useState<Catalog>();
  const [query, search] = useState('');
  const [filter, choose] = useState('All');
  const [pending, confirm] = useState<ActiveApp>();
  const returnFocus = useRef<ActiveApp | undefined>(undefined);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const buttons = useRef(new Map<ActiveApp, HTMLButtonElement>());
  useEffect(() => {
    if (pending) {
      returnFocus.current = pending;
      cancelButton.current?.focus();
    } else if (returnFocus.current) {
      buttons.current.get(returnFocus.current)?.focus();
      returnFocus.current = undefined;
    }
  }, [pending]);
  const [saving, wait] = useState(false);
  const [error, fail] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!owner) return;
    const load = new AbortController();
    void client.list(load.signal).then(data => { if (!load.signal.aborted) show(data); })
      .catch(() => { if (!load.signal.aborted) fail(true); });
    return () => { load.abort(); current.current?.abort(); };
  }, [client, owner]);
  async function save(id: ActiveApp) {
    if (!catalog || saving) return;
    const controller = new AbortController();
    current.current = controller;
    wait(true);
    try {
      await client.setInstalled(id, !catalog.installed.includes(id), controller.signal);
      if (!controller.signal.aborted) back();
    } catch {
      if (!controller.signal.aborted) { fail(true); wait(false); }
    }
  }
  const rows = (Object.keys(apps) as AppId[]).filter(id => {
    const app = apps[id];
    return (filter === 'All' || (filter === 'Preview') === !app.available)
      && matchesFilter(app.name + ' ' + app.purpose, query);
  });
  return <div className="en-market">
    <div className="em-line"><button type="button" disabled={busy || saving} onClick={back}>← Home</button>
      <strong>{home.organization} · {home.role}</strong></div>
    {error ? <p role="alert">Could not verify the current installation. Return home and check again.</p>
      : owner && !catalog ? <p role="status">Checking installed apps…</p>
      : pending ? <section>
        <h3>{catalog?.installed.includes(pending) ? 'Disable' : 'Enable'} {apps[pending].name} for {home.organization}?</h3>
        <p>{catalog?.installed.includes(pending)
          ? 'This stops organization access and connected workflows. Stored records and existing member assignments are retained.'
          : 'Existing member assignments take effect again. This does not grant access to unassigned members.'}</p>
        <div className="em-line"><button type="button" ref={cancelButton} disabled={saving} onClick={() => confirm(undefined)}>Cancel</button>
          <button type="button" disabled={saving} onClick={() => void save(pending)}>Confirm change</button></div>
      </section> : <>
        <div className="em-line">
          <FilterField label="Search apps" placeholder="Search by app or purpose" value={query} change={search} />
          <select aria-label="App availability" value={filter} onChange={e => choose(e.target.value)}>
            <option>All</option><option>Released</option><option>Preview</option>
          </select>
        </div>
        <p role="status">{rows.length ? rows.length + (rows.length === 1 ? ' application' : ' applications') : 'No matching applications.'}</p>
        {!rows.length && <button type="button" onClick={() => { search(''); choose('All'); }}>Reset filters</button>}
        <div className="em-grid">{rows.map(id => {
          const app = apps[id];
          const active = app.available && home.apps.some(item => item === id) && allowed.some(item => item === id);
          const installed = catalog?.installed.includes(id);
          const manage = owner && id !== host && app.available && catalog?.registered.includes(id);
          const status = !app.available ? 'Preview' : id === host ? 'Current'
            : manage ? installed ? 'Enabled' : 'Disabled' : active ? 'Available' : 'No access';
          return <article key={id} aria-label={app.name}>
            <div className="em-line"><AppMark name={app.name} />
              <StatusBadge tone={id === host ? 'current' : active ? 'active' : 'neutral'}>{status}</StatusBadge></div>
            <strong>{app.name}</strong>
            <p>{app.purpose}</p>
            <div className="em-line em-actions">
              {active && id !== host && <button type="button" disabled={busy} onClick={() => launch(id as ActiveApp)}>Open {app.name}</button>}
              {manage && <button type="button" ref={node => {
                const key = id as ActiveApp;
                if (node) buttons.current.set(key, node);
                else buttons.current.delete(key);
              }} disabled={busy} onClick={() => confirm(id as ActiveApp)}>
                {installed ? 'Disable' : 'Enable'} {app.name}</button>}
            </div>
          </article>;
        })}</div>
        <p>Only organization owners can manage released apps. Preview apps cannot be installed or opened.</p>
      </>}
  </div>;
}
