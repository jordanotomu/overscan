import { Resvg } from '@resvg/resvg-js';
import type { CompiledClip, ImageAsset } from '../layout.ts';
import { kenBurnsViewport } from '../scenes/image.ts';
import type { Picture } from '../scenes/types.ts';
import { attrs } from '../svg/util.ts';
import type { FrameLayers } from './frame.ts';
import { rasterize } from './rasterize.ts';

/** An image decoded once per render and shared by every worker. */
export interface DecodedImage {
  width: number;
  height: number;
  /** RGBA, opaque. */
  pixels: SharedArrayBuffer;
}

/** Widest any scene draws this image, in px. */
function widestUse(clip: CompiledClip, href: string): number {
  let widest = 0;
  for (const scene of clip.scenes) {
    if (scene.type !== 'image' || scene.layout.image.href !== href) continue;
    const { from, to } = scene.spec.kenBurns;
    const zoom = Math.max(from.scale, to.scale);
    widest = Math.max(widest, kenBurnsViewport(scene.layout.image, scene.layout.window, zoom, 0.5, 0.5).width);
  }
  return widest;
}

/** Average 2x2 blocks. Keeps big photos from shimmering when they are drawn much smaller. */
function halve(src: Uint8Array, width: number, height: number): { pixels: Uint8Array; width: number; height: number } {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0, o = 0; y < h; y++) {
    let a = y * 2 * width * 4;
    let b = a + width * 4;
    for (let x = 0; x < w; x++, a += 8, b += 8) {
      for (let c = 0; c < 4; c++) {
        out[o++] = ((src[a + c] ?? 0) + (src[a + c + 4] ?? 0) + (src[b + c] ?? 0) + (src[b + c + 4] ?? 0) + 2) >> 2;
      }
    }
  }
  return { pixels: out, width: w, height: h };
}

function decode(image: ImageAsset, widest: number): DecodedImage | undefined {
  let { width, height } = image;
  // resvg decodes it, so colors match frames that go through resvg whole.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image${attrs({ href: image.href, width, height })} image-rendering="optimizeSpeed"/></svg>`;
  let pixels: Uint8Array = new Resvg(svg, { font: { loadSystemFonts: false } }).render().pixels;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return undefined;
  while (width >= widest * 2) ({ pixels, width, height } = halve(pixels, width, height));
  const shared = new SharedArrayBuffer(pixels.length);
  new Uint8Array(shared).set(pixels);
  return { width, height, pixels: shared };
}

/**
 * Decode every photo in a clip. Images with transparency are left out;
 * frames that use them are rasterized by resvg from the file.
 */
export function decodeImages(clip: CompiledClip): Map<string, DecodedImage> {
  const out = new Map<string, DecodedImage>();
  const seen = new Set<string>();
  for (const scene of clip.scenes) {
    if (scene.type !== 'image' || seen.has(scene.layout.image.href)) continue;
    const { image } = scene.layout;
    seen.add(image.href);
    const decoded = decode(image, widestUse(clip, image.href));
    if (decoded) out.set(image.href, decoded);
  }
  return out;
}

/** The four source positions and weights that make up each output pixel along one axis. */
interface Axis {
  index: Int32Array;
  weight: Float32Array;
}

/**
 * Mitchell-Netravali (B = C = 1/3), the bicubic filter resvg uses. Same
 * kernel, so a photo doesn't change character when a transition hands the
 * frame over to resvg.
 */
function axis(count: number, start: number, length: number, sourceLength: number): Axis {
  const index = new Int32Array(count * 4);
  const weight = new Float32Array(count * 4);
  const near = (t: number) => 1 / 18 + (9 / 18) * t + (27 / 18) * t * t - (21 / 18) * t * t * t;
  const far = (t: number) => t * t * ((7 / 18) * t - 6 / 18);
  const step = sourceLength / length;
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5 - start) * step - 0.5;
    const base = Math.floor(s);
    const t = s - base;
    const w = [far(1 - t), near(1 - t), near(t), far(t)];
    for (let k = 0; k < 4; k++) {
      index[i * 4 + k] = Math.min(sourceLength - 1, Math.max(0, base - 1 + k));
      weight[i * 4 + k] = w[k] ?? 0;
    }
  }
  return { index, weight };
}

let scratch = new Float32Array(0);

