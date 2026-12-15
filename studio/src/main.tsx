import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { Inspector } from './panes/Inspector.tsx';
import { SceneList } from './panes/SceneList.tsx';
import { Shortcuts } from './panes/Shortcuts.tsx';
import { Readout, ScrubSlider, Timeline, Transport } from './panes/Timeline.tsx';
import { NoticeBar, TopBar } from './panes/TopBar.tsx';
import { Viewer } from './panes/Viewer.tsx';
import { isDirty, load, refresh } from './state/actions.ts';
import { getState, useStudio } from './state/store.ts';
import { installShortcuts } from './ui/keyboard.ts';
import 'virtual:tokens.css';
import './styles.css';

// The page's content security policy forbids eval, which zod would otherwise try for speed.
z.config({ jitless: true });

function Studio() {
  const status = useStudio((s) => s.status);
  const failure = useStudio((s) => s.failure);

  useEffect(() => {
    void load();
    const uninstall = installShortcuts();
    const onFocus = () => void refresh();
    const onLeave = (e: BeforeUnloadEvent) => {
      if (getState().status === 'ready' && isDirty(getState()) && getState().savedDoc) e.preventDefault();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      uninstall();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);

  if (status !== 'ready') {
    return (
      <main className="opening" aria-busy={status === 'loading'}>
        {status === 'loading' ? (
          <p>Opening the clip</p>
        ) : (
          <div role="alert">
            <p>{failure}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
      </main>
    );
  }
  return (
    <div className="studio">
      <div className="head">
        <TopBar />
        <NoticeBar />
      </div>
      <SceneList />
      <Viewer />
      <Inspector />
      <Timeline />
      <div className="narrow-transport">
        <Transport />
        <Readout />
        <ScrubSlider />
      </div>
      <Shortcuts />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <Studio />
    </StrictMode>,
  );
}
