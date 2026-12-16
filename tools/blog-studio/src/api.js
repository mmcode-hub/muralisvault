const OFFLINE = 'Blog Studio is not running. Start it again from the Blog Studio shortcut, then reload this page.';

/** Error from the Studio server, with optional details for the "Show details" area. */
export class StudioError extends Error {
  constructor(message, details = '') {
    super(message);
    this.details = details;
  }
}

async function handle(response) {
  let data = {};
  try {
    data = await response.json();
  } catch {
    // Not JSON: fall through to a generic message.
  }
  if (!response.ok) throw new StudioError(data.error || 'Blog Studio could not do that.', data.details || '');
  return data;
}

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new StudioError(OFFLINE);
  }
  return handle(response);
}

/** Sends a prepared photo to the Studio; it is kept aside until the entry is saved. */
export async function uploadPhoto(blob, name) {
  let response;
  try {
    response = await fetch(`/api/uploads?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
  } catch {
    throw new StudioError(OFFLINE);
  }
  return handle(response);
}

export const mediaUrl = (itemPath, name) => `/api/media?path=${encodeURIComponent(itemPath || '')}&name=${encodeURIComponent(name || '')}`;
