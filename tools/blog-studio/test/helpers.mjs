import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1]);

function write(root, file, text) {
  const full = path.join(root, ...file.split('/'));
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
}

/** A small Hugo site shaped like Murali's Vault, in a temporary folder. */
export function makeSite() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'blog-studio-'));
  const site = path.join(root, 'site');
  const runtime = path.join(root, 'runtime');
  write(site, 'hugo.toml', 'baseURL = "https://muralisvault.in/"\n');
  write(site, 'content/_index.md', '---\ntitle: "Home"\nparams:\n  eyebrow: "Educator"\n  tagline: "38 years"\n  summary: "Intro"\n---\n');
  write(site, 'content/about/_index.md', '---\ntitle: "About"\ndescription: "Who I am"\nweight: 1\nshowEmptyState: false\n---\n\nBiography.\n');
  write(site, 'content/travel/_index.md', '---\ntitle: "Travel"\ndescription: "Journeys"\nweight: 3\n---\n');
  write(site, 'content/travel/india/_index.md', '---\ntitle: "India"\ndescription: "Within India"\nweight: 1\n---\n');
  write(site, 'content/travel/international/_index.md', '---\ntitle: "International"\nweight: 2\n---\n');
  write(site, 'content/profession/_index.md', '---\ntitle: "Profession"\nweight: 2\n---\n');
  write(site, 'content/profession/teaching/_index.md', '---\ntitle: "Teaching"\nweight: 1\n---\n');
  write(site, 'content/travel/india/kanchipuram/index.md', '---\ntitle: "Kanchipuram"\ndate: 2026-10-20T08:30:00+05:30\ndraft: false\nweight: 4\nsummary: "Temples"\nimage: ""\nimageAlt: ""\nimageCaption: ""\n---\n\nOld body.\n');
  return { root, site, runtime, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' } }).trim();
}

/** Turns a site folder into a clone of a bare "GitHub" repository with one commit on main. */
export function makeRepo(fixture) {
  const origin = path.join(fixture.root, 'origin.git');
  git(fixture.root, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  git(fixture.site, 'init', '--quiet', '--initial-branch=main');
  git(fixture.site, 'config', 'core.autocrlf', 'false');
  git(fixture.site, 'add', '.');
  git(fixture.site, 'commit', '--quiet', '-m', 'Initial site');
  git(fixture.site, 'remote', 'add', 'origin', origin);
  git(fixture.site, 'push', '--quiet', 'origin', 'main');
  git(fixture.site, 'fetch', '--quiet', 'origin');
  return origin;
}
