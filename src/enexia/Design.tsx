import { useEffect, useRef, type ReactNode } from 'react';
import { choiceIndex } from './interaction';
import './foundation.css';

export function PanelHeading({ id, title, close, closeLabel = 'Close', children }: {
  id: string; title: string; close: () => void; closeLabel?: string; children?: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const heading = ref.current;
    const panel = heading?.closest('dialog');
    if (panel?.open) {
      panel.scrollTop = 0;
      heading?.focus({ preventScroll: true });
    }
  }, [title]);
  return <div className="enx-heading">
    <span className="enx-symbol" aria-hidden="true"><i /><i /><i /><i /></span>
    <h2 tabIndex={-1} id={id} ref={ref}>{title}</h2>
    {children}
    <button type="button" className="enx-close" aria-label={closeLabel} title={closeLabel} onClick={close}>
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 4l12 12M16 4L4 16" /></svg>
    </button>
  </div>;
}

export function ChoiceGroup({ label, children }: { label: string; children: ReactNode }) {
  return <div role="group" aria-label={label} className="enx-choices" onKeyDown={event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const group = event.currentTarget;
    const items = Array.from(group.querySelectorAll<HTMLButtonElement>(':scope > button:enabled'));
    const next = choiceIndex(event.key, items.indexOf(event.target as HTMLButtonElement),
      items.length, getComputedStyle(group).direction === 'rtl');
    if (next !== null) { event.preventDefault(); items[next].focus(); }
  }}>{children}</div>;
}

export function FilterField({ label, placeholder, value, change }: {
  label: string; placeholder: string; value: string; change: (next: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  return <div className="enx-filter">
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="8" cy="8" r="5.7" /><path d="m12 12 5.5 5.5" />
    </svg>
    <input type="search" ref={field} aria-label={label} placeholder={placeholder} value={value}
      autoComplete="off" onChange={e => change(e.target.value)} />
    {value && <button type="button" aria-label={'Clear ' + label.toLowerCase()} onClick={() => {
      change(''); field.current?.focus();
    }}>Clear</button>}
  </div>;
}

export function AppMark({ name }: { name: string }) {
  return <span aria-hidden="true" className="enx-mark">{Array.from(name)[0]}</span>;
}

export function StatusBadge({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: 'neutral' | 'active' | 'current';
}) {
  return <span className="enx-badge" data-tone={tone}>{children}</span>;
}
