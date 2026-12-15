import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { momentLabel, parseTime, type CompiledClip, type SceneInput } from '../../../src/core.ts';
import { edit, moveCameraKey, moveCaption, moveScene, sceneFrames, scrub, select, selectMessage, selectPart, togglePlay, trimScene } from '../state/actions.ts';
import { clock, timecode, useClock } from '../state/clock.ts';
import { sceneName, setIn, toSeconds } from '../state/document.ts';
import { useStudio, type ChartPart } from '../state/store.ts';
import { showField } from '../ui/focus.ts';

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 150, 300, 600, 900, 1800, 3600, 9000, 18000];
const MIN_LABEL_GAP = 64;

/** Follow a pointer until it lifts, in frames moved since it went down. */
function track(e: ReactPointerEvent, perFrame: number, move: (frames: number, event: PointerEvent) => void, end?: (moved: boolean) => void): void {
  const startX = e.clientX;
  let moved = false;
  const onMove = (ev: PointerEvent) => {
    if (!moved && Math.abs(ev.clientX - startX) < 3) return;
    moved = true;
    move((ev.clientX - startX) / perFrame, ev);
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    end?.(moved);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

let gesture = 0;

/** Play, loop, and where the playhead is. */
export function Transport() {
  const playing = useClock((c) => c.rate !== 0);
  const loop = useClock((c) => c.loop);
  return (
    <div className="transport">
      <button type="button" className="text-button play" onClick={togglePlay}>
        {playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" className="text-button" aria-pressed={loop} onClick={() => clock.setLoop(!loop)}>
        Loop
      </button>
    </div>
  );
}

export function Readout() {
  const frame = useClock((c) => c.frame);
  const rate = useClock((c) => c.rate);
  const fps = useStudio((s) => s.clip?.fps ?? 30);
  const total = useStudio((s) => s.clip?.totalFrames ?? 0);
  return (
    <div className="readout mono">
      <span className="bright">{timecode(frame, fps)}</span>
      <span className="dim">
        frame {frame} of {total}, {fps} fps{Math.abs(rate) > 1 || rate < 0 ? `, ${rate}x` : ''}
      </span>
    </div>
  );
}

/** A slider in place of the timeline, for narrow windows. */
export function ScrubSlider() {
  const frame = useClock((c) => c.frame);
  const fps = useStudio((s) => s.clip?.fps ?? 30);
  const total = useStudio((s) => s.clip?.totalFrames ?? 1);
  return (
    <input
      type="range"
      className="scrub"
      aria-label="Playhead"
      aria-valuetext={timecode(frame, fps)}
      min={0}
      max={total - 1}
      value={frame}
      onChange={(e) => {
        clock.stop();
        scrub(Number(e.target.value));
      }}
    />
  );
}

function Ruler({ total, perFrame }: { total: number; perFrame: number }) {
  const major = STEPS.find((s) => s * perFrame >= MIN_LABEL_GAP) ?? 18000;
  const minor = major % 4 === 0 ? major / 4 : major % 5 === 0 ? major / 5 : major;
  const ticks = [];
  for (let f = 0; f <= total; f += minor) ticks.push(f);
  return (
    <>
      {ticks.map((f) => {
        const labelled = f % major === 0;
        return (
          <span key={f} className={labelled ? 'tick major' : 'tick'} style={{ left: f * perFrame }}>
            {labelled && f + major * 0.6 <= total + major && <span className="mono">{f}</span>}
          </span>
        );
      })}
    </>
  );
}

/** Moves by transform, straight from the clock, so scrubbing doesn't re-render the tracks. */
function Playhead({ perFrame, scroller }: { perFrame: number; scroller: React.RefObject<HTMLDivElement | null> }) {
  const line = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const { frame, rate } = clock.get();
      const x = frame * perFrame;
      if (line.current) line.current.style.transform = `translateX(${x}px)`;
      if (label.current) label.current.textContent = String(frame);
      const view = scroller.current;
      if (rate !== 0 && view && (x < view.scrollLeft || x > view.scrollLeft + view.clientWidth - 24)) view.scrollLeft = Math.max(0, x - 48);
    };
    place();
    return clock.subscribe(place);
  }, [perFrame, scroller]);
  return (
    <div className="playhead" ref={line} aria-hidden="true">
      <span className="mono" ref={label} />
    </div>
  );
}