/** Resample a decoded image into `out` (RGBA, `stride` pixels per row) through the picture's window. */
export function drawPicture(out: Uint8ClampedArray, stride: number, { placed, window: w }: Picture, image: DecodedImage): void {
  const src = new Uint8Array(image.pixels);
  const xs = axis(w.width, placed.x - w.x, placed.width, image.width);
  const ys = axis(w.height, placed.y - w.y, placed.height, image.height);
  const firstRow = ys.index[0] ?? 0;
  const rows = (ys.index[ys.index.length - 1] ?? 0) - firstRow + 1;
  const rowLength = w.width * 3;
  if (scratch.length < rows * rowLength) scratch = new Float32Array(rows * rowLength);
  const tmp = scratch;

  // The filter is separable: rows first, then columns, 8 reads per channel instead of 16.
  // Indexes come from axis(), so every read is in range.
  /* eslint-disable @typescript-eslint/no-non-null-assertion */
  const xi = xs.index.map((v) => v * 4);
  const xw = xs.weight;
  for (let r = 0, o = 0; r < rows; r++) {
    const base = (r + firstRow) * image.width * 4;
    for (let k = 0; k < xi.length; k += 4) {
      const a = base + xi[k]!;
      const b = base + xi[k + 1]!;
      const c = base + xi[k + 2]!;
      const d = base + xi[k + 3]!;
      const wa = xw[k]!;
      const wb = xw[k + 1]!;
      const wc = xw[k + 2]!;
      const wd = xw[k + 3]!;
      tmp[o++] = src[a]! * wa + src[b]! * wb + src[c]! * wc + src[d]! * wd;
      tmp[o++] = src[a + 1]! * wa + src[b + 1]! * wb + src[c + 1]! * wc + src[d + 1]! * wd;
      tmp[o++] = src[a + 2]! * wa + src[b + 2]! * wb + src[c + 2]! * wc + src[d + 2]! * wd;
    }
  }
  const yi = ys.index;
  const yw = ys.weight;
  for (let y = 0, k = 0; y < w.height; y++, k += 4) {
    let o = ((w.y + y) * stride + w.x) * 4;
    let a = (yi[k]! - firstRow) * rowLength;
    let b = (yi[k + 1]! - firstRow) * rowLength;
    let c = (yi[k + 2]! - firstRow) * rowLength;
    let d = (yi[k + 3]! - firstRow) * rowLength;
    const wa = yw[k]!;
    const wb = yw[k + 1]!;
    const wc = yw[k + 2]!;
    const wd = yw[k + 3]!;
    for (let x = 0; x < w.width; x++) {
      out[o++] = tmp[a++]! * wa + tmp[b++]! * wb + tmp[c++]! * wc + tmp[d++]! * wd;
      out[o++] = tmp[a++]! * wa + tmp[b++]! * wb + tmp[c++]! * wc + tmp[d++]! * wd;
      out[o++] = tmp[a++]! * wa + tmp[b++]! * wb + tmp[c++]! * wc + tmp[d++]! * wd;
      out[o++] = 255;
    }
  }
  /* eslint-enable @typescript-eslint/no-non-null-assertion */
}

/** Draw premultiplied RGBA, which is what resvg returns, over opaque RGBA. */
export function compositeOver(out: Uint8ClampedArray, top: Uint8Array): void {
  for (let i = 0; i < top.length; i += 4) {
    const alpha = top[i + 3] ?? 0;
    if (alpha === 0) continue;
    const through = 1 - alpha / 255;
    for (let c = i; c < i + 3; c++) out[c] = (top[c] ?? 0) + (out[c] ?? 0) * through;
  }
}

/** Remembers the last SVG it rasterized. Type over a moving photo is usually the same for the whole scene. */
class LastRaster {
  private svg = '';
  private pixels: Uint8Array = new Uint8Array(0);
  get(svg: string): Uint8Array {
    if (svg !== this.svg) {
      this.pixels = rasterize(svg).pixels;
      this.svg = svg;
    }
    return this.pixels;
  }
}

/** Renders photo frames from decoded pixels. Keep one per thread. */
export class PictureCompositor {
  private readonly images: ReadonlyMap<string, DecodedImage>;
  private readonly under = new LastRaster();
  private readonly over = new LastRaster();

  constructor(images: ReadonlyMap<string, DecodedImage>) {
    this.images = images;
  }

  /** RGBA for the frame, or undefined if its image wasn't decoded ahead of time. */
  render(layers: FrameLayers, width: number, height: number): Uint8ClampedArray<ArrayBuffer> | undefined {
    const { picture, under, over } = layers;
    const image = this.images.get(picture.image.href);
    if (!image) return undefined;
    const out = new Uint8ClampedArray(width * height * 4);
    const covers = picture.window.width === width && picture.window.height === height;
    if (!covers) out.set(this.under.get(under));
    drawPicture(out, width, picture, image);
    if (over) compositeOver(out, this.over.get(over));
    return out;
  }
}
