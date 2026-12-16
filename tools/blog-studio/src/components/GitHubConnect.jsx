import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

/** Walks through GitHub's device sign-in: copy a code, paste it on github.com, done. */
export default function GitHubConnect({ status, onRefresh, onClose }) {
  const element = useRef(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const account = status?.github;
  const login = status?.login;

  const start = async () => {
    setError('');
    try {
      await api('/api/github/connect', { method: 'POST', body: {} });
      onRefresh(true);
    } catch (failure) {
      setError(failure.message);
    }
  };

  useEffect(() => {
    const dialog = element.current;
    dialog?.showModal();
    if (!account?.connected && !login?.running) start();
    const timer = setInterval(() => onRefresh(true), 2000);
    return () => {
      clearInterval(timer);
      if (dialog?.open) dialog.close();
    };
    // Start once when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(login.code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  let body;
  if (account?.connected) {
    body = account.canPublish === false ? (
      <>
        <p className="dialog-text">Connected to GitHub as <strong>{account.login}</strong>, but this account is not allowed to publish the website yet.</p>
        <p className="dialog-text">Ask the site maintainer to add <strong>{account.login}</strong> as a collaborator with write access, then try again.</p>
      </>
    ) : (
      <p className="dialog-text">Connected to GitHub as <strong>{account.login}</strong>. You can publish now.</p>
    );
  } else if (error || login?.error) {
    body = (
      <>
        <p className="dialog-text error-text">{error || login.error}</p>
        <button type="button" className="button primary" onClick={start}>Try again</button>
      </>
    );
  } else if (login?.code) {
    body = (
      <ol className="connect-steps">
        <li>
          <span>Copy this code:</span>
          <span className="device-code">{login.code}</span>
          <button type="button" className="button" onClick={copy}>{copied ? 'Copied ✓' : 'Copy code'}</button>
        </li>
        <li>
          <span>Open GitHub, sign in if asked, paste the code and select <strong>Continue</strong>, then <strong>Authorize</strong>.</span>
          <a className="button primary" href={login.url || 'https://github.com/login/device'} target="_blank" rel="noreferrer">Open GitHub ↗</a>
        </li>
        <li><span>Come back here. This window updates by itself.</span><span className="spinner" aria-hidden="true" /></li>
      </ol>
    );
  } else {
    body = <p className="dialog-text">Starting GitHub sign-in…</p>;
  }

  return (
    <dialog ref={element} className="dialog connect" aria-labelledby="connect-title" onCancel={(event) => { event.preventDefault(); onClose(false); }}>
      <h2 id="connect-title">Connect GitHub</h2>
      <p className="dialog-text">Blog Studio publishes through GitHub, where the website is kept{status?.repository ? <> (<strong>{status.repository}</strong>)</> : null}. You only need to do this once on this computer.</p>
      {body}
      <div className="dialog-actions">
        <button type="button" className={`button ${account?.connected && account.canPublish !== false ? 'primary' : ''}`} onClick={() => onClose(Boolean(account?.connected && account.canPublish !== false))}>
          {account?.connected && account.canPublish !== false ? 'Continue' : 'Close'}
        </button>
      </div>
    </dialog>
  );
}
