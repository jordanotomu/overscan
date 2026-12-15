import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { frameGrid, renderFrameSvg } from '../../../src/core.ts';
import { clock } from '../state/clock.ts';
import { getState, subscribe, useStudio } from '../state/store.ts';
import { FrameView } from '../ui/frame.ts';

/** Paints the engine's own frame for wherever the playhead is, at most once per screen refresh. */
function usePreview(host: React.RefObject<HTMLDivElement | null>): void {
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const view = new FrameView(el);
    let request = 0;
    const paint = () => {
      request = 0;
      const { clip } = getState();
      if (!clip) return;
      const { frame } = clock.get();
      view.show(renderFrameSvg(clip, frame, { idPrefix: 'v-' }));
      el.dataset['frame'] = String(frame);
    };
    const schedule = () => {
      request ||= requestAnimationFrame(paint);
    };
    paint();
    const stop = [subscribe(schedule), clock.subscribe(schedule)];
    return () => {
      cancelAnimationFrame(request);
      for (const off of stop) off();
    };
  }, [host]);
}

/** Largest scale at which the frame fits, leaving room for the readout under it. */
function useFit(width: number, height: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const style = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const h = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      setFit(Math.max(0.05, Math.min(w / width, h / height)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, height]);
  return { ref, fit };
}

export function Viewer() {
  const width = useStudio((s) => s.clip?.width ?? 1080);
  const height = useStudio((s) => s.clip?.height ?? 1920);
  const guides = useStudio((s) => s.guides);
  const zoom = useStudio((s) => s.zoom);
  const stale = useStudio((s) => s.issues.length > 0);
  const { ref, fit } = useFit(width, height);
  const host = useRef<HTMLDivElement>(null);
  usePreview(host);

  const scale = zoom || fit;
  const grid = frameGrid(width, height);
  return (
    <main className="viewer" aria-label="Preview">
      {/* Scrollable when zoomed in, so it has to be reachable from the keyboard. */}
      <div className="viewer-area" ref={ref} {...(zoom > 0 && { tabIndex: 0, role: 'group', 'aria-label': 'Zoomed preview' })}>
        <div className="viewer-frame" style={{ width: width * scale, height: height * scale }}>
          <div className="frame" ref={host} />
          {guides && (
            <div
              className="guides"
              style={{ inset: `${(grid.top / height) * 100}% ${(grid.left / width) * 100}%` }}
            />
          )}
        </div>
      </div>
      <p className="viewer-readout">
        <span className="mono">
          {width} × {height}, {Math.round(scale * 100)}%
        </span>
        {stale && <span className="notice-text">Showing the last version without problems</span>}
      </p>
    </main>
  );
}
