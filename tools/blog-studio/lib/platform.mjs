import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const isWindows = process.platform === 'win32';
export const toolDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const defaultRepoDir = path.resolve(toolDir, '..', '..');
export const runtimeDir = path.join(toolDir, '.runtime');

/** Executable file name for this platform: `hugo` on Linux, `hugo.exe` on Windows. */
export function exe(name, windows = isWindows) {
  return windows ? `${name}.exe` : name;
}

/**
 * True when `candidate` lies strictly inside `parent`. Uses path.relative rather than
 * string prefixes, so it works with Windows drive letters and back slashes.
 */
export function isInside(parent, candidate, pathApi = path) {
  const rel = pathApi.relative(pathApi.resolve(parent), pathApi.resolve(candidate));
  if (rel === '' || pathApi.isAbsolute(rel)) return false;
  return rel !== '..' && !rel.startsWith(`..${pathApi.sep}`);
}

/** Converts a platform path into the forward-slash form Git, URLs and the UI use. */
export function toPosix(value, pathApi = path) {
  return value.split(pathApi.sep).join('/');
}

/** Repository-relative POSIX path of an absolute path. */
export function repoRelative(repoDir, absolute, pathApi = path) {
  return toPosix(pathApi.relative(repoDir, absolute), pathApi);
}

/** Absolute platform path of a repository-relative POSIX path. */
export function fromRepo(repoDir, posixPath, pathApi = path) {
  return pathApi.join(repoDir, ...posixPath.split('/'));
}
