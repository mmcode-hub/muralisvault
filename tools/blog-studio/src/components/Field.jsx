import React, { cloneElement, useId } from 'react';

/**
 * A labelled form control with an optional hint. The hint is linked with aria-describedby
 * rather than placed inside the label, so screen readers announce the label on its own.
 * `children` is one control, or a function receiving the id and aria props for nested markup.
 */
export default function Field({ label, hint, optional = false, className = '', children }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const props = { id, 'aria-describedby': hint ? hintId : undefined };
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}{optional && <em> (optional)</em>}</label>
      {typeof children === 'function' ? children(props) : cloneElement(children, props)}
      {hint && <small id={hintId}>{hint}</small>}
    </div>
  );
}
