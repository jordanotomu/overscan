import {
  AssetError,
  columnsOf,
  formatTime,
  HOUR,
  parseSeries,
  SceneValidationError,
  layoutClip,
  lintClip,
  TimelineError,
  validateClip,
  type ClipInput,
  type CompiledClip,
  type SceneInput,
  type ValidationIssue,
} from '../../../src/core.ts';
import type { ProjectData, ProjectImage } from '../../../src/studio/api.ts';

export type Path = readonly (string | number)[];

/** A copy of `target` with one value replaced. `undefined` removes the key, so defaults stay out of the file. */
export function setIn<T>(target: T, path: Path, value: unknown): T {
  const [key, ...rest] = path;
  if (key === undefined) return value as T;
  if (Array.isArray(target)) {
    const copy = [...(target as unknown[])];
    copy[key as number] = setIn(copy[key as number], rest, value);
    return copy as T;
  }
  const { [key]: old, ...others } = target as Record<string, unknown>;
  const next = setIn(old, rest, value);
  if (next === undefined) return others as T;
  // Spread the original so an existing key keeps its place in the file.
  return { ...target, [key]: next };
}

export interface Evaluation {
  /** The laid-out clip, unless something is wrong. */
  clip?: CompiledClip;
  /** Problems that stop the clip from rendering. */
  issues: ValidationIssue[];
  /** Things worth a look that don't stop anything. */
  warnings: ValidationIssue[];
}

export const mediaUrl = (image: ProjectImage): string =>
  `/media/${image.src.split('/').map(encodeURIComponent).join('/')}?v=${image.version}`;

/** Run the engine's own validation and layout over a document, as `overscan validate` would. */
export function evaluate(doc: ClipInput, images: readonly ProjectImage[], data: readonly ProjectData[] = []): Evaluation {
  const result = validateClip(doc);
  if (!result.ok) return { issues: result.issues, warnings: [] };
  const bySrc = new Map(images.map((image) => [image.src, image]));
  const find = (src: string) => bySrc.get(src.replace(/^\.\//, ''));
  const findData = (src: string) => data.find((file) => file.src === src.replace(/^\.\//, ''));
  const missing = result.clip.scenes.flatMap((scene, i) => {
    if (scene.type === 'image' && !find(scene.src)) return [{ path: `scenes[${i}].src`, message: `no PNG or JPEG called "${scene.src}" in this folder` }];
    if (scene.type === 'chart' && !findData(scene.data)) return [{ path: `scenes[${i}].data`, message: `no CSV or JSON called "${scene.data}" in this folder` }];
    return [];
  });
  if (missing.length > 0) return { issues: missing, warnings: [] };
  try {
    const clip = layoutClip(result.clip, {
      image: (src) => {
        const image = find(src);
        if (!image) throw new AssetError(`image "${src}" not found`);
        return { href: mediaUrl(image), width: image.width, height: image.height };
      },
      data: (src) => findData(src)?.text ?? '',
    });
    return { clip, issues: [], warnings: lintClip(clip) };
  } catch (err) {
    if (err instanceof SceneValidationError) return { issues: err.issues, warnings: [] };
    if (err instanceof TimelineError && err.scene !== undefined) {
      return { issues: [{ path: `scenes[${err.scene}].transition.duration`, message: 'longer than one of the scenes it joins' }], warnings: [] };
    }
    return { issues: [{ path: '', message: err instanceof Error ? err.message : String(err) }], warnings: [] };
  }
}

const firstLine = (text: string) => text.replace(/\s*\n\s*/g, ' ');

/** What to call a scene in the list and on the timeline: its own words. */
export function sceneName(scene: SceneInput): string {
  switch (scene.type) {
    case 'title':
    case 'caption':
      return firstLine(scene.text) || 'Empty title';
    case 'image':
      return scene.caption?.text ? firstLine(scene.caption.text) : (scene.src.split('/').pop() ?? scene.src);
    case 'chat': {
      const names = new Set(scene.messages.flatMap((m) => ('from' in m ? [m.name ?? (m.from === 'me' ? (scene.me ?? 'Me') : scene.contact.name)] : [])));
      return [...names].join(', ') || scene.contact.name;
    }
    case 'chart':
      return scene.title ?? (scene.data.split('/').pop() ?? scene.data);
    case 'list':
      return scene.title ? firstLine(scene.title) : `${scene.rows.length} rows`;
  }
}

export const KIND_NAMES: Record<SceneInput['type'], string> = {
  chart: 'Chart',
  title: 'Title',
  image: 'Picture',
  chat: 'Chat',
  list: 'List',
  caption: 'Caption card',
};

/** Seconds as stored in the file. Layout snaps to frames, so three decimals are exact enough at any rate. */
export const toSeconds = (frames: number, fps: number): number => Math.round((frames / fps) * 1000) / 1000;

export type SceneKind = Exclude<SceneInput['type'], 'caption'>;

/** A chart that already moves: follow the line through most of the data, then pull back to all of it. */
function newChart(file: ProjectData | undefined): Extract<SceneInput, { type: 'chart' }> {
  const at = (t: number) => formatTime(t, 'UTC');
  let [first, last] = [0, HOUR];
  try {
    const { t } = parseSeries(file?.text ?? '', { zone: 'UTC' });
    [first, last] = [t[0] ?? first, t[t.length - 1] ?? last];
  } catch {
    // The problem shows on the new scene's fields.
  }
  const length = last - first;
  const hours = (ms: number) => Math.max(0.1, Math.round((ms / HOUR) * 10) / 10);
  // Whole minutes inside the data, whatever its first and last seconds are.
  const point = (share: number) => at(Math.floor((first + length * share) / 60_000) * 60_000);
  return {
    type: 'chart',
    duration: 10,
    data: file?.src ?? '',
    title: columnsOf(file?.text ?? '')[1] ?? 'Value',
    camera: [
      { at: 0, time: point(0.3), span: hours(length * 0.35) },
      { at: 6, time: point(0.9), span: hours(length * 0.35) },
      { at: 7.5, time: at(last), span: hours(length), head: 1 },
    ],
  };
}

/** A new scene that already looks like something, in the colors of the one before it. */
export function newScene(kind: SceneKind, after: SceneInput | undefined, images: readonly ProjectImage[], data: readonly ProjectData[]): SceneInput {
  const palette = after && 'palette' in after && after.palette ? { palette: after.palette } : {};
  switch (kind) {
    case 'chart':
      return { ...newChart(data[0]), ...palette };
    case 'title':
      return { type: 'title', duration: 2, text: 'New title', ...palette };
    case 'image':
      return { type: 'image', duration: 2.5, src: images[0]?.src ?? '', ...palette };
    case 'chat':
      return {
        type: 'chat',
        contact: { name: 'Friend' },
        me: 'You',
        startDelay: 0.1,
        messages: [
          { from: 'them', text: 'Their message' },
          { from: 'me', text: 'Your reply' },
        ],
        ...palette,
      };
    case 'list':
      return {
        type: 'list',
        duration: 3,
        title: 'New list',
        rows: [
          { label: 'First row', value: '1' },
          { label: 'Second row', value: '2' },
        ],
        ...palette,
      };
  }
}
