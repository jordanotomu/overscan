import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { zstdCompressSync, zstdDecompressSync, constants as zc } from 'node:zlib';

/**
 * Bump when a change to rasterization would make old cached pixels wrong
 * (e.g. new resvg options). SVG-level changes don't need a bump, because the
 * SVG text itself is part of the key.
 */
export const CACHE_VERSION = 2;

/**
 * Cache key for a frame: hash of everything that determines its pixels — the
 * SVG markup, the bytes of referenced assets and fonts, and the cache version.
 */
export function frameKey(svg: string, salt: string): string {
  return createHash('sha256').update(salt).update('\0').update(svg).digest('hex');
}

export interface FrameCache {
  get(key: string): Buffer | undefined;
  set(key: string, pixels: Uint8Array): void;
}

/**
 * Content-addressed on-disk cache of raw RGBA frames, zstd-compressed. Video
 * frames are mostly flat UI colors, so they typically shrink 20-100x.
 * Writes are atomic (temp file + rename), so concurrent workers and crashed
 * renders never leave a torn entry behind.
 */
export class DiskFrameCache implements FrameCache {
  readonly dir: string;
  constructor(dir: string) {
    this.dir = path.resolve(dir);
    mkdirSync(this.dir, { recursive: true });
  }

  private file(key: string): string {
    return path.join(this.dir, key.slice(0, 2), `${key.slice(2)}.rgba.zst`);
  }

  get(key: string): Buffer | undefined {
    const file = this.file(key);
    try {
      const pixels = zstdDecompressSync(readFileSync(file));
      // Modification time doubles as "last used", which is what trimCache sorts by.
      const now = new Date();
      utimesSync(file, now, now);
      return pixels;
    } catch {
      return undefined;
    }
  }

  set(key: string, pixels: Uint8Array): void {
    const file = this.file(key);
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, zstdCompressSync(pixels, { params: { [zc.ZSTD_c_compressionLevel]: 3 } }));
    renameSync(tmp, file);
  }
}

export const DEFAULT_CACHE_BYTES = 2 * 1024 ** 3;

/**
 * Delete the least recently used frames until the cache is under `maxBytes`.
 * Trims to 90% of the limit so a render near it isn't trimming constantly.
 * Returns the cache's size afterwards. Missing files are fine: another
 * process may be trimming the same directory.
 */
export async function trimCache(dir: string, maxBytes: number): Promise<number> {
  const files: { path: string; size: number; used: number }[] = [];
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !/\.rgba\.zst(\.[0-9a-f]+\.tmp)?$/.test(entry.name)) continue;
    const file = path.join(entry.parentPath, entry.name);
    const info = await stat(file).catch(() => undefined);
    if (info) files.push({ path: file, size: info.size, used: info.mtimeMs });
  }
  let total = files.reduce((sum, f) => sum + f.size, 0);
  if (total <= maxBytes) return total;
  files.sort((a, b) => a.used - b.used);
  for (const file of files) {
    if (total <= maxBytes * 0.9) break;
    await rm(file.path, { force: true });
    total -= file.size;
  }
  return total;
}
