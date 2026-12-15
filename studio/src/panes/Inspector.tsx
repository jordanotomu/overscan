import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_PAIRING,
  EASING_NAMES,
  resolvePairing,
  type CompiledScene,
  type SceneInput,
  type ValidationIssue,
} from '../../../src/core.ts';
import { replaceScene, sceneFrames, setClipField, setField, trimScene } from '../state/actions.ts';
import { KIND_NAMES, toSeconds, type Path } from '../state/document.ts';
import { useStudio } from '../state/store.ts';
import { ColorField, FieldRow, Group, IssueContext, NumberField, PairField, PairingField, SelectField, TextField } from '../ui/fields.tsx';
import { ChartFields } from './chart.tsx';
import { MessagesGroup, RowsGroup } from './items.tsx';

type Of<K extends SceneInput['type']> = Extract<SceneInput, { type: K }>;

export interface SceneProps<K extends SceneInput['type']> {
  scene: Of<K>;
  set: (path: Path, value: unknown) => void;
  /** The same scene after layout, for sizes the engine worked out. Missing while something is invalid. */
  compiled: CompiledScene | undefined;
  fps: number;
}

const ENTER = [
  ['cut', 'On the cut'],
  ['mask', 'From a mask'],
] as const;

const round = (v: number | undefined) => (v === undefined ? undefined : String(Math.round(v)));

/** Drop a value that equals the default, so it doesn't clutter the file. */
export const unless = <T,>(fallback: T, v: T): T | undefined => (v === fallback ? undefined : v);

export function ColorGroup({ scene, set }: { scene: Of<'chart' | 'title' | 'image' | 'chat' | 'list'>; set: (path: Path, value: unknown) => void }) {
  const palette = scene.palette ?? DEFAULT_PAIRING;
  const { field, color } = resolvePairing({ palette, field: scene.field, color: scene.color });
  const index = useStudio((s) => s.selected);
  return (
    <Group title="Color">
      <PairingField
        label="Pairing"
        at="palette"
        value={scene.field || scene.color ? undefined : palette}
        onChange={(name) => {
          // Choosing a pairing replaces hand-picked colors, in one undo step.
          const { field: _field, color: _color, ...rest } = scene;
          replaceScene(index, { ...rest, palette: name }, `palette:${index}`);
        }}
      />
      <ColorField label="Field" at="field" value={field} onChange={(v) => set(['field'], v)} />
      <ColorField label="Type" at="color" value={color} onChange={(v) => set(['color'], v)} />
    </Group>
  );
}

function TitleFields({ scene, set, compiled }: SceneProps<'title'>) {
  const main = compiled?.type === 'title' ? compiled.layout.main : undefined;
  const scale = compiled?.type === 'title' ? compiled.layout.grid.scale : 1;
  return (
    <>
      <Group title="Text">
        <TextField label="Line" at="text" multiline value={scene.text} onChange={(v) => set(['text'], v ?? '')} />
        <SelectField label="Anchor" at="anchor" value={scene.anchor ?? 'bottom'} options={[['bottom', 'Bottom left'], ['top', 'Top left']]} onChange={(v) => set(['anchor'], unless('bottom', v))} />
        <NumberField label="Size" at="size" optional step={2} value={scene.size} placeholder={round(main && main.size / scale)} unit="px" onChange={(v) => set(['size'], v)} />
        <SelectField label="Arrives" at="enter" value={scene.enter ?? 'cut'} options={ENTER} onChange={(v) => set(['enter'], unless('cut', v))} />
        <TextField label="Note" at="note" multiline placeholder="None" value={scene.note} onChange={(v) => set(['note'], v || undefined)} />
      </Group>
      <ColorGroup scene={scene} set={set} />
    </>
  );
}

