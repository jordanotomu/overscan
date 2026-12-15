import { Resvg, type ResvgRenderOptions } from '@resvg/resvg-js';
import { fontFiles } from '../node/fonts.ts';
import { FONT_FAMILY } from '../text/fonts.ts';

let options: ResvgRenderOptions | undefined;

function resvgOptions(): ResvgRenderOptions {
  options ??= {
    font: {
      fontFiles: fontFiles(),
      // System fonts are deliberately ignored so output is identical on every machine.
      loadSystemFonts: false,
      defaultFontFamily: FONT_FAMILY,
    },
    fitTo: { mode: 'original' },
    imageRendering: 0, // optimizeQuality
    shapeRendering: 2, // geometricPrecision (anti-aliased)
    textRendering: 1, // optimizeLegibility
  };
  return options;
}

export interface RasterFrame {
  width: number;
  height: number;
  /** Straight (non-premultiplied) RGBA, row-major, 4 bytes per pixel. */
  pixels: Buffer;
}

/** Rasterize an SVG document to raw RGBA pixels. */
export function rasterize(svg: string): RasterFrame {
  const img = new Resvg(svg, resvgOptions()).render();
  return { width: img.width, height: img.height, pixels: img.pixels };
}

/** Rasterize an SVG document to a PNG (used for stills and thumbnails). */
export function rasterizePng(svg: string): Buffer {
  return new Resvg(svg, resvgOptions()).render().asPng();
}
