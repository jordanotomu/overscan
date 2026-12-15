import { memo, useEffect, useMemo, useRef } from 'react';
import { renderFrameSvg, type CompiledClip } from '../../../src/core.ts';
import { addScene, posterFrame, sceneFrames, select } from '../state/actions.ts';
import { KIND_NAMES, sceneName } from '../state/document.ts';
import { useStudio } from '../state/store.ts';
import { MenuButton, type MenuEntry } from '../ui/Menu.tsx';

export const useAddEntries = (): MenuEntry[] => {
  const hasImages = useStudio((s) => s.images.length > 0);
  const hasData = useStudio((s) => s.data.length > 0);
  return [
    { label: hasData ? 'Chart' : 'Chart (no CSV in this folder)', run: () => addScene('chart'), disabled: !hasData },
    { label: 'Title', run: () => addScene('title') },
    { label: hasImages ? 'Picture' : 'Picture (no PNG or JPEG in this folder)', run: () => addScene('image'), disabled: !hasImages },
    { label: 'Chat', run: () => addScene('chat') },
    { label: 'List', run: () => addScene('list') },
  ];
};

/** The engine's frame, small. Re-renders only when the picture itself changes. */
const Thumbnail = memo(function Thumbnail({ svg }: { svg: string }) {
  return <span className="thumb" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
});

function thumbnails(clip: CompiledClip | null): string[] {
  if (!clip) return [];
  return clip.scenes.map((_, i) => renderFrameSvg(clip, posterFrame(clip, i), { idPrefix: `t${i}-` }));
}

export function SceneList() {
  const scenes = useStudio((s) => s.doc.scenes);
  const clip = useStudio((s) => s.clip);
  const selected = useStudio((s) => s.selected);
  const issues = useStudio((s) => s.issues);
  const svgs = useMemo(() => thumbnails(clip), [clip]);
  const addEntries = useAddEntries();
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  return (
    <nav className="scenes" aria-label="Scenes">
      <header className="pane-head">
        <h2>Scenes</h2>
        <MenuButton label="Add" align="right" entries={addEntries} />
      </header>
      {scenes.length === 0 ? (
        <p className="empty">No scenes yet. Use Add to make the first one.</p>
      ) : (
        <ol ref={list}>
          {scenes.map((scene, i) => {
            const frames = clip?.scenes[i] ? sceneFrames(clip, i) : undefined;
            const broken = issues.some((issue) => issue.path.startsWith(`scenes[${i}]`));
            return (
              <li key={i}>
                <button type="button" className="scene" aria-current={i === selected} onClick={() => select(i)}>
                  <span className="mono dim">{i + 1}</span>
                  <Thumbnail svg={svgs[i] ?? ''} />
                  <span className="scene-name">
                    <span>{sceneName(scene)}</span>
                    <span className={broken ? 'notice-text' : 'dim'}>{broken ? 'Has a problem' : KIND_NAMES[scene.type]}</span>
                  </span>
                  <span className="mono dim">{frames ? frames.end - frames.start : ''}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </nav>
  );
}
