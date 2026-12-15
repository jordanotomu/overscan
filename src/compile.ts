import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSize } from 'image-size';
import type { Clip, SceneSpec } from './scene/schema.ts';
import { layoutCaption, type CaptionLayout } from './scenes/caption.ts';
import { chatDuration, layoutChat, type ChatLayout } from './scenes/chat/layout.ts';
import { layoutImageCaption } from './scenes/image.ts';
import type { TextBlock } from './text/block.ts';
import { buildTimeline, totalFrames, type Timeline } from './timeline/timeline.ts';

export interface ImageAsset {
  path: string;
  width: number;
  height: number;
}

export interface CompiledScene {
  spec: SceneSpec;
  duration: number;
  chat?: ChatLayout;
  caption?: CaptionLayout;
  image?: ImageAsset;
  imageCaption?: TextBlock;
}

/**
 * Everything a worker needs to render any frame, with all I/O and layout done
 * up front. Plain data, so it can be structured-cloned to worker threads.
 */
export interface CompiledClip {
  width: number;
  height: number;
  fps: number;
  background: string;
  scenes: CompiledScene[];
  timeline: Timeline;
  totalFrames: number;
  /** Hash of every external asset's bytes; part of the frame cache key. */
  assetsDigest: string;
}

export interface CompileOptions {
  /** Directory that relative image paths resolve against (usually the scene file's dir). */
  baseDir?: string;
  /** Override the document's fps. */
  fps?: number;
  /** If set, image paths must resolve inside this directory (used by the HTTP service). */
  assetRoot?: string;
}

export class AssetError extends Error {
  override name = 'AssetError';
}

async function loadImage(
  src: string,
  opts: CompileOptions,
  digest: ReturnType<typeof createHash>,
): Promise<ImageAsset> {
  const base = opts.assetRoot ?? opts.baseDir ?? process.cwd();
  const abs = path.resolve(base, src);
  if (opts.assetRoot) {
    const rel = path.relative(path.resolve(opts.assetRoot), abs);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new AssetError(`image "${src}" resolves outside the allowed asset directory`);
    }
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(abs);
  } catch {
    throw new AssetError(`image "${src}" not found (looked in ${abs})`);
  }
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
  return { path: abs, width: size.width, height: size.height };
}

/** Resolve assets, lay out chats, and build the timeline for a validated clip. */
export async function compileClip(clip: Clip, opts: CompileOptions = {}): Promise<CompiledClip> {
  const fps = opts.fps ?? clip.fps;
  const digest = createHash('sha256');
  const scenes: CompiledScene[] = [];

  for (const spec of clip.scenes) {
    switch (spec.type) {
      case 'chat': {
        const chat = layoutChat(spec, clip.width, clip.height);
        scenes.push({ spec, duration: chatDuration(spec, chat), chat });
        break;
      }
      case 'image': {
        const image = await loadImage(spec.src, opts, digest);
        const imageCaption = layoutImageCaption(spec, clip.width);
        scenes.push({ spec, duration: spec.duration, image, ...(imageCaption && { imageCaption }) });
        break;
      }
      case 'caption':
        scenes.push({ spec, duration: spec.duration, caption: layoutCaption(spec, clip.width, clip.height) });
        break;
    }
  }

  const timeline = buildTimeline(scenes.map((s) => ({ duration: s.duration, transition: s.spec.transition })));
  return {
    width: clip.width,
    height: clip.height,
    fps,
    background: clip.background,
    scenes,
    timeline,
    totalFrames: totalFrames(timeline, fps),
    assetsDigest: digest.digest('hex').slice(0, 16),
  };
}
