import React from 'react';

const STEPS = [
  ['checking', 'Check the site'],
  ['sending', 'Send to GitHub'],
  ['reviewing', 'GitHub checks the site'],
  ['publishing', 'Publish'],
  ['updating', 'Update this computer'],
];

/** Progress of the current publish, shown until it is closed. */
export default function PublishPanel({ job, onClose, onRetry }) {
  if (!job) return null;
  const at = STEPS.findIndex(([stage]) => stage === (job.status === 'failed' ? job.failedStage : job.stage));
  const heading = job.status === 'running' ? 'Publishing…' : job.status === 'done' ? 'Published' : 'Not published';
  return (
    <section className={`publish-panel ${job.status}`} aria-live="polite" aria-label="Publishing">
      <header>
        <strong>{heading}</strong>
        {job.status !== 'running' && <button type="button" className="close" aria-label="Close" onClick={onClose}>×</button>}
      </header>
      <p className="publish-items">{job.items?.map((item) => item.title).join(', ')}</p>
      <ol className="steps">
        {STEPS.map(([stage, label], index) => {
          let state = '';
          if (job.status === 'done' || index < at) state = 'done';
          else if (index === at) state = job.status === 'failed' ? 'failed' : 'current';
          return <li key={stage} className={state}>{label}</li>;
        })}
      </ol>
      <p className="publish-message">{job.message}</p>
      {job.note && <p className="publish-note">{job.note}</p>}
      {job.status === 'done' && job.live?.length > 0 && (
        <ul className="live-links">
          {job.live.map((link) => <li key={link.url}><a href={link.url} target="_blank" rel="noreferrer">Open “{link.title}” on the website ↗</a></li>)}
        </ul>
      )}
      {job.status === 'failed' && (
        <>
          {job.details && <details className="details"><summary>Show details</summary><pre>{job.details}</pre></details>}
          <div className="row">
            <button type="button" className="button primary" onClick={() => onRetry(job.items.map((item) => item.path))}>Try again</button>
            {job.pr?.url && <a className="button link" href={job.pr.url} target="_blank" rel="noreferrer">Open on GitHub ↗</a>}
          </div>
        </>
      )}
    </section>
  );
}
