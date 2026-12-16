import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { checkRequest, HttpError, readJson } from '../lib/http.mjs';

const request = (headers, method = 'POST') => ({ method, headers: { host: '127.0.0.1:4174', 'content-type': 'application/json', ...headers } });

test('requests from the Studio page are accepted', () => {
  checkRequest(request({ origin: 'http://127.0.0.1:4174', 'sec-fetch-site': 'same-origin' }), 4174);
  checkRequest(request({ host: 'localhost:4174', origin: 'http://localhost:4174' }), 4174);
  checkRequest({ method: 'GET', headers: { host: '127.0.0.1:4174', 'sec-fetch-site': 'none' } }, 4174);
});

test('other websites and DNS rebinding are refused', () => {
  const refused = (headers, method) => assert.throws(() => checkRequest(request(headers, method), 4174), HttpError);
  refused({ host: 'evil.example:4174' });
  refused({ origin: 'https://evil.example' });
  refused({ origin: 'http://127.0.0.1:9999' });
  refused({ 'sec-fetch-site': 'cross-site' }, 'GET');
  refused({ 'content-type': 'text/plain' });
  refused({ 'content-type': 'application/x-www-form-urlencoded' });
});

test('a JSON body split inside a multi-byte character is decoded correctly', async () => {
  const text = 'கோயில் கட்டிடக்கலை '.repeat(5000);
  const bytes = Buffer.from(JSON.stringify({ body: text }));
  const chunks = [];
  for (let offset = 0; offset < bytes.length; offset += 65_537) chunks.push(bytes.subarray(offset, offset + 65_537));
  const stream = Readable.from(chunks);
  stream.headers = { 'content-type': 'application/json' };
  const parsed = await readJson(stream);
  assert.equal(parsed.body, text);
});

test('oversized bodies are refused', async () => {
  const stream = Readable.from([Buffer.alloc(2048, 'a')]);
  stream.headers = { 'content-type': 'application/json' };
  await assert.rejects(readJson(stream, 1024), (error) => error.status === 413);
});
