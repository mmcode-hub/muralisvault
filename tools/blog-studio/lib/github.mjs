import { spawn } from 'node:child_process';
import { CommandError, run } from './exec.mjs';

const GH_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', NO_COLOR: '1', CLICOLOR: '0' };
const LOGIN_TIMEOUT_MS = 15 * 60_000;

/** Git `-c` options that make one git command use the GitHub CLI's sign-in, ignoring other helpers. */
export function credentialArgs(ghPath) {
  const program = ghPath.includes('/') || ghPath.includes('\\') ? `'${ghPath.replaceAll('\\', '/').replaceAll("'", "'\\''")}'` : ghPath;
  return ['-c', 'credential.helper=', '-c', `credential.helper=!${program} auth git-credential`];
}

/**
 * One-time code and address from `gh auth login --web` output. Older gh prints
 * "First copy your one-time code: ABCD-1234"; newer gh (seen in 2.104) prints
 * "One-time code (ABCD-1234) copied to clipboard".
 */
export function parseDeviceLogin(output) {
  return {
    code: /one-time code[:\s(]*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(output)?.[1] || '',
    url: /(https:\/\/github\.com\/login\/device)\b/.exec(output)?.[1] || '',
  };
}

export function createGitHub({ gh, repoDir, repoSlug }) {
  let account = null;
  let checkedAt = 0;
  let login = { running: false, code: '', url: '', error: '', finished: false };

  const exec = (args, timeoutMs = 60_000) => run(gh, args, { cwd: repoDir, env: GH_ENV, timeoutMs });
  const ok = async (args, failureMessage, timeoutMs) => {
    const result = await exec(args, timeoutMs);
    if (result.code !== 0) throw new CommandError(failureMessage, { command: 'gh', args, ...result });
    return result.stdout.trim();
  };

  /** The signed-in GitHub account and whether it may publish, cached for a minute. */
  async function status({ force = false } = {}) {
    if (!force && account && Date.now() - checkedAt < 60_000) return account;
    try {
      const token = await exec(['auth', 'token', '--hostname', 'github.com'], 30_000);
      if (token.code !== 0) {
        account = { connected: false };
      } else {
        const user = await exec(['api', 'user'], 30_000);
        if (user.code !== 0) {
          account = /401|Bad credentials/i.test(user.stderr) ? { connected: false, expired: true } : { connected: true, offline: true };
        } else {
          const { login: name, id, name: fullName } = JSON.parse(user.stdout);
          const repo = await exec(['repo', 'view', repoSlug, '--json', 'viewerPermission'], 30_000);
          const permission = repo.code === 0 ? JSON.parse(repo.stdout).viewerPermission : '';
          account = { connected: true, login: name, name: fullName || name, id, canPublish: ['ADMIN', 'MAINTAIN', 'WRITE'].includes(permission) };
        }
      }
    } catch {
      account = { connected: false, missing: true };
    }
    checkedAt = Date.now();
    return account;
  }

  /** Starts GitHub's device sign-in; the code to type appears in `loginState()` shortly after. */
  function startLogin() {
    if (login.running) return login;
    login = { running: true, code: '', url: 'https://github.com/login/device', error: '', finished: false };
    let output = '';
    let child;
    try {
      child = spawn(gh, ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https', '--skip-ssh-key'], {
        cwd: repoDir, env: { ...process.env, ...GH_ENV }, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch {
      login = { ...login, running: false, error: 'The GitHub sign-in tool could not start. Restart Blog Studio and try again.' };
      return login;
    }
    const timer = setTimeout(() => child.kill(), LOGIN_TIMEOUT_MS);
    const read = (chunk) => {
      output = `${output}${chunk}`.slice(-4000);
      const parsed = parseDeviceLogin(output);
      if (parsed.code) login.code = parsed.code;
      if (parsed.url) login.url = parsed.url;
    };
    child.stdout.setEncoding('utf8').on('data', read);
    child.stderr.setEncoding('utf8').on('data', read);
    child.stdin.end();
    child.on('error', () => {
      clearTimeout(timer);
      login = { ...login, running: false, error: 'The GitHub sign-in tool could not start. Restart Blog Studio and try again.' };
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      account = null;
      login = code === 0
        ? { running: false, code: '', url: '', error: '', finished: true }
        : { ...login, running: false, error: 'GitHub sign-in did not finish. Select Connect GitHub to try again.' };
    });
    return login;
  }

  const loginState = () => login;

  async function createPullRequest({ branch, title, body }) {
    const url = (await ok(['pr', 'create', '--repo', repoSlug, '--base', 'main', '--head', branch, '--title', title, '--body', body],
      'GitHub did not accept the publishing request.')).split(/\s+/).find((part) => /\/pull\/\d+/.test(part)) || '';
    const number = Number(/\/pull\/(\d+)/.exec(url)?.[1]);
    if (!number) throw new CommandError('GitHub did not return the publishing request number.', { command: 'gh', args: ['pr', 'create'], stdout: url });
    return { number, url };
  }

  /** Checks on a pull request, each with a `bucket` of pass, fail, pending, skipping or cancel. */
  async function checks(number) {
    const result = await exec(['pr', 'checks', String(number), '--repo', repoSlug, '--json', 'name,bucket,link']);
    const out = result.stdout.trim();
    if (out.startsWith('[')) return JSON.parse(out);
    if (/no checks reported/i.test(result.stderr)) return [];
    throw new CommandError('Could not read the GitHub checks.', { command: 'gh', args: ['pr', 'checks'], ...result });
  }

  async function pullRequest(number) {
    return JSON.parse(await ok(['pr', 'view', String(number), '--repo', repoSlug, '--json', 'state,url,mergedAt'], 'Could not read the publishing request.'));
  }

  async function merge(number, subject) {
    await ok(['pr', 'merge', String(number), '--repo', repoSlug, '--squash', '--subject', subject], 'GitHub could not publish the changes.', 120_000);
  }

  async function closePullRequest(number) {
    await exec(['pr', 'close', String(number), '--repo', repoSlug, '--comment', 'Closed by Blog Studio before publishing again.']);
  }

  async function deleteBranch(branch) {
    await exec(['api', '--method', 'DELETE', `repos/${repoSlug}/git/refs/heads/${branch}`]);
  }

  return {
    status, startLogin, loginState, createPullRequest, checks, pullRequest, merge, closePullRequest, deleteBranch,
    credentialArgs: () => credentialArgs(gh),
  };
}
