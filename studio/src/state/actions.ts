import { arrivalAt, FONT_FILES, formatTime, setFontSource, stateAt, viewAt, type ClipInput, type CompiledClip, type SceneInput } from '../../../src/core.ts';
import type { RenderJob } from '../../../src/studio/api.ts';
import { api, RequestError } from './api.ts';
import { clock } from './clock.ts';
import { evaluate, newScene, setIn, toSeconds, type Path } from './document.ts';
import { getState, setState, type ChartPart, type Snapshot, type StudioState } from './store.ts';

const HISTORY = 200;
/** Edits with the same key this close together undo as one. */
const COALESCE_MS = 1200;

let lastEdit = { key: '', time: 0 };

/** Adopt a document: validate it, lay it out, and keep the old preview if that fails. */
function withDoc(doc: ClipInput, patch: Partial<StudioState> = {}): void {
  const { images, data } = { ...getState(), ...patch };
  const { clip, issues, warnings } = evaluate(doc, images, data);
  const selected = Math.min(patch.selected ?? getState().selected, doc.scenes.length - 1);
  setState({ ...patch, doc, issues, warnings, selected, ...(clip && { clip }) });
  if (clip) clock.configure({ total: clip.totalFrames, fps: clip.fps });
}

export interface EditOptions {
  /** Consecutive edits with one key become a single undo step. */
  key?: string;
  selected?: number;
  item?: number | null;
}

export function edit(change: (doc: ClipInput) => ClipInput, { key = '', selected, item }: EditOptions = {}): void {
  const { doc, selected: was, past } = getState();
  const next = change(doc);
  if (next === doc) return;
  const now = performance.now();
  const joined = key !== '' && key === lastEdit.key && now - lastEdit.time < COALESCE_MS;
  lastEdit = { key, time: now };
  withDoc(next, {
    ...(!joined && { past: [...past, { doc, selected: was }].slice(-HISTORY) }),
    future: [],
    ...(selected !== undefined && { selected }),
    ...(item !== undefined && { item }),
  });
}

function travel(from: 'past' | 'future', to: 'past' | 'future'): void {
  const state = getState();
  const entry = state[from][state[from].length - 1];
  if (!entry) return;
  const here: Snapshot = { doc: state.doc, selected: state.selected };
  lastEdit = { key: '', time: 0 };
  withDoc(entry.doc, { [from]: state[from].slice(0, -1), [to]: [...state[to], here], selected: entry.selected, item: null });
}

export const undo = (): void => travel('past', 'future');
export const redo = (): void => travel('future', 'past');

// ---------------------------------------------------------------- selection

export const sceneFrames = (clip: CompiledClip, index: number): { start: number; end: number } => {
  const entry = clip.timeline.entries[index];
  return { start: Math.round((entry?.start ?? 0) * clip.fps), end: Math.round((entry?.end ?? 0) * clip.fps) };
};

/** A frame that shows everything in a scene: its last one before the next scene starts to come in. */
export function posterFrame(clip: CompiledClip, index: number): number {
  const { start, end } = sceneFrames(clip, index);
  const next = clip.timeline.entries[index + 1]?.transition?.duration ?? 0;
  return Math.max(start, end - 1 - Math.round(next * clip.fps));
}

export const sceneAt = (clip: CompiledClip, frame: number): number => stateAt(clip.timeline, frame / clip.fps).incoming.entry.index;

/** Select a scene, and show it if the playhead is somewhere else. */
export function select(index: number, item: number | null = null): void {
  const { clip } = getState();
  setState({ selected: index, item });
  if (!clip || index < 0 || index >= clip.scenes.length || sceneAt(clip, clock.get().frame) === index) return;
  clock.stop();
  clock.seek(posterFrame(clip, index));
}

/** Move the playhead by hand. The selection follows, so the inspector matches what is on screen. */
export function scrub(frame: number): void {
  clock.seek(frame);
  const { clip, selected } = getState();
  if (!clip) return;
  const index = sceneAt(clip, clock.get().frame);
  if (index !== selected) setState({ selected: index, item: null });
}

export const step = (frames: number): void => {
  clock.stop();
  scrub(clock.get().frame + frames);
};

export function togglePlay(): void {
  clock.toggle();
  if (clock.get().rate === 0) scrub(clock.get().frame);
}

