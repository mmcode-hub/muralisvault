import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContent, UserError } from './lib/content.mjs';
import { CommandError, run } from './lib/exec.mjs';
import { createGitHub } from './lib/github.mjs';
import { checkRequest, HttpError, readBody, readJson, sendJson } from './lib/http.mjs';
import { defaultRepoDir, fromRepo, isInside, runtimeDir as defaultRuntimeDir, toolDir } from './lib/platform.mjs';
import { createPreview } from './lib/preview.mjs';
import { createPublisher } from './lib/publisher.mjs';
import { createRepo } from './lib/repo.mjs';
import { findPython } from './lib/tools.mjs';

const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon',
};
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function siteUrlOf(repoDir) {
  try {
    const match = /^\s*baseURL\s*=\s*["']([^"']+)["']/m.exec(readFileSync(path.join(repoDir, 'hugo.toml'), 'utf8'));
    return match ? new URL(match[1]).href : 'https://example.org/';
  } catch {
    return 'https://example.org/';
  }
}

/** Starts Blog Studio's local web server. Returns once it is listening. */
export async function startStudio({
  repoDir = defaultRepoDir,
  runtimeDir = defaultRuntimeDir,
  port = 4174,
  hugo = 'hugo',
  gh = 'gh',
  distDir = path.join(toolDir, 'dist'),
  onQuit = () => {},
  publisherOptions = {},
} = {}) {
  const content = createContent({ repoDir, runtimeDir });
  const repo = createRepo({ repoDir, runtimeDir });
  const repoSlug = await repo.remote().catch(() => null);
  const github = createGitHub({ gh, repoDir, repoSlug: repoSlug || 'unknown/unknown' });
  const preview = createPreview({ hugo, repoDir, runtimeDir });
  const python = findPython();
  const siteUrl = siteUrlOf(repoDir);

  async function checkSite() {
    const output = path.join(runtimeDir, 'check-site');
    const args = ['--gc', '--minify', '--panicOnWarning', '--cleanDestinationDir', '--destination', output];
    const build = await run(hugo, args, { cwd: repoDir, timeoutMs: 600_000 });
    if (build.code !== 0) throw new CommandError('The site could not be built.', { command: 'hugo', args, ...build });
    const found = await python;
    if (!found) return; // GitHub runs the same check before anything is merged.
    const checkArgs = [...found.prefix, path.join('scripts', 'check_site.py'), output];
    const check = await run(found.command, checkArgs, { cwd: repoDir, env: { PYTHONUTF8: '1' }, timeoutMs: 300_000 });
    if (check.code !== 0) throw new CommandError('The site check found a problem.', { command: found.command, args: checkArgs, ...check });
  }

  const publisher = createPublisher({ content, repo, github, checkSite, runtimeDir, siteUrl, ...publisherOptions });

  async function itemWithState(item) {
    const published = ['home', 'about', 'section'].includes(item.kind) ? true : await repo.isPublished(item.path);
    return { ...item, published };
  }

  const routes = {
    'GET /api/status': async () => ({
      studio: 'blog-studio',
      site: { url: siteUrl },
      repository: repoSlug,
      branch: await repo.currentBranch(),
      github: repoSlug ? await github.status() : { connected: false, noRemote: true },
      login: github.loginState(),
      preview: { running: preview.running() },
      siteCheck: Boolean(await python),
      publish: publisher.current(),
    }),
    'GET /api/items': async () => {
      const [tracked, changed] = await Promise.all([repo.trackedFiles(), repo.changedFiles()]);
      return content.listItems({ tracked, changed });
    },
    'GET /api/item': async ({ url }) => itemWithState(content.readItem(url.searchParams.get('path'))),
    'POST /api/entries': async ({ request }) => itemWithState(await content.saveEntry(await readJson(request), { isPublished: repo.isPublished })),
    'POST /api/pages': async ({ request }) => itemWithState(content.savePage(await readJson(request))),
    'POST /api/entries/delete': async ({ request }) => content.deleteEntry((await readJson(request)).path, { isPublished: repo.isPublished }),
    'POST /api/entries/restore': async ({ request }) => itemWithState(content.restoreEntry((await readJson(request)).trashId)),
    'POST /api/trash/purge': async ({ request }) => {
      content.purgeTrash((await readJson(request)).trashId);
      return { ok: true };
    },
    'POST /api/uploads': async ({ request, url }) => {
      const contentType = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const staged = content.stageUpload(await readBody(request, 25 * 1024 * 1024), { originalName: url.searchParams.get('name'), contentType });
      return { ...staged, url: `/api/media?name=${encodeURIComponent(staged.name)}` };
    },
    'GET /api/preview': async ({ url }) => {
      const itemPath = url.searchParams.get('path');
      content.readItem(itemPath);
      return { url: await preview.pageUrl(itemPath, fromRepo(repoDir, itemPath)) };
    },
    'POST /api/github/connect': async () => {
      if (!repoSlug) throw new UserError('This folder is not linked to the website on GitHub.');
      return github.startLogin();
    },
    'POST /api/publish': async ({ request }) => {
      if (!repoSlug) throw new UserError('This folder is not linked to the website on GitHub.');
      return publisher.start((await readJson(request)).paths);
    },
    'POST /api/publish/dismiss': async () => {
      publisher.dismiss();
      return { ok: true };
    },
    'POST /api/quit': async ({ response }) => {
      response.on('finish', () => setTimeout(onQuit, 100));
      return { ok: true };
    },
  };

  function serveMedia(url, response) {
    const file = content.mediaFile(url.searchParams.get('path'), url.searchParams.get('name'));
    if (!file) throw new HttpError(404, 'Photo not found.');
    response.writeHead(200, { 'Content-Type': IMAGE_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    createReadStream(file).pipe(response);
  }

  function serveStatic(pathname, response) {
    let requested;
    try {
      requested = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
    } catch {
      return false;
    }
    const file = path.join(distDir, ...requested.split('/'));
    if (!isInside(distDir, file) || !existsSync(file)) return false;
    response.writeHead(200, {
      'Content-Type': STATIC_TYPES[path.extname(file)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    });
    createReadStream(file).pipe(response);
    return true;
  }

  const server = createServer(async (request, response) => {
    try {
      checkRequest(request, server.address().port);
      const url = new URL(request.url, 'http://127.0.0.1');
      const route = routes[`${request.method} ${url.pathname}`];
      if (route) return sendJson(response, 200, await route({ request, response, url }));
      if (request.method === 'GET' && url.pathname === '/api/media') return serveMedia(url, response);
      if (request.method === 'GET' && !url.pathname.startsWith('/api/') && serveStatic(url.pathname, response)) return undefined;
      throw new HttpError(404, 'Not found.');
    } catch (error) {
      if (error instanceof HttpError) return sendJson(response, error.status, { error: error.message });
      if (error instanceof UserError) return sendJson(response, 400, { error: error.message, details: error.details });
      console.error(error);
      return sendJson(response, 500, { error: 'Something went wrong in Blog Studio.', details: error.details || error.message });
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(port, '127.0.0.1', resolveListen);
  });

  content.cleanStaleUploads();
  publisher.resume();
  preview.start().catch((error) => console.error(`Preview could not start: ${error.message}`));

  return {
    server,
    url: `http://127.0.0.1:${server.address().port}`,
    publisher,
    checkSite,
    close: () => new Promise((done) => {
      preview.stop();
      server.close(() => done());
      server.closeAllConnections?.();
    }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  let studio;
  const stop = async () => {
    await studio?.close();
    process.exit(0);
  };
  try {
    studio = await startStudio({
      port: Number(process.env.BLOG_STUDIO_PORT) || 4174,
      hugo: process.env.BLOG_STUDIO_HUGO || 'hugo',
      gh: process.env.BLOG_STUDIO_GH || 'gh',
      onQuit: stop,
    });
    console.log(`Blog Studio is ready at ${studio.url}`);
  } catch (error) {
    console.error(error.code === 'EADDRINUSE' ? 'Another program is using the Blog Studio port.' : error.message);
    process.exit(error.code === 'EADDRINUSE' ? 3 : 1);
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, stop);
}
