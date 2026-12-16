import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { BlockNoteSchema, defaultBlockSpecs, filterSuggestionItems } from '@blocknote/core';
import { createReactBlockSpec, getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import '@blocknote/core/fonts/inter.css';
import '@blocknote/mantine/style.css';
import { mediaUrl, uploadPhoto } from '../api.js';
import { figureCode, parseShortcode, splitBody, videoCode, wordCount, youtubeCode, youtubeId } from '../body.js';
import { preparePhoto } from '../images.js';

// Embed cards are drawn by BlockNote outside this component's props, so they read the open
// item and the dialog helper from here.
const host = { itemPath: '', ask: null, changed: () => {} };

const photoFields = (params = {}) => [
  { name: 'alt', label: 'Describe the photo', required: true, initial: params.alt || '', hint: 'Read aloud to people who cannot see it, for example "The east gopuram at sunrise".' },
  { name: 'caption', label: 'Caption shown under the photo', initial: params.caption || '' },
];

function EmbedCard({ block, editor }) {
  const { name, params } = parseShortcode(block.props.code);
  const stop = (event) => event.stopPropagation();
  const remove = () => {
    editor.removeBlocks([block]);
    host.changed();
  };
  const edit = async () => {
    const answer = await host.ask({ title: 'Photo details', image: mediaUrl(host.itemPath, params.src), fields: photoFields(params), choices: [{ value: 'save', label: 'Save', tone: 'primary' }] });
    if (!answer) return;
    editor.updateBlock(block, { props: { code: figureCode({ src: params.src, alt: answer.values.alt, caption: answer.values.caption }) } });
    host.changed();
  };
  let title = 'Website element';
  let detail = block.props.code;
  if (name === 'figure') {
    title = params.caption || 'Photo';
    detail = params.alt ? `Description: ${params.alt}` : 'No description yet. Select Edit to add one.';
  } else if (name === 'youtubeLite' || name === 'youtube') {
    title = 'YouTube video';
    detail = `youtube.com/watch?v=${params.id || ''}`;
  } else if (name === 'video') {
    title = 'Video';
    detail = params.src || '';
  }
  return (
    <div className={`embed-card embed-${name || 'other'}`} contentEditable={false} onMouseDown={stop}>
      {name === 'figure'
        ? <img src={mediaUrl(host.itemPath, params.src)} alt={params.alt || ''} />
        : <span className="embed-icon" aria-hidden="true">{name === 'youtubeLite' || name === 'video' ? '▶' : '{ }'}</span>}
      <span className="embed-text"><strong>{title}</strong><span>{detail}</span></span>
      <span className="embed-actions">
        {name === 'figure' && <button type="button" onClick={edit}>Edit</button>}
        <button type="button" onClick={remove}>Remove</button>
      </span>
    </div>
  );
}

const HugoEmbed = createReactBlockSpec(
  { type: 'hugoEmbed', propSchema: { code: { default: '' } }, content: 'none' },
  { render: ({ block, editor }) => <EmbedCard block={block} editor={editor} /> },
);

// BlockNote's own image, video, audio, file and toggle blocks have no place on this site;
// photos and videos go in as the site's Hugo shortcodes instead.
const { audio, file, image, video, toggleListItem, ...siteBlocks } = defaultBlockSpecs;
const schema = BlockNoteSchema.create({ blockSpecs: { ...siteBlocks, hugoEmbed: HugoEmbed() } });

/**
 * The article editor. Text and formatting are edited visually; Hugo shortcodes on their own
 * line show as cards. Text the visual editor cannot keep intact opens in Markdown view.
 */
const RichText = forwardRef(function RichText({ itemPath, initialMarkdown, onChange, onUpload, ask, notify, label = 'Article' }, ref) {
  const editor = useCreateBlockNote({ schema }, []);
  const [mode, setMode] = useState('loading');
  const [markdown, setMarkdown] = useState(initialMarkdown || '');
  const [words, setWords] = useState(() => wordCount(initialMarkdown));
  const [busy, setBusy] = useState('');
  const baseline = useRef('');
  const touched = useRef(false);
  const loading = useRef(false);
  const modeRef = useRef('loading');
  const markdownRef = useRef(initialMarkdown || '');
  const countTimer = useRef(null);
  const photoInput = useRef(null);

  host.itemPath = itemPath;
  host.ask = ask;

  const compose = useCallback(() => {
    const parts = [];
    let group = [];
    const flush = () => {
      if (group.length) parts.push(editor.blocksToMarkdownLossy(group).trim());
      group = [];
    };
    for (const block of editor.document) {
      if (block.type === 'hugoEmbed') {
        flush();
        parts.push(block.props.code.trim());
      } else {
        group.push(block);
      }
    }
    flush();
    return parts.filter(Boolean).join('\n\n');
  }, [editor]);

  const load = useCallback((text) => {
    const { segments, supported } = splitBody(text);
    if (!supported) return false;
    const blocks = [];
    for (const segment of segments) {
      if (segment.type === 'embed') blocks.push({ type: 'hugoEmbed', props: { code: segment.code } });
      else blocks.push(...editor.tryParseMarkdownToBlocks(segment.text));
    }
    loading.current = true;
    editor.replaceBlocks(editor.document, blocks.length ? blocks : [{ type: 'paragraph' }]);
    baseline.current = compose();
    setTimeout(() => { loading.current = false; }, 0);
    return true;
  }, [compose, editor]);

  const switchMode = (next) => {
    modeRef.current = next;
    setMode(next);
  };

  const reportChange = useCallback(() => {
    if (!touched.current) {
      if (modeRef.current === 'rich' && compose() === baseline.current) return;
      touched.current = true;
    }
    onChange();
    clearTimeout(countTimer.current);
    countTimer.current = setTimeout(() => setWords(wordCount(modeRef.current === 'rich' ? compose() : markdownRef.current)), 800);
  }, [compose, onChange]);
  host.changed = reportChange;

  useEffect(() => {
    switchMode(load(initialMarkdown || '') ? 'rich' : 'markdown');
    return () => clearTimeout(countTimer.current);
    // Loaded once per item; the parent gives each item its own editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    /** The article as Markdown, or null when it has not been edited (so the file is left as it is). */
    getMarkdown: () => {
      if (!touched.current) return null;
      return modeRef.current === 'markdown' ? markdownRef.current : compose();
    },
  }), [compose]);

  const setSource = (text) => {
    markdownRef.current = text;
    setMarkdown(text);
  };

  const showMarkdown = () => {
    setSource(touched.current ? compose() : initialMarkdown || '');
    switchMode('markdown');
  };

  const showVisual = () => {
    if (!load(markdownRef.current)) {
      notify('This text contains website elements the visual editor cannot keep intact, so it stays in Markdown view.', 'info');
      return;
    }
    switchMode('rich');
  };

  const insertEmbed = (code) => {
    if (modeRef.current === 'markdown') {
      setSource(`${markdownRef.current.trim()}\n\n${code}\n`);
      touched.current = true;
      onChange();
      return;
    }
    const current = editor.getTextCursorPosition().block;
    const empty = current.type === 'paragraph' && (!current.content || current.content.length === 0);
    const [inserted] = editor.insertBlocks([{ type: 'hugoEmbed', props: { code } }], current, 'after');
    if (empty) editor.removeBlocks([current]);
    const after = editor.getNextBlock?.(inserted);
    if (!after) editor.insertBlocks([{ type: 'paragraph' }], inserted, 'after');
    touched.current = true;
    onChange();
  };

  const addPhoto = async (chosen) => {
    if (!chosen) return;
    let prepared;
    setBusy('Preparing photo…');
    try {
      prepared = await preparePhoto(chosen);
    } catch (error) {
      setBusy('');
      notify(error.message, 'error');
      return;
    }
    setBusy('');
    const preview = URL.createObjectURL(prepared.blob);
    const answer = await ask({ title: 'Add this photo', image: preview, fields: photoFields(), choices: [{ value: 'add', label: 'Add photo', tone: 'primary' }] });
    URL.revokeObjectURL(preview);
    if (!answer) return;
    setBusy('Adding photo…');
    try {
      const uploaded = await uploadPhoto(prepared.blob, prepared.name);
      onUpload(uploaded);
      insertEmbed(figureCode({ src: uploaded.name, alt: answer.values.alt, caption: answer.values.caption }));
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const addYouTube = async () => {
    const answer = await ask({ title: 'Add a YouTube video', description: 'Open the video on YouTube, copy the address from the browser\'s address bar and paste it here.', fields: [{ name: 'link', label: 'YouTube link', placeholder: 'https://www.youtube.com/watch?v=…', required: true }], choices: [{ value: 'add', label: 'Add video', tone: 'primary' }] });
    if (!answer) return;
    const id = youtubeId(answer.values.link);
    if (!id) {
      notify('That is not a YouTube video link. Copy the address from the video\'s page and try again.', 'error');
      return;
    }
    insertEmbed(youtubeCode(id));
  };

  const addVideo = async () => {
    const answer = await ask({ title: 'Add a video file', description: 'Paste a direct link to a video file (ending in .mp4 or .webm) that starts with https://.', fields: [{ name: 'link', label: 'Video link', placeholder: 'https://example.com/video.mp4', required: true }], choices: [{ value: 'add', label: 'Add video', tone: 'primary' }] });
    if (!answer) return;
    try {
      if (new URL(answer.values.link).protocol !== 'https:') throw new Error();
    } catch {
      notify('Use a link that starts with https://.', 'error');
      return;
    }
    insertEmbed(videoCode(answer.values.link));
  };

  const addLink = async () => {
    const selected = editor.getSelectedText();
    const answer = await ask({
      title: 'Add a link',
      fields: [
        ...(selected ? [] : [{ name: 'text', label: 'Text to show', required: true }]),
        { name: 'url', label: 'Web or email address', placeholder: 'https://…', required: true },
      ],
      choices: [{ value: 'add', label: 'Add link', tone: 'primary' }],
    });
    if (!answer) return;
    let address = answer.values.url;
    if (!/^[a-z]+:/i.test(address)) address = address.includes('@') ? `mailto:${address}` : `https://${address}`;
    try {
      if (!['https:', 'http:', 'mailto:'].includes(new URL(address).protocol)) throw new Error();
    } catch {
      notify('That address does not look right. Use one that starts with https://.', 'error');
      return;
    }
    editor.focus();
    editor.createLink(address, selected ? undefined : answer.values.text);
    reportChange();
  };

  const setBlock = (type, props) => {
    const block = editor.getTextCursorPosition().block;
    if (block.type === 'hugoEmbed') return;
    editor.updateBlock(block, { type, ...(props ? { props } : {}) });
    editor.focus();
  };

  const toggle = (style) => {
    editor.toggleStyles({ [style]: true });
    editor.focus();
  };

  const slashItems = useCallback(async (query) => filterSuggestionItems([
    ...getDefaultReactSlashMenuItems(editor),
    { title: 'Photo', subtext: 'Add a photo from this computer', aliases: ['image', 'picture'], group: 'Media', icon: <span aria-hidden="true">▣</span>, onItemClick: () => photoInput.current?.click() },
    { title: 'YouTube video', subtext: 'Show a YouTube video', aliases: ['youtube', 'video'], group: 'Media', icon: <span aria-hidden="true">▶</span>, onItemClick: addYouTube },
    { title: 'Video file', subtext: 'Show a video from a web link', aliases: ['mp4'], group: 'Media', icon: <span aria-hidden="true">▶</span>, onItemClick: addVideo },
  ], query), [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  const keepFocus = (event) => {
    if (event.target.closest('button')) event.preventDefault();
  };

  return (
    <section className="rich-text" aria-label={label}>
      <div className="toolbar" role="toolbar" aria-label="Formatting" onMouseDown={keepFocus}>
        {mode === 'rich' && (
          <>
            <span className="tool-group">
              <button type="button" onClick={() => setBlock('paragraph')} title="Normal text">Text</button>
              <button type="button" onClick={() => setBlock('heading', { level: 2 })} title="Heading">Heading</button>
              <button type="button" onClick={() => setBlock('heading', { level: 3 })} title="Smaller heading">Subheading</button>
            </span>
            <span className="tool-group">
              <button type="button" onClick={() => toggle('bold')} title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button>
              <button type="button" onClick={() => toggle('italic')} title="Italic (Ctrl+I)" aria-label="Italic"><i>I</i></button>
              <button type="button" onClick={addLink} title="Link">Link</button>
            </span>
            <span className="tool-group">
              <button type="button" onClick={() => setBlock('bulletListItem')} title="Bulleted list">• List</button>
              <button type="button" onClick={() => setBlock('numberedListItem')} title="Numbered list">1. List</button>
              <button type="button" onClick={() => setBlock('quote')} title="Quotation">“ Quote</button>
            </span>
          </>
        )}
        <span className="tool-group">
          <button type="button" onClick={() => photoInput.current?.click()} title="Add a photo">＋ Photo</button>
          <button type="button" onClick={addYouTube} title="Add a YouTube video">＋ YouTube</button>
          <button type="button" onClick={addVideo} title="Add a video file">＋ Video</button>
        </span>
        {mode === 'rich' && (
          <span className="tool-group">
            <button type="button" onClick={() => editor.undo()} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
            <button type="button" onClick={() => editor.redo()} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
          </span>
        )}
        <span className="tool-spacer" />
        {mode === 'rich' && <button type="button" className="tool-mode" onClick={showMarkdown}>Markdown view</button>}
        {mode === 'markdown' && <button type="button" className="tool-mode" onClick={showVisual}>Visual editor</button>}
        <input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp,image/heic,.heic" hidden onChange={(event) => { addPhoto(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      {busy && <p className="rich-busy" role="status">{busy}</p>}
      {mode === 'markdown' && (
        <div className="markdown-pane">
          <p className="hint">Markdown view shows the text exactly as it is stored. Website elements such as photos appear as {'{{< … >}}'} lines; leave them as they are unless you know Hugo.</p>
          <textarea aria-label={`${label} in Markdown`} value={markdown} spellCheck onChange={(event) => { setSource(event.target.value); reportChange(); }} />
        </div>
      )}
      <div className="rich-editor" hidden={mode !== 'rich'}>
        <BlockNoteView editor={editor} theme="light" slashMenu={false} onChange={() => { if (!loading.current && modeRef.current === 'rich') reportChange(); }}>
          <SuggestionMenuController triggerCharacter="/" getItems={slashItems} />
        </BlockNoteView>
      </div>
      <p className="word-count">{words.toLocaleString()} {words === 1 ? 'word' : 'words'} · about {Math.max(1, Math.ceil(words / 220))} min read{mode === 'rich' ? ' · Type / for more options' : ''}</p>
    </section>
  );
});

export default RichText;
