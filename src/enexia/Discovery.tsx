import { PanelHeading, ChoiceGroup } from './Design';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { apps, type ActiveApp } from './platform';
import { searchClient, sources, validTerm, type Space, type Hit } from './discovery';
import './discovery.css';

type Props = {
  host: ActiveApp; initial: string; scopes: Space[]; token?: string; expiresAt?: number;
  onAsset?: (id: string) => void;
};

export function Discovery({ host, initial, scopes, token, expiresAt, onAsset }: Props) {
  const client = useMemo(() => searchClient(host, token), [host, token]);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [term, setTerm] = useState('');
  const [workspace, setWorkspace] = useState(scopes.length === 1 ? scopes[0].id : '');
  const [filter, setFilter] = useState<ActiveApp | 'all'>('all');
  const [items, setItems] = useState<Hit[]>([]);
  const [status, setStatus] = useState('');
  const [notice, setNotice] = useState('');
  const query = term.trim();
  const authorized = scopes.some(w => w.id === workspace);
  const available = authorized && validTerm(query);
  const visible = items.filter(item => filter === 'all' || filter === item.source);
  function reset() {
    client.clear();
    setItems([]);
    setStatus('');
    setNotice('');
    setFilter('all');
  }
  useEffect(() => {
    const erase = () => {
      client.clear();
      setItems([]);
      setTerm('');
      dialog.current?.close();
    };
    const hide = () => { if (document.hidden) erase(); };
    const expiry = expiresAt ? window.setTimeout(erase, Math.max(0, expiresAt - Date.now())) : undefined;
    window.addEventListener('pagehide', erase);
    document.addEventListener('visibilitychange', hide);
    return () => {
      client.clear();
      window.clearTimeout(expiry);
      window.removeEventListener('pagehide', erase);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [client, expiresAt]);
  useEffect(() => {
    if (!items.length) return;
    const timer = window.setTimeout(() => {
      setItems([]);
      setStatus('Results expired. Search again to verify access.');
    }, 60000);
    return () => window.clearTimeout(timer);
  }, [items]);

  function search(value: string) {
    reset();
    if (!authorized || !validTerm(value) || (expiresAt && Date.now() >= expiresAt)) return;
    setStatus('Searching…');
    void client.run(workspace, value, hits => {
      setItems(hits ?? []);
      setStatus(!hits ? 'Search unavailable. Check your access and try again.'
        : hits.length ? '' : 'No matching titles in this workspace.');
    });
  }
  async function copy(hit: Hit) {
    try {
      await navigator.clipboard.writeText(hit.source === 'atlas'
        ? ['atlas', workspace, hit.id, hit.version].join(':') : hit.title);
      setNotice(hit.source === 'atlas' ? 'Reference copied. Paste it into Business Vault.' : 'Title copied.');
    } catch { setNotice('Clipboard unavailable.'); }
  }
  return <>
    <button type="button" className="enx-find" aria-label="Search Enexia" title="Search Enexia" aria-haspopup="dialog"
      onClick={() => {
        reset();
        setTerm(initial);
        dialog.current?.showModal();
        if (initial.trim()) search(initial.trim());
      }}><Globe2 size={17} aria-hidden="true" />{host === 'memoire' && 'Search Enexia'}</button>
    <dialog className="enx-search" ref={dialog} aria-labelledby={heading}
      onClose={() => { reset(); setTerm(''); }} onKeyDown={e => e.stopPropagation()}>
      <PanelHeading id={heading} title="Search Enexia" close={() => dialog.current?.close()} />
      <p>Verified Atlas releases and your selected Memoire titles · up to 5 per app</p>
      <select aria-label="Search workspace" value={workspace}
        onChange={e => { reset(); setWorkspace(e.target.value); }}>
        <option value="" disabled>Choose a workspace</option>
        {scopes.map(w => <option value={w.id} key={w.id}>{w.name}</option>)}
      </select>
      <form onSubmit={e => { e.preventDefault(); e.stopPropagation(); search(query); }}>
        <input aria-label="Knowledge query" placeholder="Title, topic or type" autoComplete="off"
          maxLength={96} value={term} onChange={e => { reset(); setTerm(e.target.value); }} />
        <button type="submit" disabled={!available}>Search</button>
      </form>
      <p role="status">{status || notice || (items.length ? visible.length + ' results'
        : 'Enter at least two letters or numbers.')}</p>
      {authorized && items.length > 0 && <>
        <ChoiceGroup label="Result source">{(['all', ...sources] as const).map(key => <button key={key} type="button"
          aria-pressed={key === filter} onClick={() => { setFilter(key); setNotice(''); }}>
          {key === 'all' ? 'All' : apps[key].name} ({items.filter(i => key === 'all' || i.source === key).length})
        </button>)}</ChoiceGroup>
        <ul>{visible.map(hit => <li key={hit.source + hit.id}>
          <small>{apps[hit.source].name} · {hit.category}{hit.domain && ' · ' + hit.domain}
            {hit.version && ' · v' + hit.version}</small>
          <strong>{hit.title}</strong>
          {hit.source === 'atlas' && onAsset
            ? <button type="button" onClick={() => { dialog.current?.close(); onAsset(hit.id); }}>Open asset</button>
            : <button type="button" onClick={() => void copy(hit)}>
              {hit.source === 'atlas' ? 'Copy reference' : 'Copy title'}</button>}
        </li>)}</ul>
      </>}
    </dialog>
  </>;
}
