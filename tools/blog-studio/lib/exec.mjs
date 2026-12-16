import { spawn } from 'node:child_process';

/** A command that ran but failed. `details` holds its output for the Studio's details view. */
export class CommandError extends Error {
  constructor(message, { command, args, code, stdout = '', stderr = '' } = {}) {
    super(message);
    this.name = 'CommandError';
    this.command = command;
    this.args = args;
    this.code = code;
    this.details = `${command} ${(args || []).join(' ')}\n${stderr || stdout}`.trim();
  }
}

/**
 * Runs a program without a shell and resolves with its exit code and output, whatever the
 * exit code. Output is decoded once at the end, so multi-byte characters split across
 * chunks survive. Rejects only when the program cannot be started (for example ENOENT).
 */
export function run(command, args = [], { cwd, env, input, timeoutMs = 0 } = {}) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(command, args, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out = [];
    const err = [];
    let timer;
    if (timeoutMs > 0) timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      rejectRun(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolveRun({
        code: code ?? (signal ? 1 : 0),
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
      });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

/** Runs a program and returns its trimmed stdout, or throws a CommandError on a non-zero exit. */
export async function runOk(command, args = [], options = {}) {
  const result = await run(command, args, options);
  if (result.code !== 0) {
    throw new CommandError(options.failureMessage || `${command} ${args[0] || ''} failed.`, {
      command, args, ...result,
    });
  }
  return result.stdout.trim();
}
