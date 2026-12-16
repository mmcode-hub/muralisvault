import { randomBytes, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fromRepo, isInside } from './platform.mjs';
import { newFrontMatter, parseFrontMatter, readBoolean, readString, serialize, writeField } from './frontmatter.mjs';
import { slugify } from './slug.mjs';

/** An error whose message is written for the person using the Studio. */
export class UserError extends Error {
  constructor(message, details = '') {
    super(message);
    this.name = 'UserError';
    this.details = details;
  }
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ASSET_NAME = /^[a-z0-9][a-z0-9._-]*\.(?:jpe?g|png|webp)$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IMAGE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
};
const NEW_ENTRY = 'title: ""\ndate: 2000-01-01\ndraft: true\nsummary: ""\nimage: ""\nimageAlt: ""\nimageCaption: ""\n';
const HOME = 'content/_index.md';
const ABOUT = 'content/about/_index.md';

/** Website path of an entry or page, for example `/travel/india/kanchipuram/`. */
export function urlPathFor(relPath) {
  if (relPath === HOME) return '/';
  const match = /^content\/(.+?)\/(?:_index|index)\.md$/.exec(relPath);
  return match ? `/${match[1]}/` : '/';
}

/** True when a repository path is a file directly inside `folder` (not in a sub-folder). */
export function directlyIn(file, folder) {
  return file.startsWith(`${folder}/`) && !file.slice(folder.length + 1).includes('/');
}

export { slugify };

function text(value, label, { max = 100_000 } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new UserError(`${label} must be text.`);
  if (value.length > max) throw new UserError(`${label} is too long.`);
  return value;
}

function oneLine(value, label, max = 500) {
  return text(value, label, { max }).replace(/\s+/g, ' ').trim();
}

