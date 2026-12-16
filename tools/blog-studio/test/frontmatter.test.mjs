import assert from 'node:assert/strict';
import test from 'node:test';
import { newFrontMatter, parseFrontMatter, readBoolean, readString, serialize, writeField } from '../lib/frontmatter.mjs';

const ORIGINAL = `---
title: "Kanchipuram"
date: 2026-10-20T08:30:00+05:30
draft: true
# Keep this entry near the top of its section.
weight: 2
tags: [temples, travel]
summary: "A day at the temples."
image: ""
---

Body text.
`;

test('saving keeps fields and comments the Studio does not edit', () => {
  const { doc, body } = parseFrontMatter(ORIGINAL);
  writeField(doc, 'title', 'Kanchipuram, again');
  writeField(doc, 'draft', false, { plain: true });
  const saved = serialize(doc, body);
  assert.match(saved, /^title: "Kanchipuram, again"$/m);
  assert.match(saved, /^draft: false$/m);
  assert.match(saved, /^# Keep this entry near the top of its section\.$/m);
  assert.match(saved, /^weight: 2$/m);
  assert.match(saved, /^tags: \[ ?temples, travel ?\]$/m);
  assert.match(saved, /^date: 2026-10-20T08:30:00\+05:30$/m, 'an unchanged date keeps its time');
  assert.ok(saved.endsWith('\nBody text.\n'));
});

test('Windows line endings and a byte-order mark are read correctly', () => {
  const { doc, body } = parseFrontMatter(`\uFEFF${ORIGINAL.replaceAll('\n', '\r\n')}`);
  assert.equal(readString(doc, 'title'), 'Kanchipuram');
  assert.equal(readBoolean(doc, 'draft'), true);
  assert.equal(body.trim(), 'Body text.');
  assert.ok(!serialize(doc, body).includes('\r'), 'files are always written with LF');
});

test('Tamil text, quotes and backslashes survive a save and read', () => {
  const doc = newFrontMatter('title: ""\nsummary: ""\n');
  const title = 'கோயில் "கட்டிடக்கலை" C:\\path';
  writeField(doc, 'title', title);
  writeField(doc, 'summary', 'line one\nline two');
  const again = parseFrontMatter(serialize(doc, 'உடல்'));
  assert.equal(readString(again.doc, 'title'), title);
  assert.equal(readString(again.doc, 'summary'), 'line one\nline two');
  assert.equal(again.body.trim(), 'உடல்');
  const twice = parseFrontMatter(serialize(again.doc, again.body));
  assert.equal(readString(twice.doc, 'title'), title, 'no extra escaping on each save');
});

test('nested fields such as the home page params can be written', () => {
  const { doc, body } = parseFrontMatter('---\ntitle: "Home"\nparams:\n  eyebrow: "Old"\n---\n');
  writeField(doc, ['params', 'eyebrow'], 'Educator · Researcher');
  writeField(doc, ['params', 'tagline'], 'New tagline');
  const again = parseFrontMatter(serialize(doc, body));
  assert.equal(readString(again.doc, ['params', 'eyebrow']), 'Educator · Researcher');
  assert.equal(readString(again.doc, ['params', 'tagline']), 'New tagline');
});

test('files without front matter are refused', () => {
  assert.throws(() => parseFrontMatter('Just text'), /no YAML front matter/);
  assert.throws(() => parseFrontMatter('---\n- a list\n---\n'), /not a list of fields/);
});
