// End-to-end check of a real Blog Studio on this machine: downloads Hugo and the GitHub CLI
// if needed, starts the server on a temporary copy of the site, writes a Tamil entry with a
// photo, renders its preview, runs the production build and site check, and stops.
// Run with `npm run smoke`. Used by CI on Windows and Linux.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { startStudio } from '../server.mjs';
import { defaultRepoDir } from '../lib/platform.mjs';
import { freePort } from '../lib/preview.mjs';
import { ensureGh, ensureHugo } from '../lib/tools.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const step = (message) => console.log(`- ${message}`);
const root = mkdtempSync(path.join(os.tmpdir(), 'blog-studio-smoke-'));
const site = path.join(root, 'site');
let studio;
let quitCalled = false;

try {
  step('copy the site');
  for (const name of ['hugo.toml', 'archetypes', 'assets', 'content', 'layouts', 'scripts', 'static', 'themes']) {
    if (existsSync(path.join(defaultRepoDir, name))) cpSync(path.join(defaultRepoDir, name), path.join(site, name), { recursive: true, filter: (source) => !source.includes(`${path.sep}.git`) });
  }
  const git = (...args) => execFileSync('git', args, { cwd: site, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 'Smoke', GIT_AUTHOR_EMAIL: 'smoke@example.com', GIT_COMMITTER_NAME: 'Smoke', GIT_COMMITTER_EMAIL: 'smoke@example.com' } });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'core.autocrlf', 'false');
  git('remote', 'add', 'origin', 'https://github.com/mmcode-hub/muralisvault.git');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'Smoke test copy');

  step('find or download Hugo and the GitHub CLI');
  const hugo = await ensureHugo(step);
  const gh = await ensureGh(step);

  step('start Blog Studio');
  studio = await startStudio({ repoDir: site, runtimeDir: path.join(root, 'runtime'), port: await freePort(), hugo, gh, onQuit: () => { quitCalled = true; } });
  const { url } = studio;
  const port = new URL(url).port;
  const call = async (route, { method = 'GET', body, headers = {} } = {}) => {
    const response = await fetch(`${url}${route}`, { method, headers: { ...(body !== undefined && !Buffer.isBuffer(body) ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: Buffer.isBuffer(body) ? body : body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  };

  const status = await call('/api/status');
  assert.equal(status.data.studio, 'blog-studio');
  assert.equal(status.data.repository, 'mmcode-hub/muralisvault');
  assert.match((await call('/')).data, /<div id="app">|<main id="app">/, 'the editor page is served');

  step('refuse requests from other websites');
  assert.equal((await call('/api/entries', { method: 'POST', body: {}, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('/api/entries', { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain' } })).status, 415);
  // fetch() cannot change the Host header, so use http.request to imitate DNS rebinding.
  const rebinding = await new Promise((done, fail) => {
    http.get({ host: '127.0.0.1', port, path: '/api/items', headers: { Host: `evil.example:${port}` } }, (response) => { response.resume(); done(response.statusCode); }).on('error', fail);
  });
  assert.equal(rebinding, 403);

  step('list sections, entries and pages');
  const items = (await call('/api/items')).data;
  assert.ok(items.sections.some((section) => section.path === 'travel/india' && section.acceptsEntries));
  assert.ok(items.pages.some((page) => page.kind === 'about'));

  step('save a Tamil entry with a photo');
  const upload = (await call('/api/uploads?name=Temple%20photo.png', { method: 'POST', body: PNG, headers: { 'Content-Type': 'image/png' } })).data;
  const title = 'காஞ்சிபுரம் கோயில்கள்';
  const saved = await call('/api/entries', { method: 'POST', body: { title, section: 'travel/india', slug: 'kanchipuram-smoke', date: '2026-12-16', draft: false, summary: 'கோயில் கட்டிடக்கலை', image: upload.name, imageAlt: 'A tiny test image', imageCaption: '', body: `முதல் பத்தி.\n\n{{< figure src="${upload.name}" alt="Test" >}}`, uploads: [upload] } });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const file = path.join(site, 'content', 'travel', 'india', 'kanchipuram-smoke', 'index.md');
  const text = readFileSync(file, 'utf8');
  assert.ok(text.includes(title) && !text.includes('\r'), 'saved as UTF-8 with LF line endings');
  assert.ok(existsSync(path.join(path.dirname(file), upload.name)), 'the photo is in the entry folder');

  step('render the preview');
  const preview = await call(`/api/preview?path=${encodeURIComponent(saved.data.path)}`);
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  const page = await (await fetch(preview.data.url)).text();
  assert.ok(page.includes(title), 'the preview shows the new entry');

  step('build and check the production site');
  await studio.checkSite();

  step('stop');
  assert.equal((await call('/api/quit', { method: 'POST', body: {} })).status, 200);
  await new Promise((done) => setTimeout(done, 300));
  assert.ok(quitCalled);
  console.log('Smoke test passed.');
} finally {
  await studio?.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
