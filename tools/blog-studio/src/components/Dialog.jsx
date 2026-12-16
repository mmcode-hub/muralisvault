import React, { useEffect, useRef, useState } from 'react';
import Field from './Field.jsx';

/**
 * A modal question. `config.fields` are text boxes; `config.choices` are the buttons, in order.
 * Resolves with { choice, values }, or null when cancelled.
 */
export default function Dialog({ config, onClose }) {
  const element = useRef(null);
  const [values, setValues] = useState(() => Object.fromEntries((config.fields || []).map((field) => [field.name, field.initial || ''])));
  const choices = config.choices || [{ value: 'ok', label: 'OK', tone: 'primary' }];

  useEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  const valid = (config.fields || []).every((field) => {
    const value = (values[field.name] || '').trim();
    if (field.expected) return value === field.expected;
    return !field.required || Boolean(value);
  });
  const choose = (choice) => onClose({ choice: choice.value, values: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])) });
  const primary = choices.find((choice) => choice.tone === 'primary' || choice.tone === 'danger');

  return (
    <dialog ref={element} className="dialog" aria-labelledby="dialog-title" aria-describedby="dialog-description" onCancel={(event) => { event.preventDefault(); onClose(null); }}>
      <form method="dialog" onSubmit={(event) => { event.preventDefault(); if (primary && valid) choose(primary); }}>
        <h2 id="dialog-title">{config.title}</h2>
        {config.description && <p id="dialog-description" className="dialog-text">{config.description}</p>}
        {config.image && <img className="dialog-image" src={config.image} alt="" />}
        {(config.fields || []).map((field, index) => (
          <Field key={field.name} label={field.label} hint={field.hint} optional={!field.required && !field.expected}>
            {field.multiline
              ? <textarea autoFocus={index === 0} rows={3} value={values[field.name]} placeholder={field.placeholder || ''} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />
              : <input autoFocus={index === 0} value={values[field.name]} placeholder={field.placeholder || ''} autoComplete="off" spellCheck={field.expected ? false : undefined} onChange={(event) => setValues({ ...values, [field.name]: event.target.value })} />}
          </Field>
        ))}
        {config.details && <details className="details"><summary>Show details</summary><pre>{config.details}</pre></details>}
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => onClose(null)}>{config.cancelLabel || 'Cancel'}</button>
          {choices.map((choice) => (
            <button
              key={choice.value}
              type={choice === primary ? 'submit' : 'button'}
              className={`button ${choice.tone === 'primary' ? 'primary' : choice.tone === 'danger' ? 'danger' : ''}`}
              disabled={choice.tone !== 'plain' && !valid}
              onClick={choice === primary ? undefined : () => choose(choice)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </form>
    </dialog>
  );
}
