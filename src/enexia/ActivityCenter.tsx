import { PanelHeading, ChoiceGroup } from './Design';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { apps } from './platform';
import { entries, pinKey, snapshot, unread, type Release } from './activity';
import './activity.css';

type Props = {
  label: string; workspaceId?: string; token?: string; expiresAt?: number;
  onOpen: (assetId: string) => void;
};

// Each host supplies its own session. No exchange credential or destination URL enters the browser.
export function ActivityCenter({ workspaceId, token, expiresAt, label, onOpen }: Props) {
  const scope = useMemo(() => ({ workspaceId, token, expiresAt }), [workspaceId, token, expiresAt]);
  const [feed, setFeed] = useState<{ scope: typeof scope; items: Release[]; partial: boolean }>();
  const [shown, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [failure, setFailure] = useState(false);
  const current = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const sync = useCallback(async (row?: Release) => {
    if (document.hidden || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(true);
    const post = async (body: object) => {
      if (!scope.workspaceId && (!scope.token || !scope.expiresAt || Date.now() >= scope.expiresAt)) throw Error();
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (!scope.workspaceId) {
        headers.set('Authorization', 'Bearer ' + scope.token);
        headers.set('x-memoire-data-workspace', 'default');
      }
      const response = await fetch(scope.workspaceId ? '/api/enexia/inbox' : '/api/commercial?resource=enexia-center', {
        method: 'POST', cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
        credentials: scope.workspaceId ? 'same-origin' : 'omit', headers,
        body: JSON.stringify(body), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok) throw Error();
      return response.json();
    };
    try {
      if (row) {
        const { workspaceId, assetId, version, state } = row;
        await post({ action: 'read', workspaceId, assetId, version, kind: state });
      }
      const data = await post({ action: 'inbox', workspaceId: scope.workspaceId });
      const items = snapshot(data.items, scope.workspaceId);
      if (!controller.signal.aborted) {
        setFeed({ scope, items, partial: data.partial === true });
        setFailure(false);
      }
    } catch {
      if (!controller.signal.aborted) {
        setFeed(undefined);
        setFailure(true);
      }
    } finally {
      if (current.current === controller) {
        current.current = null;
        setBusy(false);
      }
    }
  }, [scope]);

  useEffect(() => {
    const clear = () => {
      current.current?.abort();
      current.current = null;
      dialog.current?.close();
      setFeed(undefined);
      setBusy(false);
    };
    const refresh = () => { void sync(); };
    const visibility = () => { if (document.hidden) clear(); else refresh(); };
    const expiry = expiresAt ? window.setTimeout(clear, Math.max(0, expiresAt - Date.now())) : undefined;
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('pagehide', clear);
    window.addEventListener('enexia-watches', refresh);
    document.addEventListener('visibilitychange', visibility);
    refresh();
    return () => {
      clear();
      window.clearTimeout(expiry);
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('enexia-watches', refresh);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [sync, expiresAt]);

  // Remove visible metadata at the UTC boundary even when a network retry is pending.
  useEffect(() => {
    if (!feed) return;
    const deadlines = feed.items.flatMap(r => r.reviewDate && r.state !== 'expired'
      ? [Date.parse(r.reviewDate) + 86400000] : []);
    if (!deadlines.length) return;
    const delay = Math.min(...deadlines) - Date.now();
    if (delay > 86400000) return;
    const timer = window.setTimeout(() => { setFeed(undefined); void sync(); }, Math.max(0, delay));
    return () => window.clearTimeout(timer);
  }, [feed, sync]);

  const active = feed?.scope === scope ? feed : undefined;
  if (!active && !shown) return null;
  const items = active?.items ?? [];
  const count = items.filter(unread).length;
  const list = entries(items, history);
  return <>
    <button type="button" className="enx-bell" aria-haspopup="dialog" aria-label={'Notifications · ' + count + ' unread'}
      onClick={() => { show(true); setHistory(false); dialog.current?.showModal(); void sync(); }}>
      <Bell size={18} aria-hidden="true" />{count > 0 && <span>{count}</span>}
    </button>
    <dialog ref={dialog} className="enx-center" aria-labelledby={heading}
      onClose={() => show(false)} onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}>
      <PanelHeading id={heading} title="Activity center" close={() => dialog.current?.close()} />
      <p>{label}</p>
      <div className="enx-line">
        <ChoiceGroup label="Activity view">
        <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>Notifications ({count})</button>
        <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>Activity</button>
        </ChoiceGroup>
        <button type="button" disabled={busy} onClick={() => void sync()}>Refresh</button>
      </div>
      <p role="status">{busy ? 'Checking access…' : failure ? 'Unable to verify activity. Refresh to retry.'
        : active?.partial ? 'Some watched versions could not be verified.' : !list.length
          ? history ? 'No recent activity.' : 'No notifications.' : history ? 'Newest first · UTC' : 'Unread first · UTC'}</p>
      <ol>{list.map(({ row, at, app, label: action }) => {
        const fresh = !history && unread(row);
        return <li key={pinKey(row) + action} data-unread={fresh}>
          <div className="enx-line"><small>{apps[app].name} · {action}</small>
            <time dateTime={at}>{at.slice(0, 16).replace('T', ' ')}</time></div>
          <strong>{row.title ?? 'Reference ' + row.assetId.slice(0, 8)} · v{row.version}</strong>
          <div className="enx-line">
            <button type="button" onClick={() => { dialog.current?.close(); onOpen(row.assetId); }}>
              {workspaceId ? 'Open asset' : 'View watches'}</button>
            {fresh && <button type="button" disabled={busy} onClick={() => void sync(row)}>Mark as read</button>}
            {!history && !fresh && <small>Read</small>}
          </div>
        </li>;
      })}</ol>
    </dialog>
  </>;
}
