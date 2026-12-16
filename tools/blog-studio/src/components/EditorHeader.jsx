import React from 'react';

/** Badge text and colour for an item's publishing state. */
export function stateBadge(state, draft = false) {
  switch (state) {
    case 'new': return draft ? ['draft', 'Hidden · not published'] : ['pending', 'Not published yet'];
    case 'changed': return ['pending', 'Changes not published'];
    case 'hidden': return ['draft', 'Hidden draft'];
    case 'removal': return ['pending', 'Will be removed'];
    case 'trash': return ['draft', 'Deleted'];
    case 'live': return ['live', 'On the website'];
    default: return null;
  }
}

const SAVE_TEXT = { saved: 'Saved on this computer', saving: 'Saving…', dirty: 'Saving soon…' };

export default function EditorHeader({ kindLabel, title, saveState, saveError, itemState, draft, canPublish, publishRunning, onPreview, onPublish }) {
  const badge = stateBadge(itemState, draft);
  const upToDate = saveState === 'saved' && (itemState === 'live' || itemState === 'hidden');
  return (
    <header className="editor-header">
      <div className="editor-heading">
        <p className="eyebrow">{kindLabel}{badge && <span className={`badge ${badge[0]}`}>{badge[1]}</span>}</p>
        <h1>{title}</h1>
        <p className={`save-state ${saveState}`} role="status">
          {saveState === 'error' ? saveError : SAVE_TEXT[saveState]}
        </p>
      </div>
      <div className="editor-actions">
        <button type="button" className="button" onClick={onPreview} disabled={!canPublish} title="See the page as it will look on the website">Preview ↗</button>
        <button type="button" className="button primary" onClick={onPublish} disabled={!canPublish || publishRunning || upToDate} title={upToDate ? 'Everything here is on the website' : 'Put this on muralisvault.in'}>
          {publishRunning ? 'Publishing…' : upToDate ? 'Published ✓' : 'Publish'}
        </button>
      </div>
    </header>
  );
}
