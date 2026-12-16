import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { exe, fromRepo, isInside, toPosix } from '../lib/platform.mjs';

test('isInside works with POSIX paths', () => {
  assert.equal(isInside('/site/content', '/site/content/travel/a/index.md', path.posix), true);
  assert.equal(isInside('/site/content', '/site/content', path.posix), false);
  assert.equal(isInside('/site/content', '/site/content/../hugo.toml', path.posix), false);
  assert.equal(isInside('/site/content', '/site/contents/x', path.posix), false);
  assert.equal(isInside('/site/content', '/site/content/..hidden/x', path.posix), true);
});

test('isInside works with Windows drive letters and back slashes', () => {
  const win = path.win32;
  assert.equal(isInside('C:\\Users\\Prof\\MuralisVault\\content', 'C:\\Users\\Prof\\MuralisVault\\content\\travel\\a\\index.md', win), true);
  assert.equal(isInside('C:\\Users\\Prof\\MuralisVault\\content', 'c:\\users\\prof\\muralisvault\\content\\about\\_index.md', win), true);
  assert.equal(isInside('C:\\Users\\Prof\\MuralisVault\\content', 'C:\\Users\\Prof\\MuralisVault\\hugo.toml', win), false);
  assert.equal(isInside('C:\\Users\\Prof\\MuralisVault\\content', 'D:\\content\\x', win), false);
});

test('repository paths convert between Windows and the forward-slash form', () => {
  assert.equal(toPosix('content\\travel\\a\\index.md', path.win32), 'content/travel/a/index.md');
  assert.equal(fromRepo('C:\\Site', 'content/travel/a/index.md', path.win32), 'C:\\Site\\content\\travel\\a\\index.md');
  assert.equal(exe('hugo', true), 'hugo.exe');
  assert.equal(exe('hugo', false), 'hugo');
});