export function selectMessage(scene: number, index: number): void {
  const { clip } = getState();
  setState({ selected: scene, item: index });
  const compiled = clip?.scenes[scene];
  const at = compiled?.type === 'chat' ? compiled.layout.items[index]?.appearAt : undefined;
  if (!clip || at === undefined) return;
  clock.stop();
  clock.seek(sceneFrames(clip, scene).start + Math.round(at * clip.fps));
}

// ---------------------------------------------------------------- charts

type Chart = Extract<SceneInput, { type: 'chart' }>;
type ChartItem = Chart['camera'][number] | NonNullable<Chart['captions']>[number];

const chartAt = (index: number) => {
  const { clip, doc } = getState();
  const compiled = clip?.scenes[index];
  const scene = doc.scenes[index];
  return clip && compiled?.type === 'chart' && scene?.type === 'chart' ? { clip, scene, layout: compiled.layout, spec: compiled.spec } : undefined;
};

/** Select a camera move or a caption, and go to the frame it happens on. */
export function selectPart(scene: number, part: ChartPart, item: number): void {
  setState({ selected: scene, part, item });
  const chart = chartAt(scene);
  const at = part === 'camera' ? chart?.scene.camera[item]?.at : chart?.layout.captions.find((c) => c.index === item)?.start;
  if (!chart || at === undefined) return;
  clock.stop();
  clock.seek(sceneFrames(chart.clip, scene).start + Math.round(at * chart.clip.fps));
}

export function editPart(scene: number, part: ChartPart, change: (items: ChartItem[]) => ChartItem[], item: number | null, key = ''): void {
  edit((doc) => setIn(doc, ['scenes', scene, part], change(((doc.scenes[scene] as Chart)[part] ?? []))), { item, key });
  setState({ part });
}

/** Have a camera move finish at another moment, between its neighbors. */
export function moveCameraKey(scene: number, i: number, frame: number, key: string): void {
  const chart = chartAt(scene);
  if (!chart) return;
  const { fps } = chart.clip;
  const at = (k: number) => chart.scene.camera[k]?.at;
  const low = i === 0 ? 0 : Math.round((at(i - 1) ?? 0) * fps) + 1;
  const high = Math.round((at(i + 1) ?? chart.spec.duration + 1 / fps) * fps) - 1;
  editPart(scene, 'camera', (keys) => setIn(keys, [i, 'at'], toSeconds(Math.max(low, Math.min(high, Math.round(frame))), fps)), i, key);
}

/**
 * Have a caption appear at another frame. It stays pinned to the data, so this
 * changes its time to wherever the line is by then. Where the line stands
 * still, the rest becomes a delay.
 */
export function moveCaption(scene: number, i: number, frame: number, key: string): void {
  const chart = chartAt(scene);
  if (!chart) return;
  const { layout, spec, clip } = chart;
  const s = Math.max(0, Math.min(Math.round(spec.duration * clip.fps) - 1, Math.round(frame))) / clip.fps;
  const time = viewAt(layout.camera, s).time;
  const arrival = arrivalAt(layout.camera, time) ?? s;
  const delay = s - arrival > 1.5 / clip.fps ? Math.round((s - arrival) * 1000) / 1000 : undefined;
  // Back to a round number of seconds in the data; the camera covers far more than that in a frame.
  const { time: first } = viewAt(layout.camera, 0);
  const round = Math.max(first, Math.round(time / 1000) * 1000);
  const pinned = arrivalAt(layout.camera, round) === undefined ? time : round;
  editPart(scene, 'captions', (captions) => setIn(setIn(captions, [i, 'time'], formatTime(pinned, spec.timeZone)), [i, 'delay'], delay), i, key);
}