/** Writes a file through a temporary copy, retrying briefly if Windows has it locked. */
function writeFileSafely(target, data) {
  if (existsSync(target) && readFileSync(target, 'utf8') === data) return;
  const temporary = `${target}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(temporary, data);
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(temporary, target);
      return;
    } catch (error) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        rmSync(temporary, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
    }
  }
}

function moveFile(source, target) {
  try {
    renameSync(source, target);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    copyFileSync(source, target);
    unlinkSync(source);
  }
}

export function createContent({ repoDir, runtimeDir }) {
  const contentDir = path.join(repoDir, 'content');
  const trashDir = path.join(runtimeDir, 'trash');
  const uploadDir = path.join(runtimeDir, 'uploads');
  /** Photos uploaded in this session, by file name, so editors can show them before and after saving. */
  const recentUploads = new Map();

  function absoluteContentFile(relPath, pattern, notFound) {
    if (typeof relPath !== 'string' || !pattern.test(relPath)) throw new UserError(notFound);
    const absolute = fromRepo(repoDir, relPath);
    if (!isInside(contentDir, absolute) || !existsSync(absolute)) throw new UserError(notFound);
    return absolute;
  }

  const entryFile = (relPath) => absoluteContentFile(relPath, /^content\/.+\/index\.md$/, 'That entry could not be found. It may have been moved or deleted.');
  const pageFile = (relPath) => absoluteContentFile(relPath, /^content\/(?:.+\/)?_index\.md$/, 'That page could not be found.');

  function readSectionTitle(file, fallback) {
    try {
      const { doc } = parseFrontMatter(readFileSync(file, 'utf8'));
      return { title: readString(doc, 'title') || fallback, weight: Number(readString(doc, 'weight')) || 0 };
    } catch {
      return { title: fallback, weight: 0 };
    }
  }

  /** Every section (a folder with _index.md), in the site's menu order. */
  function listSections() {
    const result = [];
    const walk = (directory, parent, labels) => {
      const children = [];
      for (const name of readdirSync(directory)) {
        const full = path.join(directory, name);
        const index = path.join(full, '_index.md');
        if (statSync(full).isDirectory() && existsSync(index)) {
          children.push({ name, full, ...readSectionTitle(index, name) });
        }
      }
      children.sort((a, b) => a.weight - b.weight || a.title.localeCompare(b.title));
      for (const child of children) {
        const sectionPath = parent ? `${parent}/${child.name}` : child.name;
        const section = { path: sectionPath, title: child.title, label: [...labels, child.title].join(' › '), depth: labels.length, hasChildren: false };
        result.push(section);
        const before = result.length;
        walk(child.full, sectionPath, [...labels, child.title]);
        section.hasChildren = result.length > before;
      }
    };
    walk(contentDir, '', []);
    return result.map((section) => ({ ...section, acceptsEntries: !section.hasChildren && section.path !== 'about' }));
  }

  function sectionLabel(sections, sectionPath) {
    return sections.find((section) => section.path === sectionPath)?.label || sectionPath;
  }

  function readEntry(relPath, { withBody = true } = {}) {
    const { doc, body } = parseFrontMatter(readFileSync(entryFile(relPath), 'utf8'));
    const bundle = relPath.slice(0, -'/index.md'.length);
    const parts = bundle.split('/');
    const rawDate = readString(doc, 'date');
    return {
      kind: 'entry',
      path: relPath,
      bundle,
      section: parts.slice(1, -1).join('/'),
      slug: parts.at(-1),
      title: readString(doc, 'title'),
      date: DATE.test(rawDate.slice(0, 10)) ? rawDate.slice(0, 10) : '',
      draft: readBoolean(doc, 'draft'),
      summary: readString(doc, 'summary'),
      image: readString(doc, 'image'),
      imageAlt: readString(doc, 'imageAlt'),
      imageCaption: readString(doc, 'imageCaption'),
      urlPath: urlPathFor(relPath),
      ...(withBody ? { body: body.trim() } : {}),
    };
  }

  function readPage(relPath, { withBody = true } = {}) {
    const { doc, body } = parseFrontMatter(readFileSync(pageFile(relPath), 'utf8'));
    const kind = relPath === HOME ? 'home' : relPath === ABOUT ? 'about' : 'section';
    const page = {
      kind,
      path: relPath,
      bundle: relPath === HOME ? 'content' : relPath.slice(0, -'/_index.md'.length),
      title: readString(doc, 'title'),
      description: readString(doc, 'description'),
      urlPath: urlPathFor(relPath),
    };
    if (kind === 'home') {
      Object.assign(page, { eyebrow: readString(doc, ['params', 'eyebrow']), tagline: readString(doc, ['params', 'tagline']), summary: readString(doc, ['params', 'summary']) });
    } else if (withBody) {
      page.body = body.trim();
    }
    return page;
  }

  function readItem(relPath) {
    return /\/_index\.md$/.test(relPath) ? readPage(relPath) : readEntry(relPath);
  }

  function findEntryFiles() {
    const found = [];
    const walk = (directory) => {
      for (const name of readdirSync(directory)) {
        const full = path.join(directory, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (name === 'index.md') found.push(path.relative(repoDir, full).split(path.sep).join('/'));
      }
    };
    walk(contentDir);
    return found;
  }

  /** Library listing: entries (newest first), pages, sections and local trash, each with its publishing state. */
  function listItems({ tracked = new Set(), changed = new Set() } = {}) {
    const sections = listSections();
    const state = (files, inside, draft) => {
      const isTracked = files.some((file) => tracked.has(file));
      const isChanged = [...changed].some((file) => files.includes(file) || inside(file));
      if (!isTracked) return 'new';
      if (isChanged) return 'changed';
      return draft ? 'hidden' : 'live';
    };
    const entries = [];
    for (const relPath of findEntryFiles()) {
      try {
        const entry = readEntry(relPath, { withBody: false });
        entries.push({ ...entry, sectionLabel: sectionLabel(sections, entry.section), state: state([relPath], (file) => file.startsWith(`${entry.bundle}/`), entry.draft) });
      } catch (error) {
        entries.push({ kind: 'entry', path: relPath, broken: true, title: relPath.split('/').at(-2), problem: error.message, state: 'live' });
      }
    }
    entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (a.title || '').localeCompare(b.title || ''));
    const pages = [];
    const pageFiles = [HOME, ...sections.map((section) => `content/${section.path}/_index.md`)];
    for (const relPath of pageFiles) {
      try {
        const page = readPage(relPath, { withBody: false });
        const section = sections.find((item) => `content/${item.path}/_index.md` === relPath);
        pages.push({ ...page, label: page.kind === 'home' ? 'Home page' : section?.label || page.title, depth: section?.depth ?? 0, state: state([relPath], (file) => directlyIn(file, page.bundle), false) });
      } catch {
        // A section page without readable front matter is left for hand editing.
      }
    }
    pages.sort((a, b) => (a.kind === 'home' ? -1 : b.kind === 'home' ? 1 : a.kind === 'about' ? -1 : b.kind === 'about' ? 1 : 0));
    return { entries, pages, sections, trash: listTrash() };
  }

  function validateUploads(uploads) {
    if (!Array.isArray(uploads ?? [])) throw new UserError('The photo list is not valid.');
    const names = new Set();
    return (uploads ?? []).map((upload) => {
      if (!upload || !UUID.test(upload.id || '') || !ASSET_NAME.test(upload.name || '') || names.has(upload.name)) {
        throw new UserError('A photo in this entry is not valid. Remove it and add it again.');
      }
      const staged = path.join(uploadDir, upload.id, upload.name);
      if (!existsSync(staged)) throw new UserError('A photo you added is no longer available. Remove it and add it again.');
      names.add(upload.name);
      return { name: upload.name, staged };
    });
  }

  function placeUploads(uploads, targetDir) {
    for (const upload of uploads) {
      const target = path.join(targetDir, upload.name);
      if (existsSync(target)) continue;
      moveFile(upload.staged, target);
      rmSync(path.dirname(upload.staged), { recursive: true, force: true });
      recentUploads.set(upload.name, target);
    }
  }

  /**
   * Creates or updates an entry. `body: null` leaves the article text exactly as it is on disk.
   * An entry that has never been published may change section and web address; the folder moves.
   */
  async function saveEntry(input, { isPublished }) {
    if (!input || typeof input !== 'object') throw new UserError('Nothing to save.');
    const title = oneLine(input.title, 'The title');
    const section = text(input.section, 'The section', { max: 300 });
    const slug = text(input.slug, 'The web address', { max: 80 });
    const date = text(input.date, 'The date', { max: 10 });
    const summary = oneLine(input.summary, 'The summary', 1000);
    const image = text(input.image, 'The cover photo', { max: 200 });
    const imageAlt = oneLine(input.imageAlt, 'The photo description');
    const imageCaption = oneLine(input.imageCaption, 'The photo caption');
    const body = input.body === null || input.body === undefined ? null : text(input.body, 'The article', { max: 2_000_000 });
    const existingPath = input.path ? text(input.path, 'The entry', { max: 500 }) : '';
    if (!title) throw new UserError('Give the entry a title first.');
    const keepsAddress = existingPath && existingPath === `content/${section}/${slug}/index.md`;
    if (!keepsAddress && !SLUG.test(slug)) throw new UserError('The web address can use lowercase English letters, numbers and hyphens, like "temple-visit-2026".');
    if (!DATE.test(date) || Number.isNaN(Date.parse(date))) throw new UserError('Choose a valid date.');
    if (image && !ASSET_NAME.test(image)) throw new UserError('The cover photo must be a JPEG, PNG or WebP file.');
    const uploads = validateUploads(input.uploads);

    const targetBundle = `content/${section}/${slug}`;
    const targetDir = fromRepo(repoDir, targetBundle);
    const validSection = section.split('/').every((part) => /^[\w-][\w.-]*$/.test(part));
    if (!validSection || !isInside(contentDir, targetDir)) throw new UserError('Choose a section for this entry.');

    let doc;
    let currentBody = '';
    let sourceDir = null;
    if (existingPath) {
      const existing = entryFile(existingPath);
      ({ doc, body: currentBody } = parseFrontMatter(readFileSync(existing, 'utf8')));
      sourceDir = path.dirname(existing);
      const existingBundle = existingPath.slice(0, -'/index.md'.length);
      if (existingBundle !== targetBundle) {
        if (await isPublished(existingPath)) throw new UserError('This entry is already on the website, so its section and web address can no longer change.');
        if (!listSections().some((item) => item.path === section && item.acceptsEntries)) throw new UserError('Choose a section for this entry.');
        if (existsSync(targetDir)) throw new UserError('Another entry already uses this web address. Choose a different one.');
      }
    } else {
      if (!listSections().some((item) => item.path === section && item.acceptsEntries)) throw new UserError('Choose a section for this entry.');
      if (existsSync(targetDir)) throw new UserError('Another entry already uses this web address. Choose a different one.');
      doc = newFrontMatter(NEW_ENTRY);
    }
    const uploadNames = new Set(uploads.map((upload) => upload.name));
    if (image && !uploadNames.has(image) && !existsSync(path.join(sourceDir || targetDir, image))) {
      throw new UserError('The cover photo could not be found. Choose it again.');
    }

    if (sourceDir && path.resolve(sourceDir) !== path.resolve(targetDir)) {
      mkdirSync(path.dirname(targetDir), { recursive: true });
      renameSync(sourceDir, targetDir);
    }
    mkdirSync(targetDir, { recursive: true });
    placeUploads(uploads, targetDir);

    writeField(doc, 'title', title);
    if (!existingPath || readString(doc, 'date').slice(0, 10) !== date) writeField(doc, 'date', date, { plain: true });
    writeField(doc, 'draft', Boolean(input.draft), { plain: true });
    writeField(doc, 'summary', summary);
    writeField(doc, 'image', image);
    writeField(doc, 'imageAlt', imageAlt);
    writeField(doc, 'imageCaption', imageCaption);
    const relPath = `${targetBundle}/index.md`;
    writeFileSafely(path.join(targetDir, 'index.md'), serialize(doc, body ?? currentBody));
    return readEntry(relPath);
  }

  /** Updates the home page, About page or a section's introduction. */
  function savePage(input) {
    if (!input || typeof input !== 'object') throw new UserError('Nothing to save.');
    const relPath = text(input.path, 'The page', { max: 500 });
    const file = pageFile(relPath);
    const { doc, body: currentBody } = parseFrontMatter(readFileSync(file, 'utf8'));
    if (relPath === HOME) {
      writeField(doc, ['params', 'eyebrow'], oneLine(input.eyebrow, 'The line above your name'));
      writeField(doc, ['params', 'tagline'], oneLine(input.tagline, 'The tagline'));
      writeField(doc, ['params', 'summary'], oneLine(input.summary, 'The introduction', 1500));
      writeFileSafely(file, serialize(doc, currentBody));
      return readPage(relPath);
    }
    const title = oneLine(input.title, 'The title');
    if (!title) throw new UserError('The page needs a title.');
    const body = input.body === null || input.body === undefined ? null : text(input.body, 'The page text', { max: 2_000_000 });
    const uploads = validateUploads(input.uploads);
    placeUploads(uploads, path.dirname(file));
    writeField(doc, 'title', title);
    writeField(doc, 'description', oneLine(input.description, 'The introduction', 1500));
    writeFileSafely(file, serialize(doc, body ?? currentBody));
    return readPage(relPath);
  }

  /** Things that must be fixed before an item can go on the website. */
  function publishProblems(item) {
    const problems = [];
    if (item.kind === 'entry') {
      if (!item.title) problems.push('Add a title.');
      if (!item.draft && !item.summary) problems.push('Add a short summary. It appears on the home page and in search.');
      if (!item.draft && !item.body) problems.push('Write the article text.');
      if (item.image && !item.imageAlt) problems.push('Describe the cover photo for readers who cannot see it.');
    } else if (item.kind !== 'home' && !item.title) {
      problems.push('Add a title.');
    }
    return problems;
  }

  // Photos -------------------------------------------------------------------------------

  /** Stores an uploaded photo until the entry is saved. The returned name is unique. */
  function stageUpload(buffer, { originalName, contentType }) {
    const type = IMAGE_TYPES[contentType];
    if (!type || buffer.length < 12 || !type.magic(buffer)) throw new UserError('Choose a JPEG, PNG or WebP photo.');
    const base = slugify(String(originalName || '').replace(/\.[^.]*$/, '')).slice(0, 40).replace(/-+$/, '') || 'photo';
    const name = `${base}-${randomBytes(3).toString('hex')}.${type.ext}`;
    const id = randomUUID();
    mkdirSync(path.join(uploadDir, id), { recursive: true });
    const staged = path.join(uploadDir, id, name);
    writeFileSync(staged, buffer);
    recentUploads.set(name, staged);
    return { id, name };
  }

  /** File of a photo shown in the editor: from the item's folder, or one uploaded in this session. */
  function mediaFile(itemPath, name) {
    if (typeof name !== 'string' || !ASSET_NAME.test(name)) return null;
    if (typeof itemPath === 'string' && /^content\/(?:.+\/)?_?index\.md$/.test(itemPath)) {
      const file = path.join(path.dirname(fromRepo(repoDir, itemPath)), name);
      if (isInside(contentDir, file) && existsSync(file)) return file;
    }
    const recent = recentUploads.get(name);
    return recent && existsSync(recent) ? recent : null;
  }

  /** Removes photos that were uploaded but never saved, after two days. */
  function cleanStaleUploads(maxAgeMs = 2 * 24 * 3600_000) {
    if (!existsSync(uploadDir)) return;
    for (const id of readdirSync(uploadDir)) {
      const folder = path.join(uploadDir, id);
      if (Date.now() - statSync(folder).mtimeMs > maxAgeMs) rmSync(folder, { recursive: true, force: true });
    }
  }

  // Trash --------------------------------------------------------------------------------

  function trashRecord(id) {
    if (!UUID.test(id || '')) throw new UserError('That deleted entry could not be found.');
    const folder = path.join(trashDir, id);
    let record;
    try {
      record = JSON.parse(readFileSync(path.join(folder, 'record.json'), 'utf8'));
    } catch {
      throw new UserError('That deleted entry could not be found.');
    }
    const bundle = record?.entry?.bundle;
    if (typeof bundle !== 'string' || !/^content\/.+/.test(bundle) || !isInside(contentDir, fromRepo(repoDir, bundle))) {
      throw new UserError('That deleted entry could not be found.');
    }
    return { ...record, id, folder };
  }

  function listTrash() {
    if (!existsSync(trashDir)) return [];
    return readdirSync(trashDir).flatMap((id) => {
      try {
        const { entry, published, deletedAt } = trashRecord(id);
        return [{ ...entry, trashId: id, published: Boolean(published), deletedAt, state: published ? 'removal' : 'trash' }];
      } catch {
        return [];
      }
    }).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  async function deleteEntry(relPath, { isPublished }) {
    const entry = readEntry(relPath, { withBody: false });
    const bundleDir = fromRepo(repoDir, entry.bundle);
    const published = await isPublished(relPath);
    const id = randomUUID();
    const folder = path.join(trashDir, id);
    mkdirSync(folder, { recursive: true });
    try {
      writeFileSync(path.join(folder, 'record.json'), JSON.stringify({ entry, published, deletedAt: new Date().toISOString() }));
      renameSync(bundleDir, path.join(folder, 'bundle'));
    } catch (error) {
      rmSync(folder, { recursive: true, force: true });
      throw error;
    }
    return { ...entry, trashId: id, published, state: published ? 'removal' : 'trash' };
  }

  function restoreEntry(trashId) {
    const { entry, folder } = trashRecord(trashId);
    const bundleDir = fromRepo(repoDir, entry.bundle);
    if (existsSync(bundleDir)) throw new UserError('Another entry now uses this web address, so this one cannot be restored there.');
    mkdirSync(path.dirname(bundleDir), { recursive: true });
    renameSync(path.join(folder, 'bundle'), bundleDir);
    rmSync(folder, { recursive: true, force: true });
    return readEntry(`${entry.bundle}/index.md`);
  }

  function trashEntry(trashId) {
    return trashRecord(trashId).entry;
  }

  /** Deletes a trashed entry for good; only for entries that never reached the website. */
  function purgeTrash(trashId) {
    const record = trashRecord(trashId);
    if (record.published) throw new UserError('This entry is still on the website. Remove it from the website first.');
    rmSync(record.folder, { recursive: true, force: true });
  }

  function clearTrash(trashIds) {
    for (const id of trashIds) {
      try {
        rmSync(trashRecord(id).folder, { recursive: true, force: true });
      } catch {
        // Already cleared.
      }
    }
  }

  return {
    listSections, listItems, readItem, readEntry, readPage, saveEntry, savePage, publishProblems,
    stageUpload, mediaFile, cleanStaleUploads, deleteEntry, restoreEntry, trashEntry, purgeTrash, clearTrash,
  };
}
