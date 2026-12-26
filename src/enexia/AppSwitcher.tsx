import { WorkspaceHome, type WorkspaceProps } from './WorkspaceHome';
import { useId, useRef } from 'react';
import { directory, type ShellContext } from './platform';
import './switcher.css';

export function AppSwitcher({ context, workspace }: { context: ShellContext; workspace?: WorkspaceProps }) {
  return workspace && context.identity === 'signed-in'
    ? <WorkspaceHome context={context} workspace={workspace} />
    : <LocalSwitcher context={context} />;
}

function LocalSwitcher({ context }: { context: ShellContext }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const entries = directory(context, import.meta.env.MODE,
    typeof window === 'undefined' ? '' : window.location.origin);
  const paired = entries.some(entry => entry.href);
  return (
    <>
      <button type="button" className="enx-trigger" aria-haspopup="dialog"
        aria-label="Enexia apps" title="Enexia apps" onClick={() => dialog.current?.showModal()}>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <rect x="1" y="1" width="8" height="8" rx="2" />
          <rect x="11" y="1" width="8" height="8" rx="2" />
          <rect x="1" y="11" width="8" height="8" rx="2" />
          <rect x="11" y="11" width="8" height="8" rx="2" opacity=".55" />
        </svg>
      </button>
      <dialog className="enx-dialog" ref={dialog} aria-labelledby={title}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
        <div className="enx-heading">
          <h2 id={title}>Enexia apps</h2>
          <button type="button" aria-label="Close Enexia apps" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <p className="enx-context">
          {{ local: 'Local', demo: 'Demo', 'signed-in': 'Signed in' }[context.identity]}
          {' · '}<bdi>{context.workspace}</bdi>
        </p>
        {entries.map(({ id, name, purpose, current, href }) => {
          const label = <><span className="enx-mark" aria-hidden="true">{name[0]}</span>
            <span><strong>{name}</strong><small>{purpose}</small></span></>;
          return href ? (
            <a className="enx-row" key={id} href={href} target="_blank" rel="noopener noreferrer"
              referrerPolicy="no-referrer" aria-label={'Open ' + name + ' in a new tab'}>
              {label}<span aria-hidden="true">↗</span>
            </a>
          ) : (
            <div className="enx-row" key={id} aria-current={current ? 'true' : undefined}>
              {label}<span>{current ? 'Current' : 'Not linked'}</span>
            </div>
          );
        })}
        <p className="enx-note">{paired
          ? 'Local preview. Each app opens with its own account and workspace.'
          : 'Standalone mode. Your workspace stays in this app.'}</p>
      </dialog>
    </>
  );
}