/** Add a camera move or a caption where the playhead is. */
export function addPart(scene: number, part: ChartPart): void {
  const chart = chartAt(scene);
  if (!chart) return;
  const { clip, spec, layout } = chart;
  const from = sceneFrames(clip, scene);
  const frame = Math.max(0, Math.min(from.end - from.start - 1, clock.get().frame - from.start));
  const at = toSeconds(frame, clip.fps);
  if (part === 'captions') {
    const count = chart.scene.captions?.length ?? 0;
    editPart(scene, part, (items) => [...items, { time: spec.camera[0]?.time ?? '', text: 'New caption', hold: 2.5 }], count);
    moveCaption(scene, count, frame, '');
    return;
  }
  const view = viewAt(layout.camera, frame / clip.fps);
  const index = spec.camera.filter((k) => k.at < at).length;
  if (spec.camera[index]?.at === at) {
    selectPart(scene, part, index);
    return;
  }
  const round = (v: number, by: number) => Math.round(v * by) / by;
  const key = { at, time: formatTime(Math.floor(view.time / 1000) * 1000, spec.timeZone), span: round(view.span / 3_600_000, 10), head: round(view.head, 100) };
  editPart(scene, part, (items) => items.toSpliced(index, 0, key), index);
}

export function removePart(): void {
  const { selected, part, item } = getState();
  const chart = chartAt(selected);
  if (!chart || !part || item === null || (part === 'camera' && chart.scene.camera.length < 2)) return;
  editPart(selected, part, (items) => items.toSpliced(item, 1), null);
}

// ---------------------------------------------------------------- scenes

export function setField(scene: number, path: Path, value: unknown): void {
  edit((doc) => setIn(doc, ['scenes', scene, ...path], value), { key: `set:${scene}:${path.join('.')}` });
}

export const setClipField = (path: Path, value: unknown): void => edit((doc) => setIn(doc, path, value), { key: `clip:${path.join('.')}` });

export function replaceScene(index: number, scene: SceneInput, key?: string): void {
  edit((doc) => setIn(doc, ['scenes', index], scene), key === undefined ? {} : { key });
}

const insertAt = (doc: ClipInput, index: number, scene: SceneInput): ClipInput => ({ ...doc, scenes: doc.scenes.toSpliced(index, 0, scene) });

function reveal(index: number): void {
  const { clip } = getState();
  if (!clip || index >= clip.scenes.length) return;
  clock.stop();
  clock.seek(posterFrame(clip, index));
}

export function addScene(kind: Parameters<typeof newScene>[0]): void {
  const { doc, selected, images, data } = getState();
  const index = Math.max(0, selected) + (doc.scenes.length > 0 ? 1 : 0);
  edit((d) => insertAt(d, index, newScene(kind, d.scenes[index - 1], images, data)), { selected: index, item: null });
  reveal(index);
}

export function duplicateScene(index = getState().selected): void {
  const scene = getState().doc.scenes[index];
  if (!scene) return;
  const copy = structuredClone(scene);
  delete copy.id;
  edit((doc) => insertAt(doc, index + 1, copy), { selected: index + 1, item: null });
  reveal(index + 1);
}

export function removeScene(index = getState().selected): void {
  if (!getState().doc.scenes[index]) return;
  edit((doc) => ({ ...doc, scenes: doc.scenes.toSpliced(index, 1) }), { selected: Math.max(0, index - 1), item: null });
  const { selected } = getState();
  if (selected >= 0) reveal(selected);
}

/** Move a scene so that it ends up at position `to`. */
export function moveScene(from: number, to: number): void {
  const { doc } = getState();
  const scene = doc.scenes[from];
  if (!scene || to < 0 || to >= doc.scenes.length || from === to) return;
  edit((d) => ({ ...d, scenes: d.scenes.toSpliced(from, 1).toSpliced(to, 0, scene) }), { selected: to, item: null });
  reveal(to);
}

export function trimScene(index: number, frames: number, key = `trim:${index}`): void {
  const fps = getState().clip?.fps ?? 30;
  edit((doc) => setIn(doc, ['scenes', index, 'duration'], toSeconds(Math.max(1, Math.round(frames)), fps)), { key });
}

/** Make the selected scene longer or shorter by some frames. */
export function nudgeLength(frames: number): void {
  const { clip, selected } = getState();
  if (!clip?.scenes[selected]) return;
  const { start, end } = sceneFrames(clip, selected);
  trimScene(selected, end - start + frames);
}

// ---------------------------------------------------------------- disk

const asMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function loadFonts(): Promise<void> {
  const files = await Promise.all(
    Object.values(FONT_FILES).map(async (file) => {
      const res = await fetch(`/fonts/${file}`);
      if (!res.ok) throw new Error(`Could not load the font ${file}.`);
      return [file, await res.arrayBuffer()] as const;
    }),
  );
  const bytes = new Map(files);
  setFontSource((file) => {
    const font = bytes.get(file);
    if (!font) throw new Error(`font ${file} was not loaded`);
    return font;
  });
}

export async function load(): Promise<void> {
  setState({ status: 'loading', failure: undefined });
  try {
    const [project] = await Promise.all([api.project(), loadFonts()]);
    const { name, folder, images, data, doc, revision } = project;
    withDoc(doc, { status: 'ready', name, folder, images, data, revision, savedDoc: revision ? doc : null, past: [], future: [], selected: 0, item: null, notice: null });
    document.title = name;
    const { clip } = getState();
    if (clip) clock.seek(posterFrame(clip, 0));
  } catch (err) {
    setState({ status: 'failed', failure: asMessage(err) });
  }
}

/** Throw away local edits and read the file again. Keeps the selection. */
export async function reloadFromDisk(): Promise<void> {
  try {
    const { doc, revision, images, data } = await api.project();
    withDoc(doc, { revision, images, data, savedDoc: revision ? doc : null, past: [], future: [], item: null, notice: null });
  } catch (err) {
    const issue = err instanceof RequestError ? err.issues[0] : undefined;
    setState({ notice: { text: asMessage(err) + (issue ? `: ${issue.path} ${issue.message}` : '') } });
  }
}

export const isDirty = (s: StudioState): boolean => s.doc !== s.savedDoc;

export async function save(force = false): Promise<boolean> {
  const { doc, revision, issues, saving } = getState();
  if (saving || issues.length > 0) return false;
  setState({ saving: true });
  try {
    const { revision: next } = await api.save(doc, revision);
    setState({ saving: false, savedDoc: doc, revision: next, notice: null });
    return true;
  } catch (err) {
    setState({ saving: false });
    if (err instanceof RequestError && err.status === 409) {
      const onDisk = err.revision ?? '';
      if (force) {
        setState({ revision: onDisk });
        return save();
      }
      setState({
        notice: {
          text: `${getState().name} changed on disk after you opened it.`,
          actions: [
            { label: 'Load the file', run: () => void reloadFromDisk() },
            { label: 'Overwrite it', run: () => void save(true) },
          ],
        },
      });
    } else {
      setState({ notice: { text: `Not saved. ${asMessage(err)}` } });
    }
    return false;
  }
}

/** On returning to the window: pick up new pictures and data, and edits made to the file elsewhere. */
export async function refresh(): Promise<void> {
  const before = getState();
  if (before.status !== 'ready' || before.saving) return;
  try {
    const { doc, revision, images, data } = await api.project();
    const now = getState();
    if (now.doc !== before.doc || now.saving) return;
    const changed = revision !== now.revision && revision !== '';
    if (changed && !isDirty(now)) withDoc(doc, { revision, images, data, savedDoc: doc, past: [], future: [], item: null });
    else if (JSON.stringify([images, data]) !== JSON.stringify([now.images, now.data])) withDoc(now.doc, { images, data });
  } catch {
    // Saving will say so if the server is really gone.
  }
}

// ---------------------------------------------------------------- render

const RUNNING: ReadonlySet<RenderJob['status']> = new Set(['queued', 'running']);
export const isRendering = (job: RenderJob | null): boolean => job !== null && RUNNING.has(job.status);

/** Save, then have the server render the saved file, so the MP4 matches what the CLI would make. */
export async function render(): Promise<void> {
  const state = getState();
  if (isRendering(state.job) || state.issues.length > 0) return;
  if (isDirty(state) && !(await save())) return;
  try {
    let job = await api.startRender();
    setState({ job });
    while (RUNNING.has(job.status)) {
      await new Promise((r) => setTimeout(r, 150));
      job = await api.renderStatus(job.id);
      setState({ job });
    }
    if (job.status === 'cancelled') setState({ job: null });
  } catch (err) {
    setState({ job: null, notice: { text: `The render stopped. ${asMessage(err)}` } });
  }
}

export async function cancelRender(): Promise<void> {
  const { job } = getState();
  if (job && isRendering(job)) await api.cancelRender(job.id).catch(() => undefined);
}

