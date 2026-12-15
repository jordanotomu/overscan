/** A weight of Archivo at 75% width: the text face. */
export type FontWeight = 400 | 600 | 700 | 800;

/**
 * The faces drawn into a video. Numbers are weights of the text face;
 * "display" is Archivo at 62% width, 800, and "label" is 88% width, 500.
 */
export type Face = 'display' | 'label' | FontWeight;

export const FONT_FILES: Readonly<Record<Face, string>> = {
  display: 'Archivo62-800.ttf',
  label: 'Archivo88-500.ttf',
  400: 'Archivo75-400.ttf',
  600: 'Archivo75-600.ttf',
  700: 'Archivo75-700.ttf',
  800: 'Archivo75-800.ttf',
};

/** Returns the bytes of a bundled font file. Synchronous, so layout can stay synchronous. */
export type FontSource = (file: string) => ArrayBuffer;

let source: FontSource | undefined;

/**
 * Tell the engine where font bytes come from. Node reads them from disk
 * (src/node/fonts.ts does this on import); a browser fetches them first and
 * then hands over the buffers.
 */
export function setFontSource(next: FontSource): void {
  source = next;
}

export function fontBytes(face: Face): ArrayBuffer {
  if (!source) throw new Error('no font source: call setFontSource() before laying out text');
  return source(FONT_FILES[face]);
}
