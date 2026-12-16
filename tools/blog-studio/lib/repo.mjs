import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { CommandError, run } from './exec.mjs';

/** Raised when the files to publish are already identical on GitHub. */
export class NothingToPublish extends Error {}

/** owner/name of a GitHub remote URL (https or ssh form), or null. */
export function parseGitHubRemote(url) {
  const match = /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

/** Repository paths from `git status --porcelain=v1 -z`, including both sides of a rename. */
export function parseStatus(output) {
  const parts = output.split('\0');
  const files = [];
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (entry.length < 4) continue;
    files.push(entry.slice(3));
    if (entry[0] === 'R' || entry[0] === 'C') {
      index += 1;
      if (parts[index]) files.push(parts[index]);
    }
  }
  return files;
}

export function createRepo({ repoDir, runtimeDir, git = 'git' }) {
  const exec = (args, { env, timeoutMs = 120_000 } = {}) => run(git, args, {
    cwd: repoDir,
    timeoutMs,
    env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', LC_ALL: 'C', ...env },
  });
  const ok = async (args, options = {}) => {
    const result = await exec(args, options);
    if (result.code !== 0) throw new CommandError(options.failureMessage || `git ${args[0]} failed.`, { command: 'git', args, ...result });
    return result.stdout;
  };

  async function currentBranch() {
    const result = await exec(['symbolic-ref', '--quiet', '--short', 'HEAD']);
    return result.code === 0 ? result.stdout.trim() : '';
  }

  /** Content files in the last commit of this copy (what has been published from it). */
  async function trackedFiles() {
    const out = await ok(['ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', 'content']);
    return new Set(out.split('\0').filter(Boolean));
  }

  /** Content files that differ from the last commit, including new and deleted ones. */
  async function changedFiles() {
    const out = await ok(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', 'content']);
    return new Set(parseStatus(out));
  }

  async function isPublished(relPath) {
    return (await exec(['cat-file', '-e', `HEAD:${relPath}`])).code === 0;
  }

  async function remote() {
    // The configured address as written; `remote get-url` would expand url.insteadOf rewrites.
    return parseGitHubRemote(await ok(['config', '--get', 'remote.origin.url']));
  }

  async function fetchMain() {
    await ok(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], {
      timeoutMs: 180_000,
      failureMessage: 'Could not reach GitHub. Check the internet connection.',
    });
  }

  /**
   * Brings this copy up to date with GitHub's main branch without touching unpublished work.
   * `keep` names files just published in `keep.commit`: their index entries are set to that
   * commit first, so the fast-forward accepts them even though they are new or edited here.
   */
  async function syncMain({ keep } = {}) {
    let branch = await currentBranch();
    if (branch.startsWith('blog/')) {
      // Older Studio versions left the copy on a blog/<date>-<slug> branch after publishing.
      const switched = await exec(['switch', '--quiet', 'main']);
      if (switched.code === 0) branch = 'main';
    }
    if (branch !== 'main') return { ok: false, reason: 'not-main', branch };
    if (keep?.paths?.length) {
      await ok(['reset', '--quiet', keep.commit, '--', ...keep.paths]);
    }
    const merge = await exec(['merge', '--ff-only', '--quiet', 'origin/main']);
    if (merge.code !== 0) return { ok: false, reason: 'conflict', details: `${merge.stderr}${merge.stdout}`.trim() };
    await exec(['submodule', 'update', '--init', '--recursive', '--quiet'], { timeoutMs: 300_000 });
    return { ok: true };
  }

  /** Files among `paths` that GitHub's main branch changed since this copy was last updated. */
  async function upstreamChanges(paths) {
    const out = await ok(['diff', '--name-only', '-z', 'HEAD', 'origin/main', '--', ...paths]);
    return out.split('\0').filter(Boolean);
  }

  /**
   * Makes a commit of exactly `paths` on top of GitHub's main branch, using a private index so
   * the working copy, its branch and anything else in progress are left alone.
   */
  async function createCommit({ paths, message, author }) {
    const base = (await ok(['rev-parse', '--verify', 'origin/main^{commit}'])).trim();
    const baseTree = (await ok(['rev-parse', '--verify', `${base}^{tree}`])).trim();
    mkdirSync(runtimeDir, { recursive: true });
    const index = path.join(runtimeDir, `publish-index-${randomUUID()}`);
    const env = { GIT_INDEX_FILE: index };
    try {
      await ok(['read-tree', base], { env });
      await ok(['add', '--all', '--', ...paths], { env });
      const tree = (await ok(['write-tree'], { env })).trim();
      if (tree === baseTree) throw new NothingToPublish('These changes are already on GitHub.');
      const identity = {
        GIT_AUTHOR_NAME: author.name, GIT_AUTHOR_EMAIL: author.email,
        GIT_COMMITTER_NAME: author.name, GIT_COMMITTER_EMAIL: author.email,
      };
      const commit = (await ok(['commit-tree', tree, '-p', base, '-m', message], { env: identity })).trim();
      return { base, commit };
    } finally {
      rmSync(index, { force: true });
      rmSync(`${index}.lock`, { force: true });
    }
  }

  async function push(commit, branch, credentialArgs = []) {
    await ok([...credentialArgs, 'push', '--quiet', 'origin', `${commit}:refs/heads/${branch}`], {
      timeoutMs: 300_000,
      failureMessage: 'Your changes could not be sent to GitHub.',
    });
  }

  return { currentBranch, trackedFiles, changedFiles, isPublished, remote, fetchMain, syncMain, upstreamChanges, createCommit, push };
}