interface Bar {
  start: number;
  end: number;
  text: string;
  scene: number;
  /** Field to bring into view when the bar is clicked. */
  field?: string;
  /** Index of a message, camera move or caption. */
  item?: number;
  /** Which list of a chart `item` counts in. */
  part?: ChartPart;
  /** Moves the bar's start; undefined if it can't be moved. */
  onDrag?: (frames: number, key: string) => void;
}

interface Bars {
  text: Bar[];
  camera: Bar[];
  pictures: Bar[];
  messages: Bar[];
}

function bars(clip: CompiledClip, scenes: readonly SceneInput[]): Bars {
  const camera: Bar[] = [];
  const text: Bar[] = [];
  const pictures: Bar[] = [];
  const messages: Bar[] = [];
  const { fps } = clip;
  clip.scenes.forEach((scene, i) => {
    const { start, end } = sceneFrames(clip, i);
    const source = scenes[i];
    if (source?.type !== scene.type) return;
    const line = (s: string) => s.replace(/\s*\n\s*/g, ' ');
    switch (scene.type) {
      case 'chart': {
        const { spec, layout } = scene;
        for (const { index, start: from, end: to } of layout.captions) {
          const at = Math.round(from * fps);
          if (start + at >= end) continue;
          text.push({
            start: start + at,
            end: Math.min(end, start + Math.round(to * fps)),
            scene: i,
            part: 'captions',
            item: index,
            text: line(spec.captions[index]?.text ?? ''),
            onDrag: (frames, key) => moveCaption(i, index, at + frames, key),
          });
        }
        spec.camera.forEach((move, k) => {
          const at = Math.round(move.at * fps);
          const next = spec.camera[k + 1];
          camera.push({
            start: start + at,
            end: next ? start + Math.round(next.at * fps) : end,
            scene: i,
            part: 'camera',
            item: k,
            text: momentLabel(parseTime(move.time, spec.timeZone), spec.timeZone, layout.series.step),
            onDrag: (frames, key) => moveCameraKey(i, k, at + frames, key),
          });
        });
        break;
      }
      case 'title':
      case 'caption':
        text.push({ start, end, scene: i, field: 'text', text: line(scene.spec.text) });
        break;
      case 'list':
        text.push({ start, end, scene: i, field: 'title', text: `${scene.spec.title ? `${line(scene.spec.title)}, ` : ''}${scene.spec.rows.length} rows` });
        break;
      case 'image': {
        pictures.push({ start, end, scene: i, field: 'src', text: scene.spec.src.split('/').pop() ?? '' });
        const { caption } = scene.spec;
        if (!caption) break;
        const delay = Math.round(caption.delay * fps);
        text.push({
          start: start + delay,
          end,
          scene: i,
          field: 'caption.text',
          text: line(caption.text),
          onDrag: (frames, key) => {
            const next = Math.max(0, Math.min(end - start - 1, Math.round(delay + frames)));
            edit((doc) => setIn(doc, ['scenes', i, 'caption', 'delay'], next === 0 ? undefined : toSeconds(next, fps)), { key });
          },
        });
        break;
      }
      case 'chat': {
        const { items } = scene.layout;
        const typingOf = (k: number) => {
          const m = scene.spec.messages[k];
          return m && 'from' in m ? (m.typing ?? 0) : 0;
        };
        items.forEach((item, k) => {
          const from = start + Math.round(item.appearAt * fps);
          const until = items[k + 1]?.appearAt;
          const to = Math.min(end, until === undefined ? end : start + Math.round(until * fps));
          if (from >= end) return;
          const before = k === 0 ? scene.spec.startDelay : (items[k - 1]?.appearAt ?? 0);
          const wait = Math.round((item.appearAt - before - typingOf(k)) * fps);
          messages.push({
            start: from,
            end: Math.max(from + 1, to),
            scene: i,
            item: k,
            text: typeof item.text === 'string' ? item.text : item.text.lines.map((l) => l.text).join(' '),
            onDrag: (frames, key) => edit((doc) => setIn(doc, ['scenes', i, 'messages', k, 'delay'], toSeconds(Math.max(0, Math.round(wait + frames)), fps)), { key, item: k }),
          });
        });
      }
    }
  });
  return { text, camera, pictures, messages };
}

