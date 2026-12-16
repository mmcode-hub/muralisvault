import React, { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { slugify } from '../../lib/slug.mjs';
import { api, mediaUrl, uploadPhoto } from '../api.js';
import { preparePhoto } from '../images.js';
import { useAutosave } from '../useAutosave.js';
import EditorHeader from './EditorHeader.jsx';
import Field from './Field.jsx';
import RichText from './RichText.jsx';

const today = () => new Date().toLocaleDateString('en-CA');

function initialForm(item, defaultSection) {
  if (item) {
    return { title: item.title, summary: item.summary, section: item.section, slug: item.slug, date: item.date || today(), draft: item.draft, image: item.image, imageAlt: item.imageAlt, imageCaption: item.imageCaption };
  }
  return { title: '', summary: '', section: defaultSection, slug: '', date: today(), draft: false, image: '', imageAlt: '', imageCaption: '' };
}

/** Writing and settings for one journal entry. Saves itself a couple of seconds after each change. */
/** First free address: `title`, then `title-2`, `title-3`… among existing entry folders. */
function freeSlug(base, section, taken) {
  let candidate = base;
  for (let n = 2; taken.has(`content/${section}/${candidate}`); n += 1) candidate = `${base}-${n}`;
  return candidate;
}

const EntryEditor = forwardRef(function EntryEditor({ item, sections, defaultSection, siteHost, takenBundles, itemState, publishRunning, ask, notify, onSaved, onPublish, onPreview, onDeleted }, ref) {
  const [form, setForm] = useState(() => initialForm(item, defaultSection));
  const [path, setPath] = useState(item?.path || '');
  const [published, setPublished] = useState(Boolean(item?.published));
  const [coverBusy, setCoverBusy] = useState(false);
  const formRef = useRef(form);
  const pathRef = useRef(item?.path || '');
  const uploads = useRef([]);
  const rich = useRef(null);
  const coverInput = useRef(null);
  const altInput = useRef(null);
  const slugAuto = useRef(!item);
  const fallbackSlug = useRef(`entry-${today()}-${Math.random().toString(36).slice(2, 5)}`);
  const entrySections = useMemo(() => sections.filter((section) => section.acceptsEntries || section.path === item?.section), [sections, item]);

  const autosave = useAutosave(async () => {
    const current = formRef.current;
    if (!current.title.trim()) throw new Error('Add a title to save this entry.');
    const sent = [...uploads.current];
    const saved = await api('/api/entries', {
      method: 'POST',
      body: { ...current, path: pathRef.current || undefined, body: rich.current?.getMarkdown() ?? null, uploads: sent },
    });
    uploads.current = uploads.current.filter((upload) => !sent.includes(upload));
    pathRef.current = saved.path;
    setPath(saved.path);
    setPublished(saved.published);
    onSaved(saved);
  }, { ready: () => Boolean(formRef.current.title.trim()) });

  useImperativeHandle(ref, () => ({ flush: autosave.flush, error: autosave.errorMessage, path: () => pathRef.current }), [autosave]);

  const change = (patch) => {
    formRef.current = { ...formRef.current, ...patch };
    setForm(formRef.current);
    autosave.markDirty();
  };
  const taken = useMemo(() => new Set([...takenBundles].filter((bundle) => `${bundle}/index.md` !== path)), [takenBundles, path]);
  const autoSlug = (title, section) => freeSlug(slugify(title) || fallbackSlug.current, section, taken);
  const setTitle = (title) => change({ title, ...(slugAuto.current && !published ? { slug: autoSlug(title, formRef.current.section) } : {}) });
  const setSection = (section) => change({ section, ...(slugAuto.current && !published ? { slug: autoSlug(formRef.current.title, section) } : {}) });

  const publish = async () => {
    if (!(await autosave.flush()) || !pathRef.current) return;
    if (formRef.current.draft) {
      const answer = await ask({
        title: 'This entry is hidden',
        description: 'It is set to Hidden, so readers will not see it on the website. Make it visible now?',
        choices: [{ value: 'hidden', label: 'Publish it hidden', tone: 'plain' }, { value: 'visible', label: 'Make visible and publish', tone: 'primary' }],
      });
      if (!answer) return;
      if (answer.choice === 'visible') {
        change({ draft: false });
        if (!(await autosave.flush())) return;
      }
    }
    onPublish([pathRef.current]);
  };

  const chooseCover = async (file) => {
    if (!file) return;
    setCoverBusy(true);
    try {
      const prepared = await preparePhoto(file);
      const uploaded = await uploadPhoto(prepared.blob, prepared.name);
      uploads.current.push(uploaded);
      change({ image: uploaded.name });
      setTimeout(() => altInput.current?.focus(), 50);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setCoverBusy(false);
    }
  };

  const remove = async () => {
    const answer = await ask({
      title: 'Delete this entry?',
      description: published
        ? 'It moves to Deleted on this computer. It stays on the website until you open it there and select Remove from website.'
        : 'It moves to Deleted on this computer, where you can restore it.',
      choices: [{ value: 'delete', label: 'Delete entry', tone: 'danger' }],
    });
    if (!answer) return;
    await autosave.flush();
    try {
      onDeleted(await api('/api/entries/delete', { method: 'POST', body: { path: pathRef.current } }));
    } catch (error) {
      notify(error.message, 'error', error.details);
    }
  };

  return (
    <div className="editor-shell">
      <EditorHeader
        kindLabel="Journal entry"
        title={form.title || 'New entry'}
        saveState={autosave.state}
        saveError={autosave.error}
        itemState={path ? itemState : null}
        draft={form.draft}
        canPublish={Boolean(path)}
        publishRunning={publishRunning}
        onPreview={() => onPreview(autosave.flush, () => pathRef.current)}
        onPublish={publish}
      />
      <div className="editor-grid">
        <div className="editor-main">
          <input className="title-input" aria-label="Title" value={form.title} placeholder="Title of your entry" autoFocus={!item} onChange={(event) => setTitle(event.target.value)} />
          <Field label="Summary" className="summary-field" hint={`${form.summary.length}/300 characters. Shown on the home page and in search results.`}>
            <textarea rows={2} maxLength={300} value={form.summary} placeholder="One or two sentences about this entry" onChange={(event) => change({ summary: event.target.value })} />
          </Field>
          <RichText ref={rich} itemPath={path} initialMarkdown={item?.body || ''} onChange={autosave.markDirty} onUpload={(upload) => uploads.current.push(upload)} ask={ask} notify={notify} />
        </div>
        <aside className="editor-side" aria-label="Entry settings">
          <section className="panel">
            <h2>Where it appears</h2>
            <Field label="Section">
              <select value={form.section} disabled={published} onChange={(event) => setSection(event.target.value)}>
                {entrySections.map((section) => <option key={section.path} value={section.path}>{section.label}</option>)}
              </select>
            </Field>
            <Field label="Web address" hint={published ? 'The address stays the same once the entry is on the website.' : 'Made from the title. Use English letters, numbers and hyphens.'}>
              {(control) => (
                <>
                  <input
                    {...control}
                    value={form.slug}
                    disabled={published}
                    spellCheck={false}
                    onChange={(event) => { slugAuto.current = false; change({ slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-') }); }}
                    onBlur={() => { if (form.slug !== slugify(form.slug)) change({ slug: slugify(form.slug) || fallbackSlug.current }); }}
                  />
                  <span className="address-preview">{siteHost}/{form.section}/<strong>{form.slug || '…'}</strong>/</span>
                </>
              )}
            </Field>
            <Field label="Date">
              <input type="date" value={form.date} onChange={(event) => change({ date: event.target.value })} />
            </Field>
            <fieldset className="field visibility">
              <legend>Who can see it</legend>
              <label><input type="radio" name="visibility" checked={!form.draft} onChange={() => change({ draft: false })} /><span><strong>Visible</strong> to everyone once published</span></label>
              <label><input type="radio" name="visibility" checked={form.draft} onChange={() => change({ draft: true })} /><span><strong>Hidden</strong> draft, shown only in Preview</span></label>
            </fieldset>
          </section>
          <section className="panel">
            <h2>Cover photo</h2>
            {form.image
              ? <img className="cover-preview" src={mediaUrl(path, form.image)} alt={form.imageAlt || 'Cover photo'} />
              : <p className="hint">Shown at the top of the entry and in lists. Optional.</p>}
            <div className="row">
              <button type="button" className="button" disabled={coverBusy} onClick={() => coverInput.current?.click()}>{coverBusy ? 'Preparing…' : form.image ? 'Change photo' : 'Choose photo'}</button>
              {form.image && <button type="button" className="button link" onClick={() => change({ image: '', imageAlt: '', imageCaption: '' })}>Remove</button>}
            </div>
            <input ref={coverInput} type="file" hidden accept="image/jpeg,image/png,image/webp,image/heic,.heic" onChange={(event) => { chooseCover(event.target.files?.[0]); event.target.value = ''; }} />
            {form.image && (
              <>
                <Field label="Describe the photo" hint="Read aloud to readers who cannot see it.">
                  <input ref={altInput} value={form.imageAlt} placeholder="What does the photo show?" onChange={(event) => change({ imageAlt: event.target.value })} />
                </Field>
                <Field label="Caption" optional>
                  <input value={form.imageCaption} placeholder="Credit or context" onChange={(event) => change({ imageCaption: event.target.value })} />
                </Field>
              </>
            )}
          </section>
          {path && (
            <section className="panel quiet">
              <h2>Delete</h2>
              <p className="hint">Moves the entry to Deleted. You can restore it.</p>
              <button type="button" className="button danger-outline" onClick={remove}>Delete entry</button>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
});

export default EntryEditor;
