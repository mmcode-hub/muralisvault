import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { directlyIn, UserError } from './content.mjs';
import { NothingToPublish } from './repo.mjs';

const MESSAGES = {
  checking: 'Checking that the site builds with your changes…',
  sending: 'Sending your changes to GitHub…',
  reviewing: 'GitHub is building and checking the site. This usually takes one or two minutes…',
  publishing: 'Publishing…',
  updating: 'Updating this computer…',
};
const FAILURES = {
  checking: 'The site could not be built with these changes, so nothing was published. See the details below.',
  sending: 'Your changes could not be sent to GitHub. Check the internet connection and select Publish again.',
  reviewing: 'GitHub could not check the site. Select Publish to try again.',
  publishing: 'GitHub could not publish the changes. Select Publish to try again.',
  updating: 'Your changes are published, but this computer could not be updated. Restart Blog Studio.',
};

/**
 * One-click publishing: build check, commit of exactly the chosen items on top of GitHub's
 * main branch, pull request, wait for GitHub's checks, merge, then update this copy. The job
 * is saved after every step so a reload or restart picks it up where it stopped.
 */
export function createPublisher({ content, repo, github, checkSite, runtimeDir, siteUrl, pollMs = 10_000, checksTimeoutMs = 20 * 60_000, noChecksGraceMs = 2 * 60_000, sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const stateFile = path.join(runtimeDir, 'publish.json');
  let job = load();
  let running = null;

  function load() {
    try {
      return existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : null;
    } catch {
      return null;
    }
  }

  function update(patch) {
    job = { ...job, ...patch, updatedAt: new Date().toISOString() };
    mkdirSync(runtimeDir, { recursive: true });
    writeFileSync(stateFile, JSON.stringify(job, null, 2));
  }

  /** Works out what to publish for each library path, refusing anything not ready. */
  async function prepare(paths) {
    if (!Array.isArray(paths) || paths.length === 0 || paths.length > 200) throw new UserError('Choose something to publish.');
    const changed = await repo.changedFiles();
    const items = [];
    const problems = [];
    for (const itemPath of paths) {
      if (typeof itemPath !== 'string') throw new UserError('Choose something to publish.');
      if (itemPath.startsWith('trash:')) {
        const trashId = itemPath.slice('trash:'.length);
        const entry = content.trashEntry(trashId);
        if (!await repo.isPublished(`${entry.bundle}/index.md`)) continue;
        items.push({ path: itemPath, title: entry.title, kind: 'removal', trashId, gitPaths: [entry.bundle], urlPath: null });
        continue;
      }
      const item = content.readItem(itemPath);
      const itemProblems = content.publishProblems(item);
      if (itemProblems.length) problems.push(`${item.title || item.label || 'Untitled entry'}: ${itemProblems.join(' ')}`);
      const gitPaths = item.kind === 'entry'
        ? [item.bundle]
        : [...new Set([item.path, ...[...changed].filter((file) => directlyIn(file, item.bundle))])];
      const hasChanges = [...changed].some((file) => gitPaths.some((gitPath) => file === gitPath || file.startsWith(`${gitPath}/`)));
      if (!hasChanges) continue;
      items.push({ path: item.path, title: item.title || (item.kind === 'home' ? 'Home page' : 'Untitled'), kind: item.kind, gitPaths, urlPath: item.urlPath, visible: !(item.kind === 'entry' && item.draft) });
    }
    if (problems.length) throw new UserError('Some things need attention before publishing.', problems.join('\n'));
    if (items.length === 0) throw new UserError('Everything here is already published.');
    return items;
  }

  async function waitForChecks() {
    const started = Date.parse(job.checksStartedAt);
    for (;;) {
      const checks = await github.checks(job.pr.number);
      if (checks.length) {
        const failed = checks.filter((check) => ['fail', 'cancel'].includes(check.bucket));
        if (failed.length) {
          throw new UserError('GitHub found a problem while building the site, so nothing was published. Your work is safe on this computer.',
            failed.map((check) => `${check.name}: ${check.link}`).join('\n'));
        }
        if (checks.every((check) => ['pass', 'skipping'].includes(check.bucket))) return;
      } else if (Date.now() - started > noChecksGraceMs) {
        return; // The repository has no checks for pull requests.
      }
      if (Date.now() - started > checksTimeoutMs) {
        throw new UserError('GitHub is taking unusually long to check the site. Select Publish to try again later.', job.pr.url);
      }
      await sleep(pollMs);
    }
  }

  async function steps() {
    const paths = job.items.flatMap((item) => item.gitPaths);
    if (job.stage === 'checking') {
      if (job.previousPr) {
        await github.closePullRequest(job.previousPr.number).catch(() => {});
        if (job.previousBranch) await github.deleteBranch(job.previousBranch).catch(() => {});
      }
      await checkSite();
      update({ stage: 'sending', message: MESSAGES.sending });
    }
    if (job.stage === 'sending') {
      const account = await github.status({ force: true });
      if (!account.connected) throw new UserError('Connect GitHub before publishing.');
      if (account.offline) throw new UserError('GitHub cannot be reached. Check the internet connection and select Publish again.');
      if (!account.canPublish) throw new UserError(`The GitHub account ${account.login} is not allowed to publish this website. Ask the site maintainer to add it as a collaborator with write access.`);
      if (await repo.currentBranch() !== 'main') throw new UserError('Blog Studio publishes from the main copy of the site. Switch this folder back to the main branch and try again.');
      await repo.fetchMain();
      const conflicts = await repo.upstreamChanges(paths);
      if (conflicts.length) {
        throw new UserError('Someone else changed this on GitHub since this computer last updated. Restart Blog Studio to get their changes, then publish again.', conflicts.join('\n'));
      }
      const title = job.items.length === 1 ? `Publish: ${job.items[0].title}` : `Publish ${job.items.length} changes`;
      let commit;
      try {
        ({ commit } = await repo.createCommit({
          paths,
          message: `${title}\n\nSent from Blog Studio.\n\n${job.items.map((item) => `- ${item.title}`).join('\n')}`,
          author: { name: account.name, email: `${account.id}+${account.login}@users.noreply.github.com` },
        }));
      } catch (error) {
        if (!(error instanceof NothingToPublish)) throw error;
        update({ stage: 'updating', message: MESSAGES.updating, alreadyPublished: true });
        return steps();
      }
      const slug = (job.items[0].urlPath || 'changes').split('/').filter(Boolean).at(-1) || 'home';
      const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const branch = `studio/${stamp}-${slug}-${randomBytes(2).toString('hex')}`;
      await repo.push(commit, branch, github.credentialArgs());
      const pr = await github.createPullRequest({
        branch,
        title,
        body: `Published with Blog Studio by @${account.login}.\n\n${job.items.map((item) => `- ${item.kind === 'removal' ? 'Remove ' : ''}${item.title} (\`${item.gitPaths.join('`, `')}\`)`).join('\n')}`,
      });
      update({ stage: 'reviewing', message: MESSAGES.reviewing, commit, branch, pr, title, checksStartedAt: new Date().toISOString() });
    }
    if (job.stage === 'reviewing') {
      await waitForChecks();
      update({ stage: 'publishing', message: MESSAGES.publishing });
    }
    if (job.stage === 'publishing') {
      const state = await github.pullRequest(job.pr.number);
      if (state.state === 'OPEN') await github.merge(job.pr.number, job.title);
      else if (state.state !== 'MERGED') throw new UserError('The publishing request was closed on GitHub, so nothing was published.', job.pr.url);
      await github.deleteBranch(job.branch).catch(() => {});
      update({ stage: 'updating', message: MESSAGES.updating });
    }
    if (job.stage === 'updating') {
      await repo.fetchMain();
      // When GitHub already had these files, origin/main holds the same content as this copy.
      const sync = await repo.syncMain({ keep: { commit: job.commit || 'origin/main', paths } });
      content.clearTrash(job.items.filter((item) => item.trashId).map((item) => item.trashId));
      const live = job.items.filter((item) => item.visible && item.urlPath).map((item) => ({ title: item.title, url: new URL(item.urlPath.slice(1), siteUrl).href }));
      update({
        status: 'done',
        stage: 'done',
        live,
        finishedAt: new Date().toISOString(),
        message: job.alreadyPublished ? 'These changes were already on GitHub. This computer is now up to date.' : 'Published! The website shows the changes in about a minute.',
        note: sync.ok ? '' : 'This computer could not take the latest website changes yet. Restart Blog Studio to update it.',
      });
    }
  }

  async function execute() {
    try {
      await steps();
    } catch (error) {
      const message = error instanceof UserError ? error.message : FAILURES[job.stage] || 'Publishing stopped unexpectedly.';
      update({ status: 'failed', message, details: error.details || error.message || '', failedStage: job.stage });
    } finally {
      running = null;
    }
  }

  return {
    current: () => job,

    async start(paths) {
      if (job?.status === 'running') throw new UserError('Publishing is already in progress.');
      const items = await prepare(paths);
      const previous = job?.status === 'failed' && job.pr ? { previousPr: job.pr, previousBranch: job.branch } : {};
      job = { id: randomUUID(), status: 'running', stage: 'checking', message: MESSAGES.checking, items, startedAt: new Date().toISOString(), ...previous };
      update({});
      running = execute();
      return job;
    },

    /** Continues a job that was in progress when the Studio stopped. */
    resume() {
      if (job?.status !== 'running' || running) return;
      if (['checking', 'sending'].includes(job.stage)) {
        update({ status: 'failed', message: 'Publishing was interrupted when Blog Studio closed. Select Publish to try again.', failedStage: job.stage });
        return;
      }
      running = execute();
    },

    dismiss() {
      if (job?.status === 'running') throw new UserError('Publishing is still in progress.');
      job = null;
      rmSync(stateFile, { force: true });
    },

    /** Resolves when the current job stops (used by tests). */
    settled: () => running || Promise.resolve(),
  };
}
