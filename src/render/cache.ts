import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zstdCompressSync, zstdDecompressSync, constants as zc } from 'node:zlib';

/**
 * Bump when a change to rasterization would make old cached pixels wrong
 * (e.g. new resvg options). SVG-level changes don't need a bump, because the
 * SVG text itself is part of the key.
 */
export const CACHE_VERSION = 1;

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
    try {
      return zstdDecompressSync(readFileSync(this.file(key)));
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
