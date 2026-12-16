import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAutosave } from '../useAutosave.js';
import EditorHeader from './EditorHeader.jsx';
import Field from './Field.jsx';
import RichText from './RichText.jsx';

const KIND_LABELS = { home: 'Home page', about: 'About page', section: 'Section page' };

/** The home page introduction, the About page, or a section's title and introduction. */
const PageEditor = forwardRef(function PageEditor({ item, itemState, publishRunning, ask, notify, onSaved, onPublish, onPreview }, ref) {
  const isHome = item.kind === 'home';
  const [form, setForm] = useState(() => (isHome
    ? { eyebrow: item.eyebrow, tagline: item.tagline, summary: item.summary }
    : { title: item.title, description: item.description }));
  const formRef = useRef(form);
  const uploads = useRef([]);
  const rich = useRef(null);

  const autosave = useAutosave(async () => {
    if (!isHome && !formRef.current.title?.trim()) throw new Error('The page needs a title.');
    const sent = [...uploads.current];
    const saved = await api('/api/pages', { method: 'POST', body: { path: item.path, ...formRef.current, body: rich.current?.getMarkdown() ?? null, uploads: sent } });
    uploads.current = uploads.current.filter((upload) => !sent.includes(upload));
    onSaved(saved);
  });

  useImperativeHandle(ref, () => ({ flush: autosave.flush, error: autosave.errorMessage, path: () => item.path }), [autosave, item.path]);

  const change = (patch) => {
    formRef.current = { ...formRef.current, ...patch };
    setForm(formRef.current);
    autosave.markDirty();
  };

  const publish = async () => {
    if (await autosave.flush()) onPublish([item.path]);
  };

  return (
    <div className="editor-shell">
      <EditorHeader
        kindLabel={KIND_LABELS[item.kind]}
        title={isHome ? 'Home page' : form.title || 'Untitled page'}
        saveState={autosave.state}
        saveError={autosave.error}
        itemState={itemState}
        canPublish
        publishRunning={publishRunning}
        onPreview={() => onPreview(autosave.flush, () => item.path)}
        onPublish={publish}
      />
      <div className="editor-grid single">
        <div className="editor-main">
          {isHome ? (
            <>
              <p className="hint">These lines introduce you at the top of the home page. Your name above them comes from the site settings; ask the site maintainer to change it.</p>
              <Field label="Line above your name">
                <input value={form.eyebrow} placeholder="Educator · Developer · Researcher" onChange={(event) => change({ eyebrow: event.target.value })} />
              </Field>
              <Field label="Tagline">
                <input value={form.tagline} placeholder="38 years in Higher Education" onChange={(event) => change({ tagline: event.target.value })} />
              </Field>
              <Field label="Introduction">
                <textarea rows={5} value={form.summary} onChange={(event) => change({ summary: event.target.value })} />
              </Field>
            </>
          ) : (
            <>
              <input className="title-input" aria-label="Title" value={form.title} placeholder="Page title" onChange={(event) => change({ title: event.target.value })} />
              <Field label="Introduction" className="summary-field" hint={item.kind === 'section' && item.path.split('/').length === 3 ? 'Also shown on this section\'s card on the home page.' : undefined}>
                <textarea rows={2} value={form.description} placeholder="One sentence shown under the title" onChange={(event) => change({ description: event.target.value })} />
              </Field>
              {item.kind === 'section' && <p className="hint">Optional page text appears above the list of entries in this section.</p>}
              <RichText ref={rich} itemPath={item.path} initialMarkdown={item.body || ''} label="Page text" onChange={autosave.markDirty} onUpload={(upload) => uploads.current.push(upload)} ask={ask} notify={notify} />
            </>
          )}
        </div>
      </div>
    </div>
  );
});

export default PageEditor;
