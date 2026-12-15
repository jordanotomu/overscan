import { createHash, randomBytes } from 'node:crypto';
import { readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import type { ProjectImage } from './api.ts';

const IMAGE = /\.(?:png|jpe?g)$/i;
const MAX_DEPTH = 4;
const MAX_IMAGES = 500;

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

/** PNG and JPEG files a scene in `root` can use, with their sizes. */
export async function listImages(root: string): Promise<ProjectImage[]> {
  const out: ProjectImage[] = [];
  const visit = async (dir: string, depth: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (out.length >= MAX_IMAGES) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH && !isHidden(entry.name)) await visit(full, depth + 1);
      } else if (entry.isFile() && IMAGE.test(entry.name)) {
        try {
          const size = imageSize(await readFile(full));
          if (size.type !== 'png' && size.type !== 'jpg') continue;
          const { mtimeMs } = await stat(full);
          out.push({
            src: path.relative(root, full).split(path.sep).join('/'),
            width: size.width,
            height: size.height,
            version: Math.round(mtimeMs).toString(36),
          });
        } catch {
          // Not an image after all; leave it out.
        }
      }
    }
  };
  await visit(root, 0);
  return out;
}
