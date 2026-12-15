/**
 * Generates the abstract JPEG backdrops used by examples/. They are drawn with
 * the same SVG + resvg stack as the engine, so the repo ships no third-party
 * imagery. Run: node scripts/make-example-assets.ts
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rasterizePng } from '../src/render/rasterize.ts';

const outDir = fileURLToPath(new URL('../examples/assets/', import.meta.url));
mkdirSync(outDir, { recursive: true });

/** Small deterministic PRNG (mulberry32) so assets are reproducible. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function art(seed: number, palette: string[], w = 1600, h = 2400): string {
  const r = rng(seed);
  const pick = () => palette[Math.floor(r() * palette.length)] ?? '#000';
  let defs = '';
  let shapes = '';
  for (let i = 0; i < 14; i++) {
    const id = `g${i}`;
    defs += `<radialGradient id="${id}"><stop offset="0" stop-color="${pick()}" stop-opacity="0.95"/><stop offset="1" stop-color="${pick()}" stop-opacity="0"/></radialGradient>`;
    const cx = r() * w;
    const cy = r() * h;
    const rad = 300 + r() * 700;
    shapes += `<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${rad.toFixed(0)}" fill="url(#${id})"/>`;
  }
  // A few crisp rings give the Ken Burns motion something to track.
  for (let i = 0; i < 6; i++) {
    shapes += `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h).toFixed(0)}" r="${(60 + r() * 240).toFixed(0)}" fill="none" stroke="#ffffff" stroke-opacity="${(0.15 + r() * 0.3).toFixed(2)}" stroke-width="${(4 + r() * 10).toFixed(0)}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs>${defs}</defs><rect width="${w}" height="${h}" fill="${palette[0] ?? '#000'}"/>${shapes}</svg>`;
}

const assets: Record<string, string> = {
  dusk: art(7, ['#0f172a', '#7c3aed', '#db2777', '#f59e0b', '#1d4ed8']),
  lagoon: art(42, ['#042f2e', '#14b8a6', '#0ea5e9', '#a3e635', '#164e63']),
  ember: art(1337, ['#1c1917', '#ea580c', '#facc15', '#be123c', '#44403c']),
};

// resvg emits PNG; re-encode as JPEG with ffmpeg to keep the repo small.
for (const [name, svg] of Object.entries(assets)) {
  const png = `${outDir}${name}.png`;
  writeFileSync(png, rasterizePng(svg));
  const res = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '3', `${outDir}${name}.jpg`]);
  if (res.status !== 0) throw new Error(`ffmpeg failed: ${res.stderr.toString()}`);
  rmSync(png);
  console.log(`wrote examples/assets/${name}.jpg`);
}
