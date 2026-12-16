import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Saves a couple of seconds after the last change, one save at a time. `flush()` saves now
 * and resolves to true when everything is saved. `save` throws an Error with a message for
 * the person when the item cannot be saved yet.
 */
export function useAutosave(save, { delay = 2000, ready = () => true } = {}) {
  const [state, setState] = useState('saved');
  const [error, setError] = useState('');
  const stateRef = useRef('saved');
  const errorRef = useRef('');
  const version = useRef(0);
  const timer = useRef(null);
  const running = useRef(null);
  const saveRef = useRef(save);
  const readyRef = useRef(ready);
  saveRef.current = save;
  readyRef.current = ready;

  const set = useCallback((next, message = '') => {
    stateRef.current = next;
    errorRef.current = message;
    setState(next);
    setError(message);
  }, []);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    while (running.current) await running.current;
    if (stateRef.current === 'saved') return true;
    const started = version.current;
    set('saving');
    running.current = (async () => {
      try {
        await saveRef.current();
        if (version.current === started) {
          set('saved');
        } else {
          set('dirty');
          timer.current = setTimeout(() => { if (readyRef.current()) flush(); }, delay);
        }
        return true;
      } catch (failure) {
        set('error', failure.message || 'This could not be saved.');
        return false;
      }
    })();
    const result = await running.current;
    running.current = null;
    return result;
  }, [delay, set]);

  const markDirty = useCallback(() => {
    version.current += 1;
    if (stateRef.current !== 'saving') set('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { if (readyRef.current()) flush(); }, delay);
  }, [delay, flush, set]);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    const warn = (event) => {
      if (stateRef.current !== 'saved') {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  return { state, error, markDirty, flush, errorMessage: () => errorRef.current, isSaved: () => stateRef.current === 'saved' };
}
