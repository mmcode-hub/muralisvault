import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { exe, isWindows, runtimeDir } from './platform.mjs';
import { run } from './exec.mjs';

export const HUGO_VERSION = '0.167.0';
export const GH_VERSION = '2.107.0';

export const hugoInstallPath = path.join(runtimeDir, 'hugo', exe('hugo'));
export const ghInstallPath = path.join(runtimeDir, 'gh', exe('gh'));

/** Release archive of Hugo Extended for this machine, or null when there is none to download. */
export function hugoAsset(platform = process.platform, arch = process.arch) {
  // Hugo publishes Windows builds for x64 only; Windows on Arm runs them through emulation.
  if (platform === 'win32') return `hugo_extended_${HUGO_VERSION}_windows-amd64.zip`;
  if (platform === 'linux' && arch === 'x64') return `hugo_extended_${HUGO_VERSION}_linux-amd64.tar.gz`;
  if (platform === 'linux' && arch === 'arm64') return `hugo_extended_${HUGO_VERSION}_linux-arm64.tar.gz`;
  return null;
}

/** Release archive of the GitHub CLI for this machine, or null when there is none to download. */
export function ghAsset(platform = process.platform, arch = process.arch) {
  const cpu = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'amd64' : null;
  if (!cpu) return null;
  if (platform === 'win32') return `gh_${GH_VERSION}_windows_${cpu}.zip`;
  if (platform === 'linux') return `gh_${GH_VERSION}_linux_${cpu}.tar.gz`;
  return null;
}

async function versionOf(command) {
  try {
    const result = await run(command, ['version'], { timeoutMs: 20_000 });
    return result.code === 0 ? result.stdout : '';
  } catch {
    return '';
  }
}

async function download(url, destination) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
  if (!response.ok || !response.body) throw new Error(`Download failed (${response.status}): ${url}`);
  const partial = `${destination}.partial`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  renameSync(partial, destination);
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

function expectedChecksum(sums, name) {
  for (const line of sums.split(/\r?\n/)) {
    const [digest, file] = line.trim().split(/\s+/);
    if (file === name && /^[a-f0-9]{64}$/.test(digest || '')) return digest;
  }
  return null;
}

async function extract(archive, destination) {
  mkdirSync(destination, { recursive: true });
  // Windows 10 and 11 ship bsdtar as System32\tar.exe, which reads zip files. Call it by
  // full path so the GNU tar from Git Bash, which cannot, is never picked up instead.
  const tar = isWindows ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const flags = archive.endsWith('.zip') ? '-xf' : '-xzf';
  const result = await run(tar, [flags, archive, '-C', destination]);
  if (result.code !== 0) throw new Error(`Could not unpack ${path.basename(archive)}: ${result.stderr.trim()}`);
}

function findFile(directory, name) {
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry === name) {
      return full;
    }
  }
  return null;
}

/** Downloads a release archive, checks it against the published checksum and installs one binary. */
async function install({ label, baseUrl, asset, checksums, binary, target, log }) {
  const downloads = path.join(runtimeDir, 'downloads');
  const work = path.join(runtimeDir, `unpack-${path.basename(path.dirname(target))}`);
  mkdirSync(downloads, { recursive: true });
  rmSync(work, { recursive: true, force: true });
  const archive = path.join(downloads, asset);
  log(`Downloading ${label} (first run only)…`);
  await download(`${baseUrl}/${asset}`, archive);
  const sums = await fetch(`${baseUrl}/${checksums}`, { signal: AbortSignal.timeout(60_000) });
  if (!sums.ok) throw new Error(`Could not download the ${label} checksums (${sums.status}).`);
  const expected = expectedChecksum(await sums.text(), asset);
  if (!expected || expected !== await sha256(archive)) {
    rmSync(archive, { force: true });
    throw new Error(`The downloaded ${label} did not match its published checksum, so it was not installed.`);
  }
  await extract(archive, work);
  const found = findFile(work, binary);
  if (!found) throw new Error(`${binary} was not found inside ${asset}.`);
  mkdirSync(path.dirname(target), { recursive: true });
  rmSync(target, { force: true });
  renameSync(found, target);
  rmSync(work, { recursive: true, force: true });
  rmSync(archive, { force: true });
}

