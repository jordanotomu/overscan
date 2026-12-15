import { createHash, randomBytes } from 'node:crypto';
import { readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import type { ProjectData, ProjectImage } from './api.ts';

const IMAGE = /\.(?:png|jpe?g)$/i;
const MAX_DEPTH = 4;
const MAX_IMAGES = 500;
const MAX_DATA = 100;
const MAX_DATA_BYTES = 2 * 1024 * 1024;

export const revisionOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** True if `target` is `root` or somewhere below it. */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve a path from a request to a real file inside `root`. Symlinks are
 * followed before the check, so one can't be used to step outside.
 */
export async function resolveInside(root: string, relative: string): Promise<string | undefined> {
  if (relative.includes('\0')) return undefined;
  try {
    const [base, target] = await Promise.all([realpath(root), realpath(path.resolve(root, relative))]);
    return isInside(base, target) && (await stat(target)).isFile() ? target : undefined;
  } catch {
    return undefined;
  }
}

/** Write through a temporary file, so a crash never leaves half a scene file. */
export async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(tmp, text);
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

const isHidden = (name: string) => name.startsWith('.') || name === 'node_modules' || name === 'dist';

/** Visit every file in `root` that matches, in name order, until `visit` says it has enough. */
async function walk(root: string, pattern: RegExp, visit: (file: string, src: string) => Promise<boolean>): Promise<void> {
  const enter = async (dir: string, depth: number): Promise<boolean> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !isHidden(entry.name) && !(await enter(full, depth + 1))) return false;
      } else if (entry.isFile() && pattern.test(entry.name)) {
        if (!(await visit(full, path.relative(root, full).split(path.sep).join('/')))) return false;
      }
    }
    return true;
  };
  await enter(root, 0);
}

/** PNG and JPEG files a scene in `root` can use, with their sizes. */
export async function listImages(root: string): Promise<ProjectImage[]> {
  const out: ProjectImage[] = [];
  await walk(root, IMAGE, async (file, src) => {
    try {
      const size = imageSize(await readFile(file));
      if (size.type === 'png' || size.type === 'jpg') {
        const { mtimeMs } = await stat(file);
        out.push({ src, width: size.width, height: size.height, version: Math.round(mtimeMs).toString(36) });
      }
    } catch {
      // Not an image after all; leave it out.
    }
    return out.length < MAX_IMAGES;
  });
  return out;
}

/** CSV files, and JSON files that hold a list. Their text goes to the page, which lays charts out itself. */
export async function listData(root: string): Promise<ProjectData[]> {
  const out: ProjectData[] = [];
  await walk(root, /\.(?:csv|json)$/i, async (file, src) => {
    const { size } = await stat(file);
    if (size > MAX_DATA_BYTES) return true;
    const text = await readFile(file, 'utf8');
    if (/\.csv$/i.test(file) || text.trimStart().startsWith('[')) out.push({ src, text });
    return out.length < MAX_DATA;
  });
  return out;
}
