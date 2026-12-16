#!/usr/bin/env node
// Starts Blog Studio: updates the website copy, installs and builds the editor when needed,
// fetches Hugo and the GitHub CLI, then runs the local server and opens the browser.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { run } from './lib/exec.mjs';
import { defaultRepoDir, isWindows, toolDir } from './lib/platform.mjs';
import { ensureGh, ensureHugo } from './lib/tools.mjs';

const port = Number(process.env.BLOG_STUDIO_PORT) || 4174;
const url = `http://127.0.0.1:${port}`;
const say = (message) => console.log(message);

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function nodeIsSupported() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  return major >= 23 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19);
}

/** Runs a program with its output shown in this window. */
function runVisible(command, args, options = {}) {
  return new Promise((resolveRun) => {
    const child = spawn(command, args, { stdio: 'inherit', windowsHide: true, ...options });
    child.on('error', () => resolveRun(1));
    child.on('close', (code) => resolveRun(code ?? 1));
  });
}

async function studioIsRunning() {
  try {
    const response = await fetch(`${url}/api/status`, { signal: AbortSignal.timeout(1500) });
    return (await response.json()).studio === 'blog-studio';
  } catch {
    return false;
  }
}

function openBrowser(target) {
  if (process.env.BLOG_STUDIO_NO_BROWSER) return;
  const [command, args] = isWindows ? ['explorer.exe', [target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The address is printed below as well.
  }
}

/** Brings the website copy up to date with GitHub, leaving unpublished writing in place. */
async function updateSite() {
  if (process.env.BLOG_STUDIO_NO_UPDATE) return;
  const git = (args, timeoutMs = 120_000) => run('git', args, { cwd: defaultRepoDir, timeoutMs, env: { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });
  let branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim();
  if (branch.startsWith('blog/') && (await git(['switch', '--quiet', 'main'])).code === 0) branch = 'main';
  if (branch !== 'main') {
    say(`This folder is on the "${branch || 'detached'}" branch, so it is not updated automatically.`);
    return;
  }
  say('Getting the latest version of the website…');
  const fetched = await git(['fetch', '--quiet', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], 180_000);
  if (fetched.code !== 0) {
    say('GitHub could not be reached, so the website copy was not updated. You can still write; publishing needs the internet.');
    return;
  }
  if ((await git(['merge', '--ff-only', '--quiet', 'origin/main'])).code !== 0) {
    say('The latest website changes could not be applied over unpublished edits here. Publishing will still work.');
  }
  await git(['submodule', 'update', '--init', '--recursive', '--quiet'], 300_000);
}

function fingerprint(files) {
  const hash = createHash('sha256');
  for (const file of files) hash.update(path.relative(toolDir, file)).update(readFileSync(file));
  return hash.digest('hex');
}

function filesUnder(directory) {
  return readdirSync(directory).sort().flatMap((name) => {
    const full = path.join(directory, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [full];
  });
}

/** npm's own script, so it can run without a shell (npm is a .cmd file on Windows). */
function npmCli() {
  const nodeDir = path.dirname(process.execPath);
  return [
    process.env.npm_execpath,
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].find((candidate) => candidate && candidate.endsWith('.js') && existsSync(candidate));
}

async function ensureDependencies() {
  const stamp = path.join(toolDir, 'node_modules', '.blog-studio-lock');
  const wanted = fingerprint([path.join(toolDir, 'package-lock.json')]);
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return;
  say('Installing the editor (first run or after an update; this takes a minute)…');
  const args = ['ci', '--no-audit', '--no-fund', '--loglevel=error'];
  const cli = npmCli();
  const code = cli
    ? await runVisible(process.execPath, [cli, ...args], { cwd: toolDir })
    : await runVisible(isWindows ? 'npm.cmd ci --no-audit --no-fund --loglevel=error' : 'npm', isWindows ? [] : args, { cwd: toolDir, shell: isWindows });
  if (code !== 0) stop('The editor could not be installed. Check the internet connection and start Blog Studio again.');
  writeFileSync(stamp, wanted);
}

async function ensureBuild() {
  const dist = path.join(toolDir, 'dist');
  const stamp = path.join(dist, '.blog-studio-build');
  const wanted = fingerprint([path.join(toolDir, 'index.html'), path.join(toolDir, 'vite.config.js'), path.join(toolDir, 'package-lock.json'), path.join(toolDir, 'lib', 'slug.mjs'), ...filesUnder(path.join(toolDir, 'src'))]);
  if (existsSync(path.join(dist, 'index.html')) && existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return;
  say('Preparing the editor…');
  const code = await runVisible(process.execPath, [path.join(toolDir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: toolDir });
  if (code !== 0) stop('The editor could not be prepared. Start Blog Studio again; if it keeps failing, send this window\'s text to the site maintainer.');
  writeFileSync(stamp, wanted);
}

async function main() {
  if (!nodeIsSupported()) stop(`Blog Studio needs Node.js 20.19 or newer (this computer has ${process.versions.node}). Install the LTS version from https://nodejs.org and start again.`);
  if (await studioIsRunning()) {
    say(`Blog Studio is already running. Opening ${url}`);
    openBrowser(url);
    return;
  }
  try {
    if ((await run('git', ['--version'])).code !== 0) throw new Error();
  } catch {
    stop('Git is not installed. Install it from https://git-scm.com (or run "Install Blog Studio") and start again.');
  }
  await updateSite();
  await ensureDependencies();
  await ensureBuild();
  let hugo;
  let gh;
  try {
    hugo = await ensureHugo(say);
    gh = await ensureGh(say);
  } catch (error) {
    stop(error.message);
  }
  const server = spawn(process.execPath, [path.join(toolDir, 'server.mjs')], {
    cwd: toolDir,
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, BLOG_STUDIO_HUGO: hugo, BLOG_STUDIO_GH: gh, BLOG_STUDIO_PORT: String(port) },
  });
  server.on('exit', (code) => {
    if (code === 3) console.error(`\nPort ${port} is used by another program. Close it, or start Blog Studio with BLOG_STUDIO_PORT set to another number.\n`);
    process.exit(code ?? 0);
  });
  // Ctrl+C reaches the server too; wait for it to stop Hugo and exit.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => {});
  for (let attempt = 0; attempt < 120 && !(await studioIsRunning()); attempt += 1) {
    await new Promise((done) => setTimeout(done, 250));
  }
  say(`\n  Blog Studio is running at ${url}\n  Your browser opens by itself. Keep this window open while you write;\n  close it, or select Close Studio in the browser, to stop.\n`);
  openBrowser(url);
}

await main();
