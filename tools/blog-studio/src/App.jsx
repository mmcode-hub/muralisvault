import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import Dialog from './components/Dialog.jsx';
import EntryEditor from './components/EntryEditor.jsx';
import GitHubConnect from './components/GitHubConnect.jsx';
import PageEditor from './components/PageEditor.jsx';
import PublishPanel from './components/PublishPanel.jsx';
import Sidebar from './components/Sidebar.jsx';
import { stateBadge } from './components/EditorHeader.jsx';

const PENDING = new Set(['new', 'changed', 'removal']);

function Toast({ toast, onClose }) {
  useEffect(() => {
    if (toast.type === 'error') return undefined;
    const timer = setTimeout(onClose, 6000);
    return () => clearTimeout(timer);
  }, [toast, onClose]);
  return (
    <div className={`toast ${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'}>
      <div>
        <p>{toast.text}</p>
        {toast.details && <details className="details"><summary>Show details</summary><pre>{toast.details}</pre></details>}
      </div>
      <button type="button" className="close" aria-label="Close message" onClick={onClose}>×</button>
    </div>
  );
}

function Welcome({ library, changes, onNew, onSelect, onPublishAll }) {
  const recent = (library?.entries || []).filter((entry) => !entry.broken).slice(0, 5);
  const about = library?.pages.find((page) => page.kind === 'about');
  return (
    <div className="welcome">
      <p className="eyebrow">Murali’s Vault</p>
      <h1>What would you like to write today?</h1>
      <div className="welcome-actions">
        <button type="button" className="tile" onClick={onNew}><strong>Write a new entry</strong><span>A story, a temple visit, a thought.</span></button>
        {about && <button type="button" className="tile" onClick={() => onSelect({ type: 'item', path: about.path })}><strong>Edit the About page</strong><span>Your biography.</span></button>}
        <button type="button" className="tile" onClick={() => onSelect({ type: 'item', path: 'content/_index.md' })}><strong>Edit the home page</strong><span>The introduction under your name.</span></button>
      </div>
      {changes.length > 0 && (
        <div className="callout">
          <span>{changes.length === 1 ? 'One change is' : `${changes.length} changes are`} saved on this computer but not on the website yet.</span>
          <button type="button" className="button primary" onClick={onPublishAll}>Publish all</button>
        </div>
      )}
      {recent.length > 0 && (
        <>
          <h2>Recent entries</h2>
          <ul className="recent">
            {recent.map((entry) => {
              const badge = stateBadge(entry.state, entry.draft);
              return (
                <li key={entry.path}>
                  <button type="button" onClick={() => onSelect({ type: 'item', path: entry.path })}>
                    <strong>{entry.title || 'Untitled'}</strong>
                    <span>{entry.sectionLabel} · {entry.date}</span>
                    {badge && <span className={`badge ${badge[0]}`}>{badge[1]}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <details className="how">
        <summary>How Blog Studio works</summary>
        <ul>
          <li><strong>Saving is automatic.</strong> Your work is kept on this computer as you type.</li>
          <li><strong>Preview</strong> opens the page exactly as it will look on the website, including hidden drafts.</li>
          <li><strong>Publish</strong> puts it on muralisvault.in. It takes two or three minutes; you can keep writing meanwhile.</li>
          <li>Close the Blog Studio window, or select <strong>Close Studio</strong>, when you are done.</li>
        </ul>
      </details>
    </div>
  );
}

function TrashView({ item, publishRunning, onRestore, onPurge, onPublish }) {
  return (
    <div className="editor-shell">
      <header className="editor-header">
        <div className="editor-heading">
          <p className="eyebrow">Deleted entry</p>
          <h1>{item.title || 'Untitled'}</h1>
          <p className="save-state">{item.published ? 'Deleted on this computer, but still on the website.' : 'Deleted on this computer. It was never on the website.'}</p>
        </div>
      </header>
      <div className="trash-view">
        <p>{item.published ? 'Select Remove from website to take it off muralisvault.in, or restore it to keep it.' : 'Restore it to keep working on it, or delete it for good.'}</p>
        <div className="row">
          <button type="button" className="button" onClick={onRestore}>Restore entry</button>
          {item.published
            ? <button type="button" className="button danger" onClick={onPublish} disabled={publishRunning}>Remove from website</button>
            : <button type="button" className="button danger-outline" onClick={onPurge}>Delete for good</button>}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [library, setLibrary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);
  const [connecting, setConnecting] = useState(false);
  const [focus, setFocus] = useState(false);
  const [stopped, setStopped] = useState(false);
  const editor = useRef(null);
  const pendingPublish = useRef(null);
  const lastJob = useRef(null);

  const ask = useCallback((config) => new Promise((resolve) => setDialog({ ...config, resolve })), []);
  const notify = useCallback((text, type = 'info', details = '') => setToast({ text, type, details, id: Date.now() }), []);
  const closeToast = useCallback(() => setToast(null), []);

  const refreshLibrary = useCallback(async () => {
    try {
      setLibrary(await api('/api/items'));
    } catch (error) {
      notify(error.message, 'error', error.details);
    }
  }, [notify]);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await api('/api/status'));
    } catch (error) {
      setStatus((current) => (current ? { ...current, offline: true } : { offline: true }));
    }
  }, []);

  useEffect(() => {
    refreshLibrary();
    refreshStatus();
  }, [refreshLibrary, refreshStatus]);

  const publishRunning = status?.publish?.status === 'running';
  useEffect(() => {
    const timer = setInterval(refreshStatus, publishRunning ? 3000 : 15000);
    return () => clearInterval(timer);
  }, [publishRunning, refreshStatus]);

  // Refresh the library when a publish finishes, so badges show the new state.
  useEffect(() => {
    const job = status?.publish;
    const previous = lastJob.current;
    lastJob.current = job;
    if (job && previous?.id === job.id && previous.status === 'running' && job.status !== 'running') refreshLibrary();
  }, [status?.publish, refreshLibrary]);

  const changes = useMemo(() => {
    if (!library) return [];
    return [
      ...library.entries.filter((entry) => !entry.broken && PENDING.has(entry.state)).map((entry) => ({ path: entry.path, title: entry.title })),
      ...library.pages.filter((page) => PENDING.has(page.state)).map((page) => ({ path: page.path, title: page.kind === 'home' ? 'Home page' : page.title })),
      ...library.trash.filter((item) => item.published).map((item) => ({ path: `trash:${item.trashId}`, title: `Remove “${item.title}”` })),
    ];
  }, [library]);

  /** Saves the open item; asks before leaving it if it cannot be saved. */
  const leaveCurrent = useCallback(async () => {
    if (!editor.current) return true;
    if (await editor.current.flush()) return true;
    const answer = await ask({
      title: 'This could not be saved',
      description: `${editor.current.error()} If you leave now, the latest changes are lost.`,
      cancelLabel: 'Stay here',
      choices: [{ value: 'leave', label: 'Leave without saving', tone: 'danger' }],
    });
    return answer?.choice === 'leave';
  }, [ask]);

  const select = useCallback(async (target) => {
    if (!(await leaveCurrent())) return;
    if (target.type === 'new') {
      setSelected({ type: 'new', key: `new-${Date.now()}` });
      return;
    }
    if (target.type === 'trash') {
      const item = library?.trash.find((entry) => entry.trashId === target.trashId);
      if (item) setSelected({ type: 'trash', item, key: `trash:${item.trashId}` });
      return;
    }
    try {
      const item = await api(`/api/item?path=${encodeURIComponent(target.path)}`);
      setSelected({ type: item.kind === 'entry' ? 'entry' : 'page', item, key: `${item.path}-${Date.now()}` });
    } catch (error) {
      notify(error.message, 'error', error.details);
      refreshLibrary();
    }
  }, [leaveCurrent, library, notify, refreshLibrary]);

  const startPublish = useCallback(async (paths) => {
    if (!status?.github?.connected) {
      pendingPublish.current = paths;
      setConnecting(true);
      return;
    }
    try {
      const job = await api('/api/publish', { method: 'POST', body: { paths } });
      setStatus((current) => ({ ...current, publish: job }));
      lastJob.current = job;
    } catch (error) {
      notify(error.message, 'error', error.details);
    }
  }, [notify, status?.github?.connected]);

  const publishAll = useCallback(async () => {
    if (!(await leaveCurrent())) return;
    await refreshLibrary();
    const answer = await ask({
      title: 'Publish all changes?',
      description: changes.map((change) => change.title || 'Untitled').join(' · '),
      choices: [{ value: 'publish', label: `Publish ${changes.length === 1 ? 'it' : `all ${changes.length}`}`, tone: 'primary' }],
    });
    if (answer) startPublish(changes.map((change) => change.path));
  }, [ask, changes, leaveCurrent, refreshLibrary, startPublish]);

  const preview = useCallback(async (flush, getPath) => {
    const tab = window.open('', '_blank');
    if (!tab) {
      notify('Your browser blocked the preview window. Allow pop-ups for this page and try again.', 'error');
      return;
    }
    tab.document.title = 'Preparing preview…';
    tab.document.body.style.cssText = 'display:grid;place-items:center;min-height:100vh;margin:0;font:18px Georgia,serif;color:#20384d;background:#faf7f2';
    tab.document.body.textContent = 'Preparing your preview…';
    const path = (await flush()) ? getPath() : '';
    if (!path) {
      tab.close();
      return;
    }
    try {
      const { url } = await api(`/api/preview?path=${encodeURIComponent(path)}`);
      tab.location.replace(url);
    } catch (error) {
      tab.close();
      notify(error.message, 'error', error.details);
    }
  }, [notify]);

  const quit = useCallback(async () => {
    if (!(await leaveCurrent())) return;
    const answer = await ask({
      title: 'Close Blog Studio?',
      description: publishRunning ? 'Publishing is still in progress. It continues the next time you open Blog Studio.' : 'Everything is saved on this computer.',
      choices: [{ value: 'close', label: 'Close Studio', tone: 'primary' }],
    });
    if (!answer) return;
    try {
      await api('/api/quit', { method: 'POST', body: {} });
    } catch {
      // Already stopped.
    }
    setStopped(true);
  }, [ask, leaveCurrent, publishRunning]);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        editor.current?.flush();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onSaved = useCallback((item) => {
    refreshLibrary();
    // Keep the same editor (same key) but remember where the item now lives: a new entry gets
    // its path on the first save, and an unpublished one moves when its address changes.
    setSelected((current) => (current && current.type !== 'trash'
      ? { ...current, type: item.kind === 'entry' ? 'entry' : 'page', savedPath: item.path }
      : current));
  }, [refreshLibrary]);

  if (stopped) {
    return (
      <main className="stopped">
        <h1>Blog Studio has stopped</h1>
        <p>You can close this browser tab. To write again, open Blog Studio from its desktop shortcut.</p>
      </main>
    );
  }

  const sections = library?.sections || [];
  const defaultSection = sections.find((section) => section.acceptsEntries)?.path || '';
  const selectedPath = selected?.savedPath || selected?.item?.path;
  const libraryItem = selectedPath && [...(library?.entries || []), ...(library?.pages || [])].find((item) => item.path === selectedPath);
  const siteHost = status?.site?.url ? new URL(status.site.url).host : 'muralisvault.in';
  const takenBundles = new Set([...(library?.entries || []).map((entry) => entry.path.slice(0, -'/index.md'.length)), ...(library?.trash || []).map((item) => item.bundle)]);
  const shared = { ask, notify, publishRunning, onSaved, onPublish: startPublish, onPreview: preview };

  return (
    <div className={`studio ${focus ? 'focus' : ''}`}>
      <Sidebar
        library={library}
        status={status}
        selectedKey={selected?.type === 'trash' ? selected.key : selectedPath}
        changes={changes}
        onNew={() => select({ type: 'new' })}
        onSelect={select}
        onPublishAll={publishAll}
        onConnect={() => setConnecting(true)}
        onQuit={quit}
        onFocus={() => setFocus(true)}
      />
      <main className="workspace">
        {focus && <button type="button" className="exit-focus button" onClick={() => setFocus(false)}>Exit focus mode</button>}
        {status?.offline && <p className="banner error">Blog Studio is not running. Start it again from its desktop shortcut, then reload this page.</p>}
        {status && !status.offline && status.branch && status.branch !== 'main' && (
          <p className="banner">This folder is on the “{status.branch}” branch. Publishing works only from the main branch.</p>
        )}
        {!selected && <Welcome library={library} changes={changes} onNew={() => select({ type: 'new' })} onSelect={select} onPublishAll={publishAll} />}
        {(selected?.type === 'entry' || selected?.type === 'new') && library && (
          <EntryEditor
            key={selected.key}
            ref={editor}
            item={selected.item}
            sections={sections}
            defaultSection={defaultSection}
            siteHost={siteHost}
            takenBundles={takenBundles}
            itemState={libraryItem?.state}
            onDeleted={async (removed) => {
              editor.current = null;
              await refreshLibrary();
              setSelected({ type: 'trash', item: removed, key: `trash:${removed.trashId}` });
            }}
            {...shared}
          />
        )}
        {selected?.type === 'page' && (
          <PageEditor key={selected.key} ref={editor} item={selected.item} itemState={libraryItem?.state} {...shared} />
        )}
        {selected?.type === 'trash' && (
          <TrashView
            item={selected.item}
            publishRunning={publishRunning}
            onPublish={() => startPublish([`trash:${selected.item.trashId}`])}
            onRestore={async () => {
              try {
                const restored = await api('/api/entries/restore', { method: 'POST', body: { trashId: selected.item.trashId } });
                await refreshLibrary();
                setSelected({ type: 'entry', item: restored, key: `${restored.path}-${Date.now()}` });
              } catch (error) {
                notify(error.message, 'error', error.details);
              }
            }}
            onPurge={async () => {
              const answer = await ask({ title: 'Delete for good?', description: 'This entry and its photos are removed from this computer. This cannot be undone.', choices: [{ value: 'purge', label: 'Delete for good', tone: 'danger' }] });
              if (!answer) return;
              try {
                await api('/api/trash/purge', { method: 'POST', body: { trashId: selected.item.trashId } });
                await refreshLibrary();
                setSelected(null);
              } catch (error) {
                notify(error.message, 'error', error.details);
              }
            }}
          />
        )}
      </main>
      <PublishPanel
        job={status?.publish}
        onRetry={startPublish}
        onClose={async () => {
          await api('/api/publish/dismiss', { method: 'POST', body: {} }).catch(() => {});
          refreshStatus();
        }}
      />
      {connecting && (
        <GitHubConnect
          status={status}
          onRefresh={refreshStatus}
          onClose={(ready) => {
            setConnecting(false);
            const paths = pendingPublish.current;
            pendingPublish.current = null;
            if (ready && paths) startPublishAfterConnect(paths);
          }}
        />
      )}
      {dialog && <Dialog key={dialog.title} config={dialog} onClose={(result) => { dialog.resolve(result); setDialog(null); }} />}
      {toast && <Toast key={toast.id} toast={toast} onClose={closeToast} />}
    </div>
  );

  async function startPublishAfterConnect(paths) {
    try {
      const job = await api('/api/publish', { method: 'POST', body: { paths } });
      setStatus((current) => ({ ...current, publish: job }));
      lastJob.current = job;
    } catch (error) {
      notify(error.message, 'error', error.details);
    }
  }
}