const place = (start: number, end: number, perFrame: number): CSSProperties => ({ left: start * perFrame, width: Math.max(2, (end - start) * perFrame - 1) });

function Track({ name, kind, items, perFrame }: { name: string; kind: string; items: Bar[]; perFrame: number }) {
  const selected = useStudio((s) => s.selected);
  const current = useStudio((s) => s.item);
  const part = useStudio((s) => s.part);
  return (
    <div className="track" role="group" aria-label={name}>
      {items.map((bar) => {
        const isItem = bar.item !== undefined;
        // Text and pictures belong to their scene, so only messages can be the thing being edited.
        const on = isItem && bar.scene === selected && bar.item === current && (!bar.part || bar.part === part);
        const choose = () => {
          if (bar.item !== undefined && bar.part) selectPart(bar.scene, bar.part, bar.item);
          else if (bar.item !== undefined) selectMessage(bar.scene, bar.item);
          else {
            select(bar.scene);
            showField(bar.field);
          }
        };
        return (
          <button
            key={`${bar.scene}-${bar.part ?? ''}-${bar.item ?? ''}`}
            type="button"
            tabIndex={-1}
            className={`clip ${kind}${bar.onDrag ? ' movable' : ''}`}
            aria-current={on}
            title={bar.text}
            style={place(bar.start, bar.end, perFrame)}
            onPointerDown={(e) => {
              if (e.button !== 0 || !bar.onDrag) return;
              const { onDrag } = bar;
              const key = `drag:${gesture++}`;
              track(e, perFrame, (frames) => onDrag(frames, key));
            }}
            onClick={choose}
          >
            <span>{bar.text}</span>
          </button>
        );
      })}
    </div>
  );
}

