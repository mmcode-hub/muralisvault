import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createContent, slugify, urlPathFor, UserError } from '../lib/content.mjs';
import { JPEG, makeSite } from './helpers.mjs';

const neverPublished = { isPublished: async () => false };

function setup(t) {
  const fixture = makeSite();
  t.after(fixture.cleanup);
  return { fixture, content: createContent({ repoDir: fixture.site, runtimeDir: fixture.runtime }) };
}

const entry = (fields = {}) => ({ title: 'Mahabalipuram shore temple', section: 'travel/india', slug: 'mahabalipuram', date: '2026-12-01', draft: true, summary: 'By the sea', body: 'Text', ...fields });

test('sections come from the site, in menu order, and only leaf sections take entries', (t) => {
  const { content } = setup(t);
  const sections = content.listSections();
  assert.deepEqual(sections.map((section) => section.path), ['about', 'profession', 'profession/teaching', 'travel', 'travel/india', 'travel/international']);
  assert.deepEqual(sections.filter((section) => section.acceptsEntries).map((section) => section.label), ['Profession › Teaching', 'Travel › India', 'Travel › International']);
});

test('a new entry is created as a page bundle and listed', async (t) => {
  const { fixture, content } = setup(t);
  const saved = await content.saveEntry(entry(), neverPublished);
  assert.equal(saved.path, 'content/travel/india/mahabalipuram/index.md');
  const text = readFileSync(path.join(fixture.site, 'content/travel/india/mahabalipuram/index.md'), 'utf8');
  assert.match(text, /^title: "Mahabalipuram shore temple"$/m);
  assert.match(text, /^date: 2026-12-01$/m);
  const listed = content.listItems({ tracked: new Set(), changed: new Set() });
  assert.equal(listed.entries[0].title, 'Mahabalipuram shore temple');
  assert.equal(listed.entries[0].state, 'new');
  assert.equal(listed.entries[0].sectionLabel, 'Travel › India');
});

test('editing keeps unknown fields, the time of day and an untouched body', async (t) => {
  const { fixture, content } = setup(t);
  await content.saveEntry({ path: 'content/travel/india/kanchipuram/index.md', title: 'Kanchipuram temples', section: 'travel/india', slug: 'kanchipuram', date: '2026-10-20', draft: false, summary: 'Temples', body: null }, neverPublished);
  const text = readFileSync(path.join(fixture.site, 'content/travel/india/kanchipuram/index.md'), 'utf8');
  assert.match(text, /^weight: 4$/m);
  assert.match(text, /^date: 2026-10-20T08:30:00\+05:30$/m);
  assert.match(text, /\n\nOld body\.\n$/);
  assert.match(text, /^title: "Kanchipuram temples"$/m);
});

test('an unpublished entry can change address; a published one cannot', async (t) => {
  const { fixture, content } = setup(t);
  const first = await content.saveEntry(entry(), neverPublished);
  const moved = await content.saveEntry(entry({ path: first.path, slug: 'shore-temple', section: 'profession/teaching' }), neverPublished);
  assert.equal(moved.path, 'content/profession/teaching/shore-temple/index.md');
  assert.equal(existsSync(path.join(fixture.site, 'content/travel/india/mahabalipuram')), false);
  await assert.rejects(content.saveEntry(entry({ path: moved.path, slug: 'other' }), { isPublished: async () => true }), /already on the website/);
});

test('unsafe paths, sections and names are refused', async (t) => {
  const { content } = setup(t);
  await assert.rejects(content.saveEntry(entry({ slug: '../../hugo' }), neverPublished), UserError);
  await assert.rejects(content.saveEntry(entry({ section: '../..' }), neverPublished), UserError);
  await assert.rejects(content.saveEntry(entry({ section: 'travel' }), neverPublished), /Choose a section/, 'a parent section does not take entries');
  await assert.rejects(content.saveEntry(entry({ path: 'content/../hugo.toml' }), neverPublished), UserError);
  await assert.rejects(content.saveEntry(entry({ image: '../x.jpg' }), neverPublished), UserError);
  assert.throws(() => content.readItem('content/../../etc/index.md'), UserError);
  assert.equal(content.mediaFile('content/travel/india/kanchipuram/index.md', '../../../hugo.toml'), null);
});