function ListFields({ scene, set, compiled, fps }: SceneProps<'list'>) {
  const layout = compiled?.type === 'list' ? compiled.layout : undefined;
  return (
    <>
      <Group title="Text">
        <TextField label="Title" at="title" multiline placeholder="None" value={scene.title} onChange={(v) => set(['title'], v || undefined)} />
        <NumberField label="Size" at="size" optional step={2} value={scene.size} placeholder={round(layout?.title && layout.title.size / layout.grid.scale)} unit="px" onChange={(v) => set(['size'], v)} />
        <SelectField label="Arrives" at="enter" value={scene.enter ?? 'cut'} options={ENTER} onChange={(v) => set(['enter'], unless('cut', v))} />
      </Group>
      <RowsGroup scene={scene} />
      <Group title="Reveal">
        <SelectField label="Rows" at="reveal" value={scene.reveal ?? 'all'} options={[['all', 'All at once'], ['rows', 'One by one']]} onChange={(v) => set(['reveal'], unless('all', v))} />
        {scene.reveal === 'rows' && (
          <NumberField label="Every" at="interval" value={Math.round((scene.interval ?? 0.4) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(['interval'], toSeconds(v, fps))} />
        )}
      </Group>
      <ColorGroup scene={scene} set={set} />
    </>
  );
}

const WINDOWS = [
  ['full', 'Whole frame'],
  ['bottom', 'Lower part'],
  ['top', 'Upper part'],
] as const;

function ImageFields({ scene, set, compiled, fps }: SceneProps<'image'>) {
  const images = useStudio((s) => s.images);
  const layout = compiled?.type === 'image' ? compiled.layout : undefined;
  const { caption } = scene;
  const window = scene.window ?? 'full';
  const windowed = window !== 'full';
  const from = { scale: 1, x: 0.5, y: 0.5, ...scene.kenBurns?.from };
  const to = { scale: 1, x: 0.5, y: 0.5, ...scene.kenBurns?.to };
  const setMove = (end: 'from' | 'to', key: 'scale' | 'x' | 'y', v: number) => set(['kenBurns'], { from, to, [end]: { ...(end === 'from' ? from : to), [key]: v } });
  const setCaption = (key: string, v: unknown) => set(['caption', key], v);
  const known = images.some((image) => image.src === scene.src);
  return (
    <>
      <Group title="Picture">
        <SelectField
          label="File"
          at="src"
          value={scene.src}
          options={[...(known ? [] : [[scene.src, scene.src || 'None'] as const]), ...images.map((image) => [image.src, image.src] as const)]}
          onChange={(v) => set(['src'], v)}
        />
        <SelectField
          label="Window"
          at="window"
          value={window === 'full' ? 'full' : window.edge}
          options={WINDOWS}
          onChange={(v) => set(['window'], v === 'full' ? undefined : { edge: v, size: window === 'full' ? 0.6 : window.size })}
        />
        {window !== 'full' && (
          <NumberField label="Height" at="window.size" step={1} value={Math.round(window.size * 100)} unit="%" per={100} onChange={(v) => v !== undefined && set(['window', 'size'], v / 100)} />
        )}
        <PairField label="Scale" at="kenBurns.to.scale" names={['start', 'end']} values={[from.scale, to.scale]} onChange={(i, v) => setMove(i === 0 ? 'from' : 'to', 'scale', v)} />
        <PairField label="Focus, start" at="kenBurns.from.x" names={['across', 'down']} values={[from.x, from.y]} onChange={(i, v) => setMove('from', i === 0 ? 'x' : 'y', v)} />
        <PairField label="Focus, end" at="kenBurns.to.x" names={['across', 'down']} values={[to.x, to.y]} onChange={(i, v) => setMove('to', i === 0 ? 'x' : 'y', v)} />
        <NumberField label="Darken" at="dim" step={5} value={Math.round((scene.dim ?? 0) * 100)} unit="%" per={100} onChange={(v) => v !== undefined && set(['dim'], unless(0, v / 100))} />
      </Group>
      <Group title="Text">
        <TextField
          label="Line"
          at="caption.text"
          multiline
          placeholder="None"
          value={caption?.text}
          onChange={(v) => (v ? set(['caption'], { ...caption, text: v }) : set(['caption'], undefined))}
        />
        {caption && (
          <>
            <SelectField
              label="Anchor"
              at="caption.position"
              value={caption.position ?? (window !== 'full' && window.edge === 'bottom' ? 'top' : 'bottom')}
              options={[['top', 'Top left'], ['center', 'Middle left'], ['bottom', 'Bottom left']]}
              onChange={(v) => setCaption('position', v)}
            />
            <SelectField
              label="Face"
              at="caption.style"
              value={caption.style ?? (windowed ? 'display' : 'text')}
              options={[['display', 'Display'], ['text', 'Text']]}
              onChange={(v) => setCaption('style', unless(windowed ? 'display' : 'text', v))}
            />
            <NumberField label="Size" at="caption.size" optional step={2} value={caption.size} placeholder={round(layout?.caption && layout.caption.size / layout.grid.scale)} unit="px" onChange={(v) => setCaption('size', v)} />
            <NumberField label="Starts at" at="caption.delay" value={Math.round((caption.delay ?? 0) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && setCaption('delay', unless(0, toSeconds(v, fps)))} />
            <SelectField label="Arrives" at="caption.enter" value={caption.enter ?? 'cut'} options={ENTER} onChange={(v) => setCaption('enter', unless('cut', v))} />
            {!windowed && <ColorField label="Color" at="caption.color" value={caption.color ?? '#F7F7F5'} onChange={(v) => setCaption('color', v)} />}
          </>
        )}
      </Group>
      {windowed && <ColorGroup scene={scene} set={set} />}
    </>
  );
}

function ChatFields({ scene, set, fps }: SceneProps<'chat'>) {
  const phone = scene.skin === 'phone';
  return (
    <>
      <Group title="People">
        <TextField label="Them" at="contact.name" value={scene.contact.name} onChange={(v) => set(['contact', 'name'], v ?? '')} />
        <TextField label="You" at="me" value={scene.me ?? 'Me'} onChange={(v) => set(['me'], v ?? '')} />
        <SelectField label="Skin" at="skin" value={scene.skin ?? 'blocks'} options={[['blocks', 'Speaker blocks'], ['phone', 'Phone screen']]} onChange={(v) => set(['skin'], unless('blocks', v))} />
        {phone && (
          <>
            <TextField label="Status" at="contact.status" placeholder="None" value={scene.contact.status} onChange={(v) => set(['contact', 'status'], v)} />
            <SelectField label="Ground" at="theme" value={scene.theme ?? 'light'} options={[['light', 'White'], ['dark', 'Ink']]} onChange={(v) => set(['theme'], unless('light', v))} />
          </>
        )}
      </Group>
      <MessagesGroup scene={scene} fps={fps} />
      <Group title="Pauses">
        <NumberField label="Before" at="startDelay" value={Math.round((scene.startDelay ?? 0.4) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(['startDelay'], toSeconds(v, fps))} />
        {(scene.duration ?? 'auto') === 'auto' && (
          <NumberField label="After" at="hold" value={Math.round((scene.hold ?? 1.5) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(['hold'], toSeconds(v, fps))} />
        )}
      </Group>
      <ColorGroup scene={scene} set={set} />
    </>
  );
}

function CaptionFields({ scene, set }: SceneProps<'caption'>) {
  const background = scene.background ?? '#0E4F38';
  return (
    <>
      <Group title="Text">
        <TextField label="Line" at="text" multiline value={scene.text} onChange={(v) => set(['text'], v ?? '')} />
        <TextField label="Above" at="kicker" placeholder="None" value={scene.kicker} onChange={(v) => set(['kicker'], v)} />
        <TextField label="Below" at="subtitle" placeholder="None" value={scene.subtitle} onChange={(v) => set(['subtitle'], v)} />
        <SelectField label="Align" at="align" value={scene.align ?? 'center'} options={[['center', 'Center'], ['left', 'Left']]} onChange={(v) => set(['align'], unless('center', v))} />
        <SelectField label="Arrives" at="animation" value={scene.animation ?? 'rise'} options={[['rise', 'From a mask'], ['words', 'Word by word'], ['fade', 'Fading in'], ['pop', 'Growing']]} onChange={(v) => set(['animation'], unless('rise', v))} />
      </Group>
      <Group title="Color">
        {typeof background === 'string' && <ColorField label="Field" at="background" value={background} onChange={(v) => set(['background'], v)} />}
        <ColorField label="Type" at="color" value={scene.color ?? '#F4B8C0'} onChange={(v) => set(['color'], v)} />
      </Group>
    </>
  );
}

const EASINGS: (readonly [string, string])[] = EASING_NAMES.map((name) => [name, name.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`)] as const);

const CUTS = [
  ['cut', 'Cut'],
  ['fade', 'Fade'],
  ['slide-left', 'Slide left'],
  ['slide-up', 'Slide up'],
  ['wipe', 'Wipe'],
  ['zoom', 'Zoom'],
] as const;

function TimingGroup({ scene, index, set }: { scene: SceneInput; index: number; set: (path: Path, value: unknown) => void }) {
  const clip = useStudio((s) => s.clip);
  const fps = clip?.fps ?? 30;
  const frames = clip?.scenes[index] ? sceneFrames(clip, index) : undefined;
  const length = frames ? frames.end - frames.start : undefined;
  const auto = scene.type === 'chat' && (scene.duration ?? 'auto') === 'auto';
  const typed = typeof scene.duration === 'number' ? Math.round(scene.duration * fps) : length;
  const { transition } = scene;
  const easing = scene.easing ?? 'easeOutCubic';
  return (
    <Group title="Timing">
      {scene.type === 'chat' && (
        <SelectField
          label="Ends"
          at=""
          value={auto ? 'auto' : 'fixed'}
          options={[['auto', 'After the last message'], ['fixed', 'At a set length']]}
          onChange={(v) => set(['duration'], v === 'auto' ? undefined : toSeconds(length ?? 90, fps))}
        />
      )}
      {!auto && <NumberField label="Length" at="duration" value={typed} unit="f" per={fps} onChange={(v) => v !== undefined && (v >= 1 ? trimScene(index, v, `set:${index}:duration`) : set(['duration'], v))} />}
      {index > 0 && (
        <SelectField
          label="Enter"
          at="transition"
          value={transition?.type ?? 'cut'}
          options={CUTS}
          onChange={(v) => set(['transition'], v === 'cut' ? undefined : { ...transition, type: v, duration: transition?.duration ?? 0.3 })}
        />
      )}
      {index > 0 && transition && (
        <NumberField label="Over" at="transition.duration" value={Math.round((transition.duration ?? 0.4) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(['transition', 'duration'], toSeconds(v, fps))} />
      )}
      {/* A chart's camera has its own curve. */}
      {scene.type !== 'chart' && <SelectField
        label="Easing"
        at="easing"
        value={easing}
        options={EASINGS.some(([name]) => name === easing) ? EASINGS : [[easing, easing], ...EASINGS]}
        onChange={(v) => set(['easing'], unless('easeOutCubic', v))}
      />}
    </Group>
  );
}

function SceneFields({ scene, index }: { scene: SceneInput; index: number }) {
  const compiled = useStudio((s) => s.clip?.scenes[index]);
  const fps = useStudio((s) => s.clip?.fps ?? 30);
  const set = (path: Path, value: unknown) => setField(index, path, value);
  const props = { set, fps, compiled: compiled?.type === scene.type ? compiled : undefined };
  return (
    <>
      {scene.type === 'chart' && <ChartFields {...props} scene={scene} />}
      {scene.type === 'title' && <TitleFields {...props} scene={scene} />}
      {scene.type === 'image' && <ImageFields {...props} scene={scene} />}
      {scene.type === 'chat' && <ChatFields {...props} scene={scene} />}
      {scene.type === 'list' && <ListFields {...props} scene={scene} />}
      {scene.type === 'caption' && <CaptionFields {...props} scene={scene} />}
      <TimingGroup scene={scene} index={index} set={set} />
    </>
  );
}

function ClipFields() {
  const doc = useStudio((s) => s.doc);
  return (
    <Group title="Frame">
      <NumberField label="Width" at="width" step={2} value={doc.width ?? 1080} unit="px" onChange={(v) => setClipField(['width'], v)} />
      <NumberField label="Height" at="height" step={2} value={doc.height ?? 1920} unit="px" onChange={(v) => setClipField(['height'], v)} />
      <NumberField label="Rate" at="fps" value={doc.fps ?? 30} unit="fps" onChange={(v) => setClipField(['fps'], v)} />
    </Group>
  );
}

/** The scene as it is written in the file. Edits apply as soon as they parse. */
function JsonFields({ scene, index }: { scene: SceneInput; index: number }) {
  const [text, setText] = useState(() => JSON.stringify(scene, null, 2));
  const [error, setError] = useState<string>();
  const mine = useRef(scene);
  useEffect(() => {
    // Undo, or an edit from somewhere else.
    if (mine.current === scene) return;
    mine.current = scene;
    setText(JSON.stringify(scene, null, 2));
    setError(undefined);
  }, [scene]);
  return (
    <FieldRow label="Scene as JSON" at="json" local={error} tall>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          className="json mono"
          spellCheck={false}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            try {
              const next = JSON.parse(e.target.value) as SceneInput | null;
              if (next === null || typeof next !== 'object' || next.type !== scene.type) {
                setError(`Has to be an object with "type": "${scene.type}"`);
                return;
              }
              setError(undefined);
              mine.current = next;
              replaceScene(index, next, `json:${index}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Not valid JSON');
            }
          }}
        />
      )}
    </FieldRow>
  );
}

