import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createContent } from '../lib/content.mjs';
import { createPublisher } from '../lib/publisher.mjs';
import { createRepo, parseGitHubRemote, parseStatus } from '../lib/repo.mjs';
import { git, makeRepo, makeSite } from './helpers.mjs';

/** Stands in for the GitHub CLI; merging makes a squash commit on the bare origin like GitHub does. */
function fakeGitHub(origin, { checks = [{ name: 'Build and check', bucket: 'pass', link: 'https://ci' }, { name: 'deploy', bucket: 'skipping', link: '' }] } = {}) {
  const pulls = new Map();
  return {
    pulls,
    closed: [],
    status: async () => ({ connected: true, login: 'murali', name: 'Muralidharan', id: 7, canPublish: true }),
    credentialArgs: () => [],
    async createPullRequest({ branch, title }) {
      const number = pulls.size + 10;
      pulls.set(number, { branch, title, state: 'OPEN' });
      return { number, url: `https://github.com/mmcode-hub/muralisvault/pull/${number}` };
    },
    checks: async () => checks,
    pullRequest: async (number) => ({ state: pulls.get(number).state }),
    async merge(number, subject) {
      const pull = pulls.get(number);
      const tree = git(origin, 'rev-parse', `refs/heads/${pull.branch}^{tree}`);
      const squash = git(origin, 'commit-tree', tree, '-p', 'refs/heads/main', '-m', subject);
      git(origin, 'update-ref', 'refs/heads/main', squash);
      pull.state = 'MERGED';
    },
    deleteBranch: async (branch) => git(origin, 'update-ref', '-d', `refs/heads/${branch}`),
    async closePullRequest(number) {
      pulls.get(number).state = 'CLOSED';
      this.closed.push(number);
    },
  };
}

function setup(t, githubOptions) {
  const fixture = makeSite();
  t.after(fixture.cleanup);
  const origin = makeRepo(fixture);
  const content = createContent({ repoDir: fixture.site, runtimeDir: fixture.runtime });
  const repo = createRepo({ repoDir: fixture.site, runtimeDir: fixture.runtime });
  const github = fakeGitHub(origin, githubOptions);
  const publisher = createPublisher({ content, repo, github, checkSite: async () => {}, runtimeDir: fixture.runtime, siteUrl: 'https://muralisvault.in/', pollMs: 1, noChecksGraceMs: 0 });
  return { fixture, origin, content, repo, github, publisher };
}

const isPublished = (repo) => ({ isPublished: repo.isPublished });