test('photos are checked, given unique names and moved in on save', async (t) => {
  const { fixture, content } = setup(t);
  assert.throws(() => content.stageUpload(Buffer.from('<svg/>'), { originalName: 'x.jpg', contentType: 'image/jpeg' }), /JPEG, PNG or WebP/);
  const upload = content.stageUpload(JPEG, { originalName: 'My Temple Photo.JPG', contentType: 'image/jpeg' });
  assert.match(upload.name, /^my-temple-photo-[0-9a-f]{6}\.jpg$/);
  assert.ok(content.mediaFile('', upload.name), 'an uploaded photo can be shown before saving');
  const saved = await content.saveEntry(entry({ image: upload.name, imageAlt: 'Gopuram', uploads: [upload] }), neverPublished);
  assert.ok(existsSync(path.join(fixture.site, 'content/travel/india/mahabalipuram', upload.name)));
  assert.equal(saved.image, upload.name);
  assert.ok(content.mediaFile('', upload.name), 'and after saving');
  assert.ok(content.mediaFile(saved.path, upload.name));
});

test('home, About and section pages save their own fields only', async (t) => {
  const { fixture, content } = setup(t);
  content.savePage({ path: 'content/_index.md', eyebrow: 'Educator · Researcher', tagline: '38 years in Higher Education', summary: 'New intro', title: 'ignored' });
  const home = content.readPage('content/_index.md');
  assert.equal(home.eyebrow, 'Educator · Researcher');
  assert.equal(home.title, 'Home');
  content.savePage({ path: 'content/about/_index.md', title: 'About', description: 'Educator and researcher', body: null });
  const about = readFileSync(path.join(fixture.site, 'content/about/_index.md'), 'utf8');
  assert.match(about, /^showEmptyState: false$/m);
  assert.match(about, /^weight: 1$/m);
  assert.match(about, /Biography\.\n$/);
  content.savePage({ path: 'content/travel/_index.md', title: 'Travel', description: 'Journeys near and far', body: 'An introduction.' });
  assert.equal(content.readPage('content/travel/_index.md').body, 'An introduction.');
  assert.throws(() => content.savePage({ path: 'content/travel/india/kanchipuram/index.md', title: 'x' }), UserError);
});

test('library shows publishing state for entries and pages', (t) => {
  const { content } = setup(t);
  const tracked = new Set(['content/travel/india/kanchipuram/index.md', 'content/about/_index.md', 'content/_index.md']);
  const listed = content.listItems({ tracked, changed: new Set(['content/about/photo.jpg', 'content/travel/india/kanchipuram/x.jpg']) });
  assert.equal(listed.entries.find((item) => item.slug === 'kanchipuram').state, 'changed');
  assert.equal(listed.pages.find((page) => page.kind === 'about').state, 'changed');
  assert.equal(listed.pages.find((page) => page.kind === 'home').state, 'live');
  assert.equal(listed.pages.find((page) => page.path === 'content/travel/_index.md').state, 'new');
  assert.deepEqual(listed.pages.slice(0, 2).map((page) => page.kind), ['home', 'about']);
});

test('deleted entries go to trash and can be restored', async (t) => {
  const { fixture, content } = setup(t);
  const removed = await content.deleteEntry('content/travel/india/kanchipuram/index.md', { isPublished: async () => true });
  assert.equal(removed.state, 'removal');
  assert.equal(existsSync(path.join(fixture.site, 'content/travel/india/kanchipuram')), false);
  assert.equal(content.listItems().trash.length, 1);
  content.restoreEntry(removed.trashId);
  assert.ok(existsSync(path.join(fixture.site, 'content/travel/india/kanchipuram/index.md')));
  assert.equal(content.listItems().trash.length, 0);
});

test('entries with broken front matter are listed but not edited', (t) => {
  const { fixture, content } = setup(t);
  writeFileSync(path.join(fixture.site, 'content/travel/india/kanchipuram/index.md'), 'no front matter');
  const listed = content.listItems();
  assert.equal(listed.entries[0].broken, true);
});

test('slugs and website paths', () => {
  assert.equal(slugify('Café at Kāñcipuram, 2026!'), 'cafe-at-kancipuram-2026');
  assert.equal(slugify('கோயில்'), '');
  assert.equal(urlPathFor('content/_index.md'), '/');
  assert.equal(urlPathFor('content/about/_index.md'), '/about/');
  assert.equal(urlPathFor('content/travel/india/a/index.md'), '/travel/india/a/');
});
