import { useCallback, useEffect, useRef, useState } from 'react';
import { notificationId, type Inbox, type Setting } from '../../enexia/notifications.mjs';
import type { Dashboard } from '../../enexia/analytics.mjs';
import { notices, type AnalyticsSession } from './analytics';

const labels = { reviews: 'Atlas reviews due within 7 days', conflicts: 'Memoire links with conflicting evidence',
  checkin: 'Days since this quarter’s OKR update' };
const states = { clear: 'Below threshold', new: 'Unread', read: 'Read', mute: 'Muted', snooze: 'Paused until tomorrow UTC' };
type Props = { report: Dashboard; session: AnalyticsSession };

export function Notifications(props: Props) {
  const [open, toggle] = useState(false);
  return <section className="eg" aria-label="Notification and automation center">
    <div className="eb-row"><h3>Notifications &amp; automation</h3>
      <button type="button" aria-expanded={open} onClick={() => toggle(!open)}>
        {open ? 'Close alerts' : 'Open alerts'}</button></div>
    {open && <Rules {...props} />}
  </section>;
}

function Rules({ report: { workspaceId, revision, scope }, session: { host, token } }: Props) {
  const [inbox, show] = useState<Inbox>();
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [onlyNew, filter] = useState(false);
  const active = useRef<AbortController | null>(null);
  const sync = useCallback(async (setting?: Setting) => {
    if (active.current || document.hidden) return;
    const controller = new AbortController();
    active.current = controller;
    wait(true);
    const base = { schema: notificationId, workspaceId, revision, scope } as const;
    try {
      const next = await notices({ host, token }, setting ? { ...base, action: 'configure', ...setting }
        : { ...base, action: 'notifications' }, controller.signal);
      if (!controller.signal.aborted) { show(next); fail(false); }
    } catch {
      if (!controller.signal.aborted) { show(undefined); fail(true); }
    } finally {
      if (active.current === controller) { active.current = null; wait(false); }
    }
  }, [workspaceId, revision, scope, host, token]);
  useEffect(() => {
    const stop = () => { active.current?.abort(); active.current = null; };
    const refresh = () => {
      if (document.hidden) { stop(); show(undefined); }
      else void sync();
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => { stop(); window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [sync]);
  const unread = inbox?.items.filter(item => item.state === 'new').length ?? 0;
  return <>
    <p>My alerts · {scope === 'team' ? 'Workspace totals' : 'Personal activity'} · Checked every minute while open.
      OKR reminders start after a goal is saved.</p>
    <div className="eb-row">
      <strong role="status">{inbox ? unread + ' unread · ' + inbox.asOf + ' UTC' : busy ? 'Checking alerts…' : ''}</strong>
      <button type="button" disabled={busy} onClick={() => void sync()}>Refresh alerts</button>
      <button type="button" aria-pressed={onlyNew} onClick={() => filter(!onlyNew)}>Unread only</button>
    </div>
    {failed && <p role="alert">Unable to verify alerts. Refresh before changing settings again.</p>}
    {inbox?.items.filter(row => !onlyNew || row.state === 'new').map(({ rule, version, threshold, value, state }) => {
      const apply = (operation: Setting['operation'], n = 0) => void sync({ rule, version, operation, value: n });
      return <fieldset key={rule + version} className="en-rule" disabled={busy}>
        <legend>{labels[rule]}</legend>
        <div className="eb-row"><strong>{value} · {states[state]}</strong>
          {state === 'new' && <button type="button" onClick={() => apply('read', value)}>Mark read</button>}
          {state === 'mute' || state === 'snooze'
            ? <button type="button" onClick={() => apply('resume')}>Resume</button>
            : <>
              <button type="button" onClick={() => apply('snooze')}>Snooze today</button>
              <button type="button" onClick={() => apply('mute')}>Mute</button>
            </>}
        </div>
        <form className="eb-row" onSubmit={e => {
          e.preventDefault();
          apply('threshold', Number(new FormData(e.currentTarget).get('threshold')));
        }}>
          <label>Alert at or above<input type="number" name="threshold" min="1" max="99" required defaultValue={threshold} /></label>
          <button type="submit">Save and enable</button>
        </form>
      </fieldset>;
    })}
  </>;
}
