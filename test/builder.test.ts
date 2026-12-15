import { describe, expect, it } from 'vitest';
import { clip } from '../src/scene/builder.ts';
import { SceneValidationError } from '../src/scene/validate.ts';

describe('ClipBuilder', () => {
  it('builds the same document a JSON file would describe', () => {
    const doc = clip({ fps: 24 })
      .caption('Hello', { duration: 2, highlight: ['hello'] })
      .chat(
        { name: 'Maya' },
        (c) => c.timestamp('Today 8:00 PM').them('you up?', { typing: 1 }).me('always', { receipt: 'Read' }),
        { transition: 'slide-left', theme: 'dark' },
      )
      .image('assets/dusk.jpg', { duration: 3, transition: { type: 'fade', duration: 0.6 } })
      .toJSON();

    expect(doc).toEqual({
      version: 1,
      fps: 24,
      scenes: [
        { type: 'caption', text: 'Hello', duration: 2, highlight: ['hello'] },
        {
          type: 'chat',
          contact: { name: 'Maya' },
          theme: 'dark',
          transition: { type: 'slide-left' },
          messages: [
            { timestamp: 'Today 8:00 PM' },
            { from: 'them', text: 'you up?', typing: 1 },
            { from: 'me', text: 'always', receipt: 'Read' },
          ],
        },
        { type: 'image', src: 'assets/dusk.jpg', duration: 3, transition: { type: 'fade', duration: 0.6 } },
      ],
    });
  });

  it('adds a chart', () => {
    const camera = [{ at: 0, time: '2021', span: 24 }];
    expect(clip().chart('a.csv', { duration: 2, camera }).toJSON().scenes).toEqual([{ type: 'chart', data: 'a.csv', duration: 2, camera }]);
  });

  it('build() validates and fills defaults', () => {
    const built = clip().caption('x', { duration: 1 }).build();
    expect(built).toMatchObject({ width: 1080, height: 1920, fps: 30 });
    expect(built.scenes[0]).toMatchObject({ animation: 'rise', easing: 'easeOutCubic' });
    const two = clip().caption('a', { duration: 1 }).caption('b', { duration: 1, transition: 'zoom' }).build();
    expect(two.scenes[1]?.transition).toEqual({ type: 'zoom', duration: 0.4, easing: 'easeInOutCubic' });
  });

  it('build() throws on invalid input', () => {
    expect(() => clip().caption('x', { duration: -1 }).build()).toThrow(SceneValidationError);
    expect(() => clip().build()).toThrow(/scenes/);
  });
});
