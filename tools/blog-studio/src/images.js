const MAX_EDGE = 2400;
const QUALITY = 0.85;

/**
 * Shrinks a photo to at most 2400 pixels on its long side and re-encodes it. This keeps
 * uploads small, turns phone photos the right way up, and drops hidden data such as the
 * GPS location stored in camera photos.
 */
export async function preparePhoto(file) {
  if (/heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name)) {
    throw new Error('This is an iPhone HEIC photo, which browsers cannot read. Open it in the Photos app, save a copy as JPEG, and choose that copy.');
  }
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Choose a JPEG, PNG or WebP photo.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This photo could not be opened. Try saving it again as a JPEG.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const wanted = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
  const blob = await new Promise((done) => canvas.toBlob(done, wanted, QUALITY));
  if (!blob) throw new Error('This photo could not be prepared.');
  const extension = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/png': 'png' }[blob.type] || 'jpg';
  return { blob, name: `${file.name.replace(/\.[^.]*$/, '') || 'photo'}.${extension}`, width, height };
}
