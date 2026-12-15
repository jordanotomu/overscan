import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import { AssetError, layoutClip, type CompiledClip, type ImageAsset } from './layout.ts';
import './node/fonts.ts';
import type { Clip } from './scene/schema.ts';

export { AssetError, type CompiledClip, type CompiledScene, type ImageAsset } from './layout.ts';

export interface CompileOptions {
  /** Directory that relative image paths resolve against (usually the scene file's dir). */
  baseDir?: string;
  /** Override the document's fps. */
  fps?: number;
  /** If set, image paths must resolve inside this directory (used by the HTTP service). */
  assetRoot?: string;
}

async function readAsset(kind: string, src: string, opts: CompileOptions): Promise<{ abs: string; bytes: Buffer }> {
  const base = opts.assetRoot ?? opts.baseDir ?? process.cwd();
  const abs = path.resolve(base, src);
  if (opts.assetRoot) {
    const rel = path.relative(path.resolve(opts.assetRoot), abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new AssetError(`${kind} "${src}" resolves outside the allowed asset directory`);
    }
  }
  try {
    return { abs, bytes: await readFile(abs) };
  } catch {
    throw new AssetError(`${kind} "${src}" not found (looked in ${abs})`);
  }
}

async function loadImage(
  src: string,
  opts: CompileOptions,
  digest: ReturnType<typeof createHash>,
): Promise<ImageAsset> {
  const { abs, bytes } = await readAsset('image', src, opts);
  let size: { width?: number; height?: number; type?: string };
  try {
    size = imageSize(bytes);
  } catch {
    throw new AssetError(`image "${src}" is not a readable image`);
  }
  if (!size.width || !size.height || (size.type !== 'png' && size.type !== 'jpg')) {
    throw new AssetError(`image "${src}" must be a PNG or JPEG`);
  }
  digest.update(abs).update(bytes);
  return { href: abs, width: size.width, height: size.height };
}

/** Read a validated clip's images and data from disk, then lay it out. */
export async function compileClip(clip: Clip, opts: CompileOptions = {}): Promise<CompiledClip> {
  const digest = createHash('sha256');
  const images = new Map<string, ImageAsset>();
  const data = new Map<string, string>();
  for (const spec of clip.scenes) {
    // Data needs no digest: everything it changes is in the SVG, which is part of the cache key.
    if (spec.type === 'chart' && !data.has(spec.data)) data.set(spec.data, (await readAsset('data file', spec.data, opts)).bytes.toString('utf8'));
    if (spec.type === 'image' && !images.has(spec.src)) images.set(spec.src, await loadImage(spec.src, opts, digest));
  }
  return layoutClip(clip, {
    ...(opts.fps !== undefined && { fps: opts.fps }),
    image: (src) => {
      const image = images.get(src);
      if (!image) throw new AssetError(`image "${src}" was not loaded`);
      return image;
    },
    data: (src) => data.get(src) ?? '',
    assetsDigest: digest.digest('hex').slice(0, 16),
  });
}
