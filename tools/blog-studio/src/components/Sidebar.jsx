import React, { useEffect, useState } from 'react';
import { stateBadge } from './EditorHeader.jsx';

function Item({ item, selected, onSelect, label, meta, indent = 0 }) {
  const badge = stateBadge(item.state, item.draft);
  return (
    <button type="button" className={`library-item ${selected ? 'selected' : ''}`} style={indent ? { paddingLeft: `${12 + indent * 14}px` } : undefined} aria-current={selected ? 'true' : undefined} onClick={onSelect}>
      <strong>{label}</strong>
      <span className="library-meta">
        {meta && <span>{meta}</span>}
        {badge && badge[0] !== 'live' && <span className={`dot ${badge[0]}`}>{badge[1]}</span>}
      </span>
    </button>
  );
}

export default function Sidebar({ library, status, selectedKey, changes, onNew, onSelect, onPublishAll, onConnect, onQuit, onFocus }) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('entries');
  useEffect(() => {
    if (selectedKey?.endsWith('/_index.md')) setTab('pages');
    else if (selectedKey) setTab('entries');
  }, [selectedKey]);
  const match = (text) => text.toLowerCase().includes(query.trim().toLowerCase());
  const entries = (library?.entries || []).filter((entry) => match(`${entry.title} ${entry.sectionLabel || ''}`));
  const pages = (library?.pages || []).filter((page) => match(page.label || page.title || ''));
  const trash = library?.trash || [];
  const github = status?.github;

  return (
    <aside className="sidebar" aria-label="Library">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">M</span>
        <span><strong>Murali’s Vault</strong><small>Writing studio</small></span>
      </div>
      <button type="button" className="new-entry" onClick={onNew}><span aria-hidden="true">＋</span> New entry</button>
      <input className="search" type="search" value={query} placeholder="Search…" aria-label="Search entries and pages" onChange={(event) => setQuery(event.target.value)} />
      <div className="library-tabs" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={tab === 'entries'} onClick={() => setTab('entries')}>Entries <span className="count">{library?.entries.length ?? '…'}</span></button>
        <button type="button" role="tab" aria-selected={tab === 'pages'} onClick={() => setTab('pages')}>Pages</button>
      </div>
      <nav className="library" aria-label={tab === 'entries' ? 'Entries' : 'Pages'}>
        {tab === 'entries' && entries.length === 0 && <p className="empty">{query ? 'Nothing matches.' : 'No entries yet. Select New entry to begin.'}</p>}
        {tab === 'entries' && entries.map((entry) => (
          <Item key={entry.path} item={entry} label={entry.title || 'Untitled'} meta={entry.broken ? 'Cannot be opened here' : entry.sectionLabel} selected={selectedKey === entry.path} onSelect={() => onSelect({ type: 'item', path: entry.path })} />
        ))}
        {tab === 'pages' && pages.map((page) => (
          <Item key={page.path} item={page} label={page.kind === 'home' ? 'Home page' : page.title} indent={page.kind === 'section' ? page.depth : 0} selected={selectedKey === page.path} onSelect={() => onSelect({ type: 'item', path: page.path })} />
        ))}
        {tab === 'entries' && trash.length > 0 && (
          <>
            <h2>Deleted</h2>
            {trash.map((item) => (
              <Item key={item.trashId} item={item} label={item.title || 'Untitled'} selected={selectedKey === `trash:${item.trashId}`} onSelect={() => onSelect({ type: 'trash', trashId: item.trashId })} />
            ))}
          </>
        )}
      </nav>
      <footer className="sidebar-footer">
        {changes.length > 0 && (
          <button type="button" className="publish-all" onClick={onPublishAll} disabled={status?.publish?.status === 'running'}>
            Publish all changes ({changes.length})
          </button>
        )}
        <div className="account">
          {github?.connected
            ? <span><span className="dot live" aria-hidden="true" /> GitHub: {github.login || 'connected'}</span>
            : <button type="button" className="link-button" onClick={onConnect}>Connect GitHub</button>}
          {status?.repository && <small>Publishing to {status.repository}</small>}
        </div>
        <div className="footer-actions">
          <button type="button" className="link-button" onClick={onFocus}>Focus mode</button>
          <button type="button" className="link-button" onClick={onQuit}>Close Studio</button>
        </div>
      </footer>
    </aside>
  );
}
