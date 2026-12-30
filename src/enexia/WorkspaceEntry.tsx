import './foundation.css';
import { useEffect, useState } from 'react';
import { apps, type ActiveApp } from './platform';
import { loadHome, type Organization, type Session } from './workspace';
import './switcher.css';

// Resolve the single-use hint once, outside React (including Strict Mode).
// Never mount the previous organization's shell while picking a destination.
export function WorkspaceEntry({ host, destination, session }: {
  host: ActiveApp; destination: Promise<Organization>; session: () => Promise<Session>;
}) {
  const [ready, setReady] = useState<{ org: Organization; login: Session }>();
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void Promise.all([destination, session()]).then(async ([org, login]) => {
      if (signal.aborted) return;
      const current = await loadHome(host, login.token, signal).catch(() => null);
      if (signal.aborted) return;
      if (current?.active === org.id) {
        window.location.replace(host === 'atlas' ? '/' : '/app/today');
      } else setReady({ org, login });
    }).catch(() => { if (!signal.aborted) fail(true); });
    return () => controller.abort();
  }, [destination, session, host]);
  return <main className="enx-entry">
    <div>
      <small>ENEXIA / {apps[host].name}</small>
      {failed ? <>
        <h1>Workspace unavailable</h1>
        <p role="alert">Return to Enexia Home and open a fresh link.</p>
      </> : ready ? <>
        <h1>{ready.org.name}</h1>
        <p>Sign in to confirm your membership. Continuing replaces any existing {apps[host].name} session in this browser.</p>
        <button type="button" disabled={busy} onClick={async () => {
          wait(true);
          try { await ready.login.switchTo(ready.org.id); } catch { fail(true); }
        }}>Continue with Enexia SSO</button>
      </> : <p role="status">Checking your workspace…</p>}
      <a href="/">Back to {apps[host].name}</a>
    </div>
  </main>;
}