function SceneTrack({ clip, scenes, perFrame }: { clip: CompiledClip; scenes: readonly SceneInput[]; perFrame: number }) {
  const selected = useStudio((s) => s.selected);
  const editingItem = useStudio((s) => s.item !== null && (s.doc.scenes[s.selected]?.type === 'chat' || s.doc.scenes[s.selected]?.type === 'chart'));
  const [drop, setDrop] = useState<{ from: number; to: number; frame: number } | null>(null);
  const [trim, setTrim] = useState<number | null>(null);
  const spans = clip.scenes.map((_, i) => sceneFrames(clip, i));

  const startMove = (e: ReactPointerEvent<HTMLElement>, from: number) => {
    const origin = e.currentTarget.closest('.track')?.getBoundingClientRect().left ?? 0;
    let target: typeof drop = null;
    track(
      e,
      perFrame,
      (_, ev) => {
        const at = (ev.clientX - origin) / perFrame;
        // The gap nearest the pointer, counted among the scenes that stay put.
        const gap = spans.filter(({ start, end }) => (start + end) / 2 < at).length;
        const to = gap > from ? gap - 1 : gap;
        target = { from, to, frame: gap < spans.length ? (spans[gap]?.start ?? 0) : clip.totalFrames };
        setDrop(target);
      },
      () => {
        if (target) moveScene(target.from, target.to);
        setDrop(null);
      },
    );
  };

  const startTrim = (e: ReactPointerEvent, index: number) => {
    e.stopPropagation();
    const span = spans[index];
    if (!span) return;
    const key = `trim:${gesture++}`;
    select(index);
    setTrim(index);
    track(
      e,
      perFrame,
      (frames) => trimScene(index, span.end - span.start + frames, key),
      () => setTrim(null),
    );
  };

  return (
    <div className="track" role="group" aria-label="Scenes">
      {spans.map(({ start, end }, i) => {
        const scene = scenes[i];
        const overlap = Math.round((clip.timeline.entries[i]?.transition?.duration ?? 0) * clip.fps);
        return (
          <div key={i} className="clip-slot" style={place(start, end, perFrame)}>
            <button
              type="button"
              className={`clip scene-clip${drop?.from === i ? ' moving' : ''}${i === selected && editingItem ? ' parent' : ''}`}
              aria-current={i === selected}
              aria-label={`Scene ${i + 1}, ${scene ? sceneName(scene) : ''}, ${end - start} frames`}
              onPointerDown={(e) => e.button === 0 && startMove(e, i)}
              onClick={() => select(i)}
            >
              {overlap > 0 && <i className="overlap" style={{ width: overlap * perFrame }} />}
              <span>{trim === i ? `${end - start} f` : scene ? sceneName(scene) : ''}</span>
            </button>
            <i className="trim" title="Drag to change the length" onPointerDown={(e) => e.button === 0 && startTrim(e, i)} />
          </div>
        );
      })}
      {drop && <i className="drop" style={{ left: drop.frame * perFrame }} />}
    </div>
  );
}

export function Timeline() {
  const clip = useStudio((s) => s.clip);
  const scenes = useStudio((s) => s.doc.scenes);
  const zoom = useStudio((s) => s.timelineZoom);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const total = clip?.totalFrames ?? 1;
  // Leave a little room past the end to drag the last scene longer.
  const perFrame = Math.max(0.01, ((width - 48) / total) * zoom);
  const tracks = useMemo(() => (clip ? bars(clip, scenes) : { text: [], camera: [], pictures: [], messages: [] }), [clip, scenes]);

  // Only the tracks this clip uses.
  const shown = [
    { name: 'Text', kind: 'text-clip', items: tracks.text },
    { name: 'Camera', kind: 'camera-clip', items: tracks.camera },
    { name: 'Pictures', kind: 'picture-clip', items: tracks.pictures },
    { name: 'Messages', kind: 'message-clip', items: tracks.messages },
  ].filter(({ name, items }) => name === 'Text' || items.length > 0);

  // Keep the playhead in view when the scale changes.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && zoom > 1) el.scrollLeft = Math.max(0, clock.get().frame * perFrame - el.clientWidth / 2);
  }, [zoom]);

  const startScrub = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const left = e.currentTarget.getBoundingClientRect().left;
    const at = (x: number) => scrub(Math.floor((x - left) / perFrame));
    clock.stop();
    at(e.clientX);
    const move = (ev: PointerEvent) => at(ev.clientX);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="track-labels">
        <Transport />
        <div className="ruler-label" />
        <div className="track-label">Scenes</div>
        {shown.map(({ name }) => (
          <div key={name} className="track-label">
            {name}
          </div>
        ))}
      </div>
      <div className="tracks">
        <Readout />
        <div className="tracks-scroll" ref={scroller}>
          <div className="tracks-inner" style={{ width: Math.max(width, total * perFrame + 48) }}>
            <div className="ruler" onPointerDown={startScrub}>
              <Ruler total={total} perFrame={perFrame} />
            </div>
            {clip && <SceneTrack clip={clip} scenes={scenes} perFrame={perFrame} />}
            {shown.map((track) => (
              <Track key={track.name} {...track} perFrame={perFrame} />
            ))}
            <Playhead perFrame={perFrame} scroller={scroller} />
          </div>
        </div>
      </div>
    </section>
  );
}
