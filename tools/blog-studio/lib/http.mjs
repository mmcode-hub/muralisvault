/** Thrown for a request the Studio refuses; `status` is the HTTP status to answer with. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Refuses requests that did not come from the Studio's own page. The Host check stops DNS
 * rebinding; the Origin and Sec-Fetch-Site checks stop other websites from posting to the
 * Studio; requiring a JSON or image content type forces a CORS preflight, which this server
 * never approves.
 */
export function checkRequest(request, port) {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const host = request.headers.host || '';
  if (!allowedHosts.has(host)) throw new HttpError(403, 'Blog Studio only answers its own page.');
  const origin = request.headers.origin;
  if (origin && !(origin.startsWith('http://') && allowedHosts.has(origin.slice('http://'.length)))) {
    throw new HttpError(403, 'Blog Studio only answers its own page.');
  }
  const site = request.headers['sec-fetch-site'];
  if (site && !['same-origin', 'none'].includes(site)) throw new HttpError(403, 'Blog Studio only answers its own page.');
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const type = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json' && !type.startsWith('image/')) throw new HttpError(415, 'Send JSON.');
  }
}

/** Reads a request body as one Buffer, so multi-byte characters split across chunks stay intact. */
export async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That is too large to send to Blog Studio.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(request, limit = 5 * 1024 * 1024) {
  const type = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Send JSON.');
  const raw = (await readBody(request, limit)).toString('utf8');
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw new HttpError(400, 'The request was not valid JSON.');
  }
}

export function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(body));
}
