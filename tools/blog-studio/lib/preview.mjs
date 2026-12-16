import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { urlPathFor } from './content.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** A free TCP port on the loopback interface. */
export function freePort() {
  return new Promise((resolvePort, rejectPort) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', rejectPort);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

/**
 * Hugo's live preview server, showing drafts and future-dated entries. It renders into the
 * Studio's own folder, so it never mixes with the production check build or `public/`.
 */
export function createPreview({ hugo, repoDir, runtimeDir }) {
  const destination = path.join(runtimeDir, 'preview');
  let child = null;
  let port = 0;
  let starting = null;
  let output = '';

  function start() {
    if (starting) return starting;
    starting = (async () => {
      port = await freePort();
      output = '';
      child = spawn(hugo, [
        'server', '--buildDrafts', '--buildFuture', '--disableFastRender',
        '--bind', '127.0.0.1', '--port', String(port), '--baseURL', 'http://127.0.0.1/',
        '--destination', destination, '--cleanDestinationDir',
      ], { cwd: repoDir, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const current = child;
      await new Promise((resolveStart, rejectStart) => {
        const timer = setTimeout(resolveStart, 120_000);
        const read = (chunk) => {
          output = `${output}${chunk}`.slice(-8000);
          if (output.includes('Web Server is available')) {
            clearTimeout(timer);
            resolveStart();
          }
        };
        current.stdout.setEncoding('utf8').on('data', read);
        current.stderr.setEncoding('utf8').on('data', read);
        current.on('error', (error) => {
          clearTimeout(timer);
          rejectStart(error);
        });
        current.on('exit', () => {
          clearTimeout(timer);
          if (child === current) {
            child = null;
            starting = null;
          }
          rejectStart(new Error(output.trim() || 'Hugo stopped.'));
        });
      });
    })();
    starting.catch(() => {
      starting = null;
    });
    return starting;
  }

  /** Address of an item's preview, once Hugo has rendered the version saved on disk. */
  async function pageUrl(relPath, sourceFile) {
    await start();
    const urlPath = urlPathFor(relPath);
    const rendered = path.join(destination, ...urlPath.split('/').filter(Boolean), 'index.html');
    const saved = statSync(sourceFile).mtimeMs;
    for (let attempt = 0; attempt < 80; attempt += 1) {
      if (existsSync(rendered) && statSync(rendered).mtimeMs >= saved) break;
      await sleep(250);
    }
    // If Hugo could not render the page in time, its own error page explains why.
    return `http://127.0.0.1:${port}${urlPath}`;
  }

  return {
    start,
    pageUrl,
    running: () => Boolean(child),
    lastOutput: () => output,
    stop: () => child?.kill(),
  };
}
