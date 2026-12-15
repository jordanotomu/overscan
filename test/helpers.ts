import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compileClip, type CompiledClip } from '../src/compile.ts';
import type { FrameSink } from '../src/render/encoder.ts';
import { parseClip } from '../src/scene/validate.ts';

export const tmp = (prefix = 'overscan-test-') => mkdtempSync(path.join(tmpdir(), prefix));

/** Compile a scene document (defaults applied) relative to test/fixtures/. */
export function compile(doc: unknown, fps?: number): Promise<CompiledClip> {
  const baseDir = new URL('./fixtures/', import.meta.url).pathname;
  return compileClip(parseClip(doc), { baseDir, ...(fps && { fps }) });
}

/** Sink that hashes every frame, so two renders can be compared pixel-for-pixel. */
export class HashSink implements FrameSink {
  readonly frames: string[] = [];
  write(rgba: Uint8Array): Promise<void> {
    this.frames.push(createHash('sha1').update(rgba).digest('hex'));
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
  abort(): Promise<void> {
    return Promise.resolve();
  }
}

/** A small, fast clip: chat + caption with a transition, at 1/5 resolution. */
export const smallDoc = (text = 'Rendered in parallel') => ({
  width: 216,
  height: 384,
  fps: 15,
  scenes: [
    { type: 'caption', duration: 1, text, animation: 'pop' },
    {
      type: 'chat',
      transition: { type: 'fade', duration: 0.4 },
      contact: { name: 'Robin' },
      messages: [
        { from: 'them', text: 'did it work?', typing: 0.4 },
        { from: 'me', text: 'first try', typing: 0.3 },
      ],
      hold: 0.3,
    },
  ],
});
