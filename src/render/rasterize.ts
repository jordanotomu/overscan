import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';

/** Text arrives as outlines, so resvg never needs a font. */
const OPTIONS: ResvgRenderOptions = {
  font: { loadSystemFonts: false },
  fitTo: { mode: 'original' },
  imageRendering: 0, // optimizeQuality
  shapeRendering: 2, // geometricPrecision (anti-aliased)
};

export interface RasterFrame {
  width: number;
  height: number;
  /** Premultiplied RGBA, row-major, 4 bytes per pixel. */
  pixels: Buffer;
}

/** Rasterize an SVG document to raw RGBA pixels. */
export function rasterize(svg: string): RasterFrame {
  const img = new Resvg(svg, OPTIONS).render();
  return { width: img.width, height: img.height, pixels: img.pixels };
}

/** Rasterize an SVG document to a PNG (used for stills and thumbnails). */
export function rasterizePng(svg: string): Buffer {
  return new Resvg(svg, OPTIONS).render().asPng();
}
