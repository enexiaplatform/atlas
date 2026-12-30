import { AppMark, PanelHeading } from './Design';
import { Marketplace } from './Marketplace';
import { useEffect, useId, useRef, useState } from 'react';
import { apps, type ActiveApp, type ShellContext } from './platform';
import { launchAddress, loadHome, workspaceRequest, type Home, type Session, type Shortcut } from './workspace';
import { Analytics, type AnalyticsSpace } from './Analytics';
import './switcher.css';

export type WorkspaceProps = Session & {
  shortcuts: Shortcut[];
  analytics?: (signal: AbortSignal) => Promise<AnalyticsSpace[]>;
};

export function WorkspaceHome({ context, workspace }: { context: ShellContext; workspace: WorkspaceProps }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef<AbortController | null>(null);
  const heading = useId();
  const [market, browse] = useState(false);
  const [spaces, analyze] = useState<AnalyticsSpace[]>();
  const [home, display] = useState<Home>();
  const [selected, select] = useState('');
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const chosen = home?.organizations.find(item => item.id === selected);
  const host = context.app;

  const visibleApps = home?.apps.filter(id => Object.hasOwn(apps, id) && apps[id].available
    && (id === host || context.launch.includes(id))) ?? [];
  function reset() {
    current.current?.abort();
    current.current = null;
    browse(false);
    analyze(undefined);
    select('');
    display(undefined);
    fail(false);
    wait(false);
  }
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    wait(true);
    try {
      await task(controller.signal);
    } catch {
      if (!controller.signal.aborted) { display(undefined); fail(true); }
    } finally {
      if (current.current === controller) { wait(false); current.current = null; }
    }
  }
  function refresh() {
    reset();
    void run(async signal => {
      const result = await loadHome(host, workspace.token, signal);
      if (!signal.aborted) display(result);
    });
  }
  function launch(target: ActiveApp) {
    if (!home || !context.launch.includes(target) || !home.apps.includes(target)) return;
    void run(async signal => {
      const data = await workspaceRequest(host, workspace.token, { action: 'launch', target,
        expected: home.active, revision: home.revision }, signal);
      if (signal.aborted) return;
      const link = document.createElement('a');
      link.href = launchAddress(data.href, window.location.origin);
      link.rel = 'noreferrer noopener';
      link.referrerPolicy = 'no-referrer';
      link.click();
      dialog.current?.close();
    });
  }
  useEffect(() => {
    const close = () => { reset(); dialog.current?.close(); };
    const hide = () => { if (document.hidden) close(); };
    if (dialog.current?.open) close();
    window.addEventListener('pagehide', close);
    document.addEventListener('visibilitychange', hide);
    return () => {
      current.current?.abort();
      window.removeEventListener('pagehide', close);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [host, workspace.token]);
  useEffect(() => {
    if (!home) return;
    const timer = window.setTimeout(() => dialog.current?.close(), 60000);
    return () => window.clearTimeout(timer);
  }, [home, spaces, market]);
  return <>
    <button type="button" className="enx-trigger" aria-haspopup="dialog" aria-label="Enexia apps"
      title="Enexia Home" onClick={() => { dialog.current?.showModal(); refresh(); }}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        {[1, 11].flatMap(x => [1, 11].map(y => <rect key={x + '-' + y} x={x} y={y} width="8" height="8" rx="2" />))}
      </svg>
    </button>
    <dialog ref={dialog} aria-labelledby={heading} className={spaces || market ? "enx-dialog enx-home ex-wide" : "enx-dialog enx-home"} onClose={reset}
      onKeyDown={event => event.stopPropagation()}>
      <PanelHeading id={heading} title={market ? 'App Marketplace' : spaces ? 'Unified analytics' : 'Enexia Home'}
        closeLabel="Close Enexia Home" close={() => dialog.current?.close()} />
      {error ? <div><p role="alert">Access changed or could not be verified.</p>
        <button className="ex-action" type="button" onClick={refresh}>Check again</button></div>
        : !home ? <p role="status">Checking your organization…</p> : market ?
          <Marketplace host={host} home={home} token={workspace.token} back={refresh}
            allowed={context.launch} launch={launch} busy={busy} /> : spaces ?
          <Analytics host={host} token={workspace.token} home={home} spaces={spaces} back={refresh} /> : <>
          <section className="ex-summary">
            <div><span>{apps[host].name} / {home.role}</span><h3>{home.organization}</h3>
              <p>{context.workspace}</p></div>
            <strong>{visibleApps.length}<small>{visibleApps.length === 1 ? 'app' : 'apps'}</small></strong>
          </section>
          <div className="ex-tools">
          {workspace.analytics && home.features?.includes('analytics') && <button type="button" disabled={busy}
            className="ex-analytics-open" onClick={() => void run(async signal => {
              const available = await workspace.analytics?.(signal);
              if (!available?.length) throw Error('No reporting workspace');
              if (!signal.aborted) analyze(available);
            })}><strong>Unified analytics</strong><span>View dashboard →</span></button>}
          <button type="button" className="ex-analytics-open" disabled={busy} onClick={() => browse(true)}>
            <strong>App Marketplace</strong><span>Browse apps →</span></button>
          </div>
          {workspace.shortcuts.length > 0 && <><h3>Quick actions</h3>
          <div className="ex-shortcuts">{workspace.shortcuts.map(item =>
            <button type="button" key={item.name} disabled={busy} onClick={() => {
              dialog.current?.close(); item.open();
            }}><strong>{item.name}</strong><small>{item.detail}</small></button>)}</div>
          </>}
          <h3>Applications</h3>
          {visibleApps.map(id => {
            const label = <><AppMark name={apps[id].name} />
              <span><strong>{apps[id].name}</strong><small>{apps[id].purpose}</small></span></>;
            return id === host
              ? <div className="enx-row" key={id} aria-current="true">{label}<span>Current</span></div>
              : <button className="enx-row" type="button" key={id} disabled={busy} onClick={() => launch(id)}
                aria-label={'Open ' + apps[id].name}>{label}<span>Open →</span></button>;
          })}
          {home.organizations.length > 1 && <section className="ex-switch">
            <label>Switch organization
              <select value={selected} disabled={busy} onChange={e => select(e.target.value)}>
                <option value="">Choose a sign-in destination</option>
                {home.organizations.filter(item => item.id !== home.active).map(item =>
                  <option value={item.id} key={item.id}>{item.name}</option>)}
              </select>
            </label>
            {chosen && <>
              <p>Save your work first. Switching to {chosen.name} replaces this app’s session and requires a new SSO check.</p>
              <button type="button" className="ex-action" disabled={busy}
                onClick={() => void run(() => workspace.switchTo(chosen.id))}>Sign in to {chosen.name}</button>
            </>}
          </section>}
          {busy && <p role="status">Checking access…</p>}
        </>}
    </dialog>
  </>;
}
