import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FONT_WEIGHTS, setFontSource, type FontWeight } from '../text/fonts.ts';

const FONT_DIR = new URL('../../assets/fonts/', import.meta.url);

const FILES: Record<FontWeight, string> = {
  400: 'Inter_400Regular.ttf',
  600: 'Inter_600SemiBold.ttf',
  700: 'Inter_700Bold.ttf',
  800: 'Inter_800ExtraBold.ttf',
};

export function fontPath(weight: FontWeight): string {
  return fileURLToPath(new URL(FILES[weight], FONT_DIR));
}

/** Absolute paths of every bundled font file (handed to resvg). */
export function fontFiles(): string[] {
  return FONT_WEIGHTS.map(fontPath);
}

let digest: string | undefined;
/** Hash of the bundled font bytes; part of every frame cache key. */
export function fontDigest(): string {
  if (digest) return digest;
  const h = createHash('sha256');
  for (const file of fontFiles()) h.update(readFileSync(file));
  digest = h.digest('hex').slice(0, 16);
  return digest;
}

setFontSource((weight) => {
  const buf = readFileSync(fontPath(weight));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});
