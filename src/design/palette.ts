import tokens from './tokens.json' with { type: 'json' };

/** Two colors that work together: one for the field, one for everything printed on it. */
export interface Pairing {
  field: string;
  color: string;
}

export const COLORS: Readonly<Record<string, string>> = tokens.colors;

/** Every tested pairing, in both orders, keyed "field-type" (e.g. "green-pink"). */
export const PAIRINGS: Readonly<Record<string, Pairing>> = Object.fromEntries(
  tokens.pairings.flatMap(([a = '', b = '']) => [
    [`${a}-${b}`, { field: COLORS[a] ?? '', color: COLORS[b] ?? '' }],
    [`${b}-${a}`, { field: COLORS[b] ?? '', color: COLORS[a] ?? '' }],
  ]),
);

export const PAIRING_NAMES = Object.keys(PAIRINGS);
export const DEFAULT_PAIRING = 'green-pink';
export const INK = tokens.colors.ink;
export const WHITE = tokens.colors.white;

const DEFAULT: Pairing = { field: tokens.colors.green, color: tokens.colors.pink };

/** Resolve a scene's two colors: explicit values win over the named pairing. */
export function resolvePairing(spec: { palette: string; field?: string | undefined; color?: string | undefined }): Pairing {
  const named = PAIRINGS[spec.palette] ?? DEFAULT;
  return { field: spec.field ?? named.field, color: spec.color ?? named.color };
}

/** Parse an opaque hex color to 0..255 channels; undefined for anything else. */
export function parseHex(color: string): [number, number, number] | undefined {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return undefined;
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(rgb: readonly number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, or undefined if either color isn't an opaque hex value. */
export function contrast(a: string, b: string): number | undefined {
  const [x, y] = [parseHex(a), parseHex(b)];
  if (!x || !y) return undefined;
  const [lo = 0, hi = 0] = [luminance(x), luminance(y)].sort((p, q) => p - q);
  return (hi + 0.05) / (lo + 0.05);
}

/** Ink or white, whichever reads better on `field`. */
export function readableOn(field: string): string {
  return (contrast(field, INK) ?? 0) >= (contrast(field, WHITE) ?? 1) ? INK : WHITE;
}
