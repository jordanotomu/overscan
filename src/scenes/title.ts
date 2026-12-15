import { frameGrid, typeStyle, type FrameGrid } from '../design/frame.ts';
import { resolvePairing } from '../design/palette.ts';
import type { TitleSceneSpec } from '../scene/schema.ts';
import { typePaths } from '../svg/type.ts';
import { setType, type TypeBlock } from '../text/type.ts';
import { esc } from '../svg/util.ts';
import { arrival } from './enter.ts';
import type { SceneRenderer } from './types.ts';

export interface TitleLayout {
  grid: FrameGrid;
  main: TypeBlock;
  mainY: number;
  note?: TypeBlock;
  noteY: number;
}

export function layoutTitle(spec: TitleSceneSpec, width: number, height: number): TitleLayout {
  const grid = frameGrid(width, height);
  const { scale, measure, top, bottom } = grid;
  const note = spec.note
    ? setType(spec.note, typeStyle('text', scale), { maxWidth: measure, maxHeight: (bottom - top) * 0.3, balance: true })
    : undefined;
  const room = bottom - top - (note ? note.height + typeStyle('display', scale).size * 0.4 : 0);
  const main = setType(spec.text, typeStyle('display', scale, spec.size), { maxWidth: measure, maxHeight: room, balance: true });
  const atTop = spec.anchor === 'top';
  return {
    grid,
    main,
    mainY: atTop ? top : bottom - main.height,
    ...(note && { note }),
    noteY: atTop ? bottom - (note?.height ?? 0) : top,
  };
}

/** A flat field with the type pinned to one margin. */
export const renderTitle: SceneRenderer<TitleSceneSpec, TitleLayout> = (ctx) => {
  const { spec, layout, width, height } = ctx;
  const { field, color } = resolvePairing(spec);
  const { grid, main, note } = layout;
  const { mask } = arrival(ctx, spec.enter, 0);
  return {
    under: `<rect width="${width}" height="${height}" fill="${esc(field)}"/>`,
    over:
      typePaths(main, grid.left, layout.mainY, color, mask) + (note ? typePaths(note, grid.left, layout.noteY, color) : ''),
  };
};
