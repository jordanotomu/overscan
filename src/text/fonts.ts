/** Font weights shipped in assets/fonts. */
export type FontWeight = 400 | 600 | 700 | 800;
export const FONT_WEIGHTS: readonly FontWeight[] = [400, 600, 700, 800];
export const FONT_FAMILY = 'Inter';

/** Returns the bytes of a bundled font. Synchronous, so layout can stay synchronous. */
export type FontSource = (weight: FontWeight) => ArrayBuffer;

let source: FontSource | undefined;

/**
 * Tell the engine where font bytes come from. Node reads them from disk
 * (src/node/fonts.ts does this on import); a browser fetches them first and
 * then hands over the buffers.
 */
export function setFontSource(next: FontSource): void {
  source = next;
}

export function fontBytes(weight: FontWeight): ArrayBuffer {
  if (!source) throw new Error('no font source: call setFontSource() before laying out text');
  return source(weight);
}