test('publishing sends only the chosen entry and keeps other work in progress', async (t) => {
  const { fixture, origin, content, repo, github, publisher } = setup(t);
  await content.saveEntry({ title: 'Shore temple', section: 'travel/india', slug: 'shore-temple', date: '2026-12-01', draft: false, summary: 'By the sea', body: 'Waves and stone.' }, isPublished(repo));
  await content.saveEntry({ title: 'Unfinished', section: 'profession/teaching', slug: 'unfinished', date: '2026-12-02', draft: true, summary: '', body: '' }, isPublished(repo));
  const kanchipuram = path.join(fixture.site, 'content/travel/india/kanchipuram/index.md');
  writeFileSync(kanchipuram, readFileSync(kanchipuram, 'utf8').replace('Old body.', 'Half-edited body.'));

  await publisher.start(['content/travel/india/shore-temple/index.md']);
  await publisher.settled();
  const job = publisher.current();
  assert.equal(job.status, 'done', job.details);
  assert.deepEqual(job.live, [{ title: 'Shore temple', url: 'https://muralisvault.in/travel/india/shore-temple/' }]);

  const published = git(origin, 'ls-tree', '-r', '--name-only', 'main', 'content');
  assert.match(published, /content\/travel\/india\/shore-temple\/index\.md/);
  assert.doesNotMatch(published, /unfinished/);
  assert.match(git(origin, 'show', 'main:content/travel/india/kanchipuram/index.md'), /Old body\./);
  assert.equal(git(origin, 'log', '-1', '--format=%an <%ae>', 'main'), 'Test <test@example.com>', 'the fake merge commits as Test');
  assert.match(git(origin, 'log', '-1', '--format=%an', `${job.commit}`), /Muralidharan/);

  assert.equal(await repo.currentBranch(), 'main', 'this copy never leaves main');
  assert.equal(git(fixture.site, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', 'main'), 'this copy now matches GitHub');
  const status = [...await repo.changedFiles()];
  assert.deepEqual(status.sort(), ['content/travel/india/kanchipuram/index.md', 'content/profession/teaching/unfinished/index.md'].sort());
  assert.equal(github.pulls.size, 1);
  assert.equal(git(origin, 'for-each-ref', '--format=%(refname)', 'refs/heads/studio'), '', 'the publishing branch is deleted');

  await assert.rejects(publisher.start(['content/travel/india/shore-temple/index.md']), /already published/);
});

test('a failed GitHub check stops publishing and the retry closes the old request', async (t) => {
  const { content, repo, github, publisher } = setup(t, { checks: [{ name: 'Build and check', bucket: 'fail', link: 'https://ci/1' }] });
  await content.saveEntry({ path: 'content/travel/india/kanchipuram/index.md', title: 'Kanchipuram', section: 'travel/india', slug: 'kanchipuram', date: '2026-10-20', draft: false, summary: 'Temples', body: 'New body.' }, isPublished(repo));
  await publisher.start(['content/travel/india/kanchipuram/index.md']);
  await publisher.settled();
  assert.equal(publisher.current().status, 'failed');
  assert.match(publisher.current().message, /GitHub found a problem/);
  assert.match(publisher.current().details, /https:\/\/ci\/1/);
  await publisher.start(['content/travel/india/kanchipuram/index.md']);
  await publisher.settled();
  assert.deepEqual(github.closed, [10]);
});

test('entries that are not ready are refused before anything is sent', async (t) => {
  const { content, repo, github, publisher } = setup(t);
  await content.saveEntry({ title: 'No summary', section: 'travel/india', slug: 'no-summary', date: '2026-12-01', draft: false, summary: '', body: '' }, isPublished(repo));
  await assert.rejects(publisher.start(['content/travel/india/no-summary/index.md']), (error) => /need attention/.test(error.message) && /summary/.test(error.details));
  assert.equal(github.pulls.size, 0);
});

test('removing a published entry publishes the deletion', async (t) => {
  const { origin, content, repo, publisher } = setup(t);
  const removed = await content.deleteEntry('content/travel/india/kanchipuram/index.md', isPublished(repo));
  await publisher.start([`trash:${removed.trashId}`]);
  await publisher.settled();
  assert.equal(publisher.current().status, 'done', publisher.current().details);
  assert.doesNotMatch(git(origin, 'ls-tree', '-r', '--name-only', 'main'), /kanchipuram/);
  assert.equal(content.listItems().trash.length, 0, 'the trash copy is cleared once removed from the website');
});

test('a page changed on GitHub meanwhile is not overwritten', async (t) => {
  const { fixture, origin, content, publisher } = setup(t);
  const other = path.join(fixture.root, 'other');
  git(fixture.root, 'clone', '--quiet', origin, other);
  const about = path.join(other, 'content/about/_index.md');
  writeFileSync(about, readFileSync(about, 'utf8').replace('Biography.', 'Biography from someone else.'));
  git(other, 'commit', '--quiet', '-am', 'Edit About on GitHub');
  git(other, 'push', '--quiet', 'origin', 'main');
  content.savePage({ path: 'content/about/_index.md', title: 'About', description: 'Who I am', body: 'My own biography.' });
  await publisher.start(['content/about/_index.md']);
  await publisher.settled();
  assert.equal(publisher.current().status, 'failed');
  assert.match(publisher.current().message, /Someone else changed this on GitHub/);
});

test('a job interrupted while GitHub was checking continues after a restart', async (t) => {
  const { fixture, content, repo, github } = setup(t);
  await content.saveEntry({ path: 'content/travel/india/kanchipuram/index.md', title: 'Kanchipuram', section: 'travel/india', slug: 'kanchipuram', date: '2026-10-20', draft: false, summary: 'Temples', body: 'Edited.' }, isPublished(repo));
  let release;
  const gate = new Promise((done) => { release = done; });
  const slowChecks = { ...github, checks: async () => { await gate; return [{ name: 'Build', bucket: 'pending' }]; } };
  const first = createPublisher({ content, repo, github: slowChecks, checkSite: async () => {}, runtimeDir: fixture.runtime, siteUrl: 'https://muralisvault.in/', pollMs: 1, checksTimeoutMs: 0 });
  await first.start(['content/travel/india/kanchipuram/index.md']);
  for (let i = 0; i < 200 && first.current().stage !== 'reviewing'; i += 1) await new Promise((done) => setTimeout(done, 10));
  assert.equal(first.current().stage, 'reviewing');
  // A new Studio process reads the saved job and finishes it.
  const second = createPublisher({ content, repo, github, checkSite: async () => {}, runtimeDir: fixture.runtime, siteUrl: 'https://muralisvault.in/', pollMs: 1 });
  second.resume();
  await second.settled();
  assert.equal(second.current().status, 'done', second.current().details);
  release();
  await first.settled();
});

test('git status output with renames is parsed', () => {
  assert.deepEqual(parseStatus(' M content/a/index.md\0?? content/b/index.md\0R  content/new/index.md\0content/old/index.md\0'),
    ['content/a/index.md', 'content/b/index.md', 'content/new/index.md', 'content/old/index.md']);
});

test('GitHub remote addresses are recognised', () => {
  assert.equal(parseGitHubRemote('https://github.com/mmcode-hub/muralisvault.git'), 'mmcode-hub/muralisvault');
  assert.equal(parseGitHubRemote('git@github.com:mmcode-hub/muralisvault.git'), 'mmcode-hub/muralisvault');
  assert.equal(parseGitHubRemote('https://example.com/x/y'), null);
});