/** Problems that have no field of their own on screen. */
function Leftovers({ issues }: { issues: ValidationIssue[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const [shown, setShown] = useState<ValidationIssue[]>([]);
  useEffect(() => {
    const pane = ref.current?.closest('.inspector');
    const paths = new Set([...(pane?.querySelectorAll<HTMLElement>('[data-path]') ?? [])].flatMap((el) => [el.dataset['path'], el.dataset['also']]));
    const next = issues.filter((issue) => !paths.has(issue.path));
    setShown((was) => (was.length === next.length && was.every((w, i) => w === next[i]) ? was : next));
  });
  return (
    <ul className="leftovers" ref={ref}>
      {shown.map((issue) => (
        <li key={issue.path + issue.message}>
          {issue.path.replace(/^scenes\[\d+\]\.?/, '') || 'Scene'}: {issue.message}
        </li>
      ))}
    </ul>
  );
}

export function Inspector() {
  const index = useStudio((s) => s.selected);
  const scene = useStudio((s) => s.doc.scenes[s.selected]);
  const issues = useStudio((s) => s.issues);
  const warnings = useStudio((s) => s.warnings);
  const [json, setJson] = useState(false);
  const base = scene ? `scenes[${index}]` : '';
  const here = (list: ValidationIssue[]) => list.filter((i) => (scene ? i.path.startsWith(base) : !i.path.startsWith('scenes[')));
  return (
    <aside className="inspector" aria-label="Inspector">
      <header className="pane-head">
        <h2>{scene ? `Scene ${index + 1}, ${KIND_NAMES[scene.type].toLowerCase()}` : 'Clip settings'}</h2>
        {scene && (
          <button type="button" className="text-button" onClick={() => setJson(!json)}>
            {json ? 'Fields' : 'JSON'}
          </button>
        )}
      </header>
      <div className="inspector-body" key={index}>
        <IssueContext value={{ issues, warnings, base }}>
          <Leftovers issues={here([...issues, ...warnings])} />
          {!scene ? <ClipFields /> : json ? <JsonFields scene={scene} index={index} /> : <SceneFields scene={scene} index={index} />}
        </IssueContext>
      </div>
    </aside>
  );
}
