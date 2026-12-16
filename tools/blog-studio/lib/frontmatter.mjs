import { isMap, isScalar, parseDocument, Scalar } from 'yaml';

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/;

/**
 * Splits a Markdown file into its YAML front matter document and body. Accepts Windows line
 * endings and a byte-order mark. The document keeps every key, comment and quoting style,
 * so saving only touches the fields the Studio edits.
 */
export function parseFrontMatter(raw) {
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = FRONT_MATTER.exec(text);
  if (!match) throw new Error('This file has no YAML front matter between --- lines.');
  const doc = parseDocument(match[1]);
  if (doc.errors.length) throw new Error(`The front matter is not valid YAML: ${doc.errors[0].message}`);
  if (doc.contents !== null && !isMap(doc.contents)) throw new Error('The front matter is not a list of fields.');
  return { doc, body: match[2] };
}

/** Starts a front matter document with the given YAML text (used for new entries). */
export function newFrontMatter(yamlText) {
  return parseDocument(yamlText);
}

/** Reads a field as a string ('' when missing). `path` is a key or an array of keys. */
export function readString(doc, path) {
  const value = doc.getIn(Array.isArray(path) ? path : [path]);
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? '' : String(value);
}

/** Reads a YAML boolean, also accepting the strings "true" and "false". */
export function readBoolean(doc, path) {
  const value = doc.getIn(Array.isArray(path) ? path : [path]);
  return value === true || value === 'true';
}

/**
 * Sets a field. An existing scalar keeps its quoting style; a new string is double-quoted
 * like the rest of the site's front matter, and `plain` writes dates and booleans unquoted.
 */
export function writeField(doc, path, value, { plain = false } = {}) {
  const keys = Array.isArray(path) ? path : [path];
  const existing = doc.getIn(keys, true);
  if (isScalar(existing)) {
    existing.value = value;
    if (plain) existing.type = Scalar.PLAIN;
    return;
  }
  const node = doc.createNode(value);
  if (isScalar(node)) node.type = plain ? Scalar.PLAIN : typeof value === 'string' ? Scalar.QUOTE_DOUBLE : node.type;
  doc.setIn(keys, node);
}

/** Joins front matter and body back into a Markdown file with LF line endings. */
export function serialize(doc, body) {
  const header = doc.toString({ lineWidth: 0 }).replace(/\n+$/, '');
  const content = String(body ?? '').replace(/\r\n?/g, '\n').trim();
  return `---\n${header}\n---\n${content ? `\n${content}\n` : ''}`;
}
