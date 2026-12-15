import { useMemo } from 'react';
import { columnsOf, DEFAULT_PAIRING, resolvePairing, type SceneInput } from '../../../src/core.ts';
import { addPart, edit, removePart, selectPart } from '../state/actions.ts';
import { setIn, toSeconds } from '../state/document.ts';
import { useStudio, type ChartPart } from '../state/store.ts';
import { ColorField, Group, NumberField, SelectField, TextField } from '../ui/fields.tsx';
import { ColorGroup, unless, type SceneProps } from './Inspector.tsx';
import { Item } from './items.tsx';

type Chart = Extract<SceneInput, { type: 'chart' }>;

/** Which item is open, and how to change one. */
function usePart(part: ChartPart) {
  const index = useStudio((s) => s.selected);
  const open = useStudio((s) => (s.part === part ? s.item : null));
  const set = (i: number, key: string, value: unknown) =>
    edit((doc) => setIn(doc, ['scenes', index, part, i, key], value), { key: `${part}:${index}:${i}:${key}` });
  return { index, open, set, show: (i: number) => selectPart(index, part, i), add: () => addPart(index, part) };
}

function CameraGroup({ scene, fps }: { scene: Chart; fps: number }) {
  const { open, set, show, add } = usePart('camera');
  return (
    <Group
      title="Camera"
      action={
        <button type="button" className="text-button" onClick={add}>
          Add move at playhead
        </button>
      }
    >
      {scene.camera.map((key, i) => {
        const at = `camera[${i}]`;
        return (
          <Item key={i} index={i} count={scene.camera.length} open={open === i} label={`Camera move ${i + 1}`} onOpen={() => show(i)} onRemove={removePart}>
            <TextField label={i === 0 ? 'Starts at' : 'Gets to'} at={`${at}.time`} value={key.time} onChange={(v) => set(i, 'time', v ?? '')} />
            {open === i && (
              <>
                <NumberField label="By frame" at={`${at}.at`} value={Math.round(key.at * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(i, 'at', toSeconds(v, fps))} />
                <NumberField label="Shows" at={`${at}.span`} value={key.span} unit="hours" onChange={(v) => v !== undefined && set(i, 'span', v)} />
                <NumberField label="Front at" at={`${at}.head`} value={Math.round((key.head ?? 0.72) * 100)} unit="% across" per={100} onChange={(v) => v !== undefined && set(i, 'head', unless(0.72, v / 100))} />
              </>
            )}
          </Item>
        );
      })}
    </Group>
  );
}

function CaptionsGroup({ scene, fps }: { scene: Chart; fps: number }) {
  const { open, set, show, add } = usePart('captions');
  const captions = scene.captions ?? [];
  return (
    <Group
      title="Captions"
      action={
        <button type="button" className="text-button" onClick={add}>
          Add caption at playhead
        </button>
      }
    >
      {captions.map((caption, i) => {
        const at = `captions[${i}]`;
        return (
          <Item key={i} index={i} count={Infinity} open={open === i} label={`Caption ${i + 1}`} onOpen={() => show(i)} onRemove={removePart}>
            <TextField label="Says" at={`${at}.text`} multiline value={caption.text} onChange={(v) => set(i, 'text', v ?? '')} />
            {open === i && (
              <>
                <TextField label="When" at={`${at}.time`} value={caption.time} onChange={(v) => set(i, 'time', v ?? '')} />
                <NumberField label="Waits" at={`${at}.delay`} value={Math.round((caption.delay ?? 0) * fps)} unit="f" per={fps} onChange={(v) => v !== undefined && set(i, 'delay', unless(0, toSeconds(v, fps)))} />
                <NumberField label="Stays" at={`${at}.hold`} optional placeholder="Until the next" value={caption.hold === undefined ? undefined : Math.round(caption.hold * fps)} unit="f" per={fps} onChange={(v) => set(i, 'hold', v === undefined ? undefined : toSeconds(v, fps))} />
                <SelectField label="Size" at={`${at}.style`} value={caption.style ?? 'text'} options={[['text', 'Under the number'], ['display', 'Large, in its place']]} onChange={(v) => set(i, 'style', unless('text', v))} />
              </>
            )}
          </Item>
        );
      })}
    </Group>
  );
}

export function ChartFields({ scene, set, compiled, fps }: SceneProps<'chart'>) {
  const files = useStudio((s) => s.data);
  const text = files.find((file) => file.src === scene.data)?.text;
  const columns = useMemo(() => columnsOf(text ?? ''), [text]);
  const options = (current: string) => [...(current && !columns.includes(current) ? [[current, current] as const] : []), ...columns.map((c) => [c, c] as const)];
  const layout = compiled?.type === 'chart' ? compiled.layout : undefined;
  const { reference } = scene;
  return (
    <>
      <Group title="Data">
        <SelectField
          label="File"
          at="data"
          value={scene.data}
          options={[...(text === undefined ? [[scene.data, scene.data || 'None'] as const] : []), ...files.map((file) => [file.src, file.src] as const)]}
          onChange={(v) => set(['data'], v)}
        />
        <SelectField label="Times" at="x" value={scene.x ?? columns[0] ?? ''} options={options(scene.x ?? '')} onChange={(v) => set(['x'], unless(columns[0] ?? '', v))} />
        <SelectField label="Values" at="y" value={scene.y ?? columns[1] ?? ''} options={options(scene.y ?? '')} onChange={(v) => set(['y'], unless(columns[1] ?? '', v))} />
        <TextField label="Time zone" at="timeZone" placeholder="UTC" value={scene.timeZone} onChange={(v) => set(['timeZone'], v)} />
      </Group>
      <CaptionsGroup scene={scene} fps={fps} />
      <CameraGroup scene={scene} fps={fps} />
      <Group title="Words">
        <TextField label="Title" at="title" placeholder="None" value={scene.title} onChange={(v) => set(['title'], v)} />
        <TextField label="Source" at="source" placeholder="Who published the data" value={scene.source} onChange={(v) => set(['source'], v)} />
        <TextField label="Unit" at="unit" placeholder="None" value={scene.unit} onChange={(v) => set(['unit'], v)} />
        <NumberField label="Decimals" at="decimals" value={scene.decimals ?? 1} onChange={(v) => v !== undefined && set(['decimals'], unless(1, v))} />
        <SelectField label="Place" at="layout" value={scene.layout ?? 'above'} options={[['above', 'Above the plot'], ['inside', 'Inside the area']]} onChange={(v) => set(['layout'], unless('above', v))} />
      </Group>
      <Group title="Plot">
        <SelectField label="Shape" at="mark" value={scene.mark ?? 'area'} options={[['area', 'Filled area'], ['line', 'Line']]} onChange={(v) => set(['mark'], unless('area', v))} />
        <NumberField label="Bottom" at="min" value={scene.min ?? 0} onChange={(v) => v !== undefined && set(['min'], unless(0, v))} />
        <NumberField label="Top" at="max" optional placeholder={layout && String(Math.round(layout.max * 10) / 10)} value={scene.max} onChange={(v) => set(['max'], v)} />
        <NumberField label="Dotted line" at="reference.value" optional placeholder="None" value={reference?.value} onChange={(v) => set(['reference'], v === undefined ? undefined : { ...reference, value: v })} />
        {reference && (
          <>
            <TextField label="Its label" at="reference.label" placeholder="None" value={reference.label} onChange={(v) => set(['reference', 'label'], v)} />
            <TextField label="Appears at" at="reference.from" placeholder="From the start" value={reference.from} onChange={(v) => set(['reference', 'from'], v)} />
          </>
        )}
      </Group>
      <ColorGroup scene={scene} set={set} />
      <Group title="Words on the field">
        <ColorField label="Color" at="ink" value={scene.ink ?? resolvePairing({ palette: scene.palette ?? DEFAULT_PAIRING, field: scene.field, color: scene.color }).color} onChange={(v) => set(['ink'], v)} />
      </Group>
    </>
  );
}
