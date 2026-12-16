import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseDeviceLogin } from '../lib/github.mjs';
import { adoptLegacyBinary } from '../lib/tools.mjs';

test('parseDeviceLogin reads the code from older gh output', () => {
  const output = '! First copy your one-time code: ABCD-1234\nOpen this URL to continue in your web browser: https://github.com/login/device\n';
  assert.deepEqual(parseDeviceLogin(output), { code: 'ABCD-1234', url: 'https://github.com/login/device' });
});

test('parseDeviceLogin reads the code from newer gh output', () => {
  const output = '! One-time code (D533-735C) copied to clipboard\nOpen this URL to continue in your web browser: https://github.com/login/device\n';
  assert.deepEqual(parseDeviceLogin(output), { code: 'D533-735C', url: 'https://github.com/login/device' });
});

test('parseDeviceLogin waits when no code has been printed yet', () => {
  assert.equal(parseDeviceLogin('Starting…').code, '');
});

test('adoptLegacyBinary moves an old single-file tool into its folder', (t) => {
  const runtime = mkdtempSync(path.join(os.tmpdir(), 'studio-runtime-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const target = path.join(runtime, 'hugo', 'hugo');
  writeFileSync(path.join(runtime, 'hugo'), 'old binary');

  adoptLegacyBinary(target);

  assert.equal(statSync(path.join(runtime, 'hugo')).isDirectory(), true);
  assert.equal(readFileSync(target, 'utf8'), 'old binary');
});

test('adoptLegacyBinary leaves the current layout and a fresh runtime alone', (t) => {
  const runtime = mkdtempSync(path.join(os.tmpdir(), 'studio-runtime-'));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const target = path.join(runtime, 'gh', 'gh');
  adoptLegacyBinary(target);
  assert.throws(() => statSync(path.join(runtime, 'gh')));

  mkdirSync(path.dirname(target));
  writeFileSync(target, 'current');
  adoptLegacyBinary(target);
  assert.equal(readFileSync(target, 'utf8'), 'current');
});