/**
 * Earlier Studio versions kept each tool as a single file at `.runtime/<name>`, where the
 * current layout needs a folder (`.runtime/<name>/<binary>`). Moves such a leftover file
 * into the folder so it can be reused, instead of failing with EEXIST on mkdir.
 */
export function adoptLegacyBinary(target) {
  const folder = path.dirname(target);
  if (!existsSync(folder) || statSync(folder).isDirectory()) return;
  const aside = `${folder}.legacy`;
  rmSync(aside, { force: true });
  renameSync(folder, aside);
  mkdirSync(folder, { recursive: true });
  renameSync(aside, target);
}

/** Path of a Hugo Extended binary of the required version, downloading one if needed. */
export async function ensureHugo(log = console.log) {
  if (process.env.BLOG_STUDIO_HUGO) return process.env.BLOG_STUDIO_HUGO;
  adoptLegacyBinary(hugoInstallPath);
  const wanted = `v${HUGO_VERSION}`;
  if (existsSync(hugoInstallPath) && (await versionOf(hugoInstallPath)).includes(wanted)) return hugoInstallPath;
  const system = await versionOf('hugo');
  if (system.includes(wanted) && system.includes('extended')) return 'hugo';
  const asset = hugoAsset();
  if (!asset) throw new Error(`Blog Studio downloads Hugo for Windows and Linux only. Install Hugo Extended ${HUGO_VERSION} and start the Studio again.`);
  await install({
    label: `Hugo ${HUGO_VERSION}`,
    baseUrl: `https://github.com/gohugoio/hugo/releases/download/v${HUGO_VERSION}`,
    asset,
    checksums: `hugo_${HUGO_VERSION}_checksums.txt`,
    binary: exe('hugo'),
    target: hugoInstallPath,
    log,
  });
  if (!(await versionOf(hugoInstallPath)).includes(wanted)) throw new Error('The downloaded Hugo did not start.');
  return hugoInstallPath;
}

/** Path of a GitHub CLI binary, downloading one if none is installed. */
export async function ensureGh(log = console.log) {
  if (process.env.BLOG_STUDIO_GH) return process.env.BLOG_STUDIO_GH;
  adoptLegacyBinary(ghInstallPath);
  if (existsSync(ghInstallPath) && (await versionOf(ghInstallPath)).includes(GH_VERSION)) return ghInstallPath;
  if (await versionOf('gh')) return 'gh';
  const asset = ghAsset();
  if (!asset) throw new Error('Blog Studio downloads the GitHub CLI for Windows and Linux only. Install it from https://cli.github.com and start the Studio again.');
  await install({
    label: `GitHub CLI ${GH_VERSION}`,
    baseUrl: `https://github.com/cli/cli/releases/download/v${GH_VERSION}`,
    asset,
    checksums: `gh_${GH_VERSION}_checksums.txt`,
    binary: exe('gh'),
    target: ghInstallPath,
    log,
  });
  return ghInstallPath;
}

/**
 * Python 3.11+ for the optional site check, or null. On Windows the `python` command can be
 * the Microsoft Store placeholder, which prints a notice instead of a version, so only a real
 * "Python 3.x" answer counts.
 */
export async function findPython() {
  const candidates = isWindows ? [['py', ['-3']], ['python', []], ['python3', []]] : [['python3', []], ['python', []]];
  for (const [command, prefix] of candidates) {
    try {
      const result = await run(command, [...prefix, '--version'], { timeoutMs: 15_000 });
      const match = /Python 3\.(\d+)/.exec(`${result.stdout}${result.stderr}`);
      if (result.code === 0 && match && Number(match[1]) >= 11) return { command, prefix };
    } catch {
      // Not installed under this name; try the next one.
    }
  }
  return null;
}
