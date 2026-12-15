/** Every control in every state, on one page. Open /kit.html while working on the styles. */
import './no-eval.ts';
import { useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import tokens from '../../src/design/tokens.json' with { type: 'json' };
import { ColorField, Group, IssueContext, NumberField, PairField, PairingField, SelectField, TextField } from './ui/fields.tsx';
import { MenuBar, MenuButton } from './ui/Menu.tsx';
import 'virtual:tokens.css';
import './styles.css';
import './kit.css';

const nothing = () => undefined;

function Sample({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className="sample">
      <h2 className="dim">{name}</h2>
      <div className="sample-body">{children}</div>
    </section>
  );
}

function Fields() {
  const [text, setText] = useState('Two\ndays in\nD.C.,\nno car');
  const [size, setSize] = useState<number | undefined>(270);
  const [pair, setPair] = useState<string | undefined>('green-pink');
  const [field, setField] = useState<string | undefined>('#0E4F38');
  const [scale, setScale] = useState<[number, number]>([1, 1.08]);
  return (
    <Group title="Working" action={<button className="text-button">Add row</button>}>
      <TextField label="Line" at="a" multiline value={text} onChange={(v) => setText(v ?? '')} />
      <TextField label="Note" at="b" placeholder="None" value={undefined} onChange={nothing} />
      <NumberField label="Size" at="c" optional value={size} placeholder="270" unit="px" onChange={setSize} />
      <NumberField label="Waits" at="d" optional placeholder="Auto" value={undefined} unit="f" onChange={nothing} />
      <PairField label="Scale" at="e" names={['start', 'end']} values={scale} onChange={(i, v) => setScale(i === 0 ? [v, scale[1]] : [scale[0], v])} />
      <SelectField label="Anchor" at="f" value="bottom" options={[['bottom', 'Bottom left'], ['top', 'Top left']]} onChange={nothing} />
      <PairingField label="Pairing" at="g" value={pair} onChange={setPair} />
      <ColorField label="Field" at="h" value={field ?? '#000000'} onChange={setField} />
    </Group>
  );
}

const PROBLEMS = {
  base: '',
  issues: [
    { path: 'text', message: 'Too small: expected string to have >=1 characters' },
    { path: 'size', message: 'Too big: expected number to be <=400' },
    { path: 'src', message: 'no PNG or JPEG called "arcade.jpg" in this folder' },
  ],
  warnings: [{ path: 'color', message: 'type #888888 on #777777 has a contrast of 1.3:1, below 4.5:1' }],
};

function Kit() {
  return (
    <main className="kit">
      <h1 className="bright">Studio kit</h1>
      <div className="kit-grid">
        <Sample name="Color">
          <ul className="swatches">
            {Object.entries(tokens.studio.color).map(([name, value]) => (
              <li key={name}>
                <i style={{ background: value }} />
                <span>{name}</span>
                <span className="mono dim">{value}</span>
              </li>
            ))}
          </ul>
        </Sample>

        <div>
          <Sample name="Type">
            <p>12px Archivo for everything that is read</p>
            <p className="bright">Bright for content, values and the current item</p>
            <p className="dim">Dim for labels and anything secondary</p>
            <p className="bright" style={{ fontWeight: 600 }}>
              600 for group titles and the file name
            </p>
            <p className="mono">00:09:12 is 10px Martian Mono: timecode, frames, figures</p>
            <p className="notice-text">Amber for problems and warnings</p>
          </Sample>

          <Sample name="Buttons">
            <p className="row">
              <button className="button">Render MP4</button>
              <button className="button" disabled>
                Render MP4
              </button>
              <button className="text-button">Save</button>
              <button className="text-button" aria-pressed="true">
                Loop
              </button>
              <button className="text-button" disabled>
                Save
              </button>
            </p>
            <p className="row focus-sample">
              <button className="button">Focused</button>
              <button className="text-button">Focused</button>
            </p>
          </Sample>

          <Sample name="Menus">
            <p className="row">
              <MenuBar
                menus={[
                  { label: 'File', entries: [{ label: 'Save', keys: '⌘S', run: nothing }, { label: 'Reload from disk', run: nothing, disabled: true }] },
                  { label: 'View', entries: [{ label: 'Safe area', keys: 'G', checked: true, run: nothing }, 'separator', { label: 'Fit preview', checked: false, run: nothing }] },
                ]}
              />
              <MenuButton label="Add" entries={[{ label: 'Title', run: nothing }, { label: 'List', run: nothing }]} />
            </p>
          </Sample>

          <Sample name="Render progress">
            <div className="render">
              <progress aria-label="Render progress" max={450} value={153} />
              <span className="mono render-count">153 of 450</span>
              <button className="button">Cancel</button>
            </div>
            <div className="render">
              <span className="notice-text render-error">Render failed: could not start ffmpeg: spawn ffmpeg ENOENT</span>
            </div>
          </Sample>

          <Sample name="Notice">
            <div className="notice">
              <span>dc-no-car.json changed on disk after you opened it.</span>
              <button className="text-button">Load the file</button>
              <button className="text-button">Overwrite it</button>
            </div>
          </Sample>
        </div>

        <Sample name="Fields">
          <div className="panel">
            <Fields />
            <IssueContext value={PROBLEMS}>
              <Group title="With problems">
                <TextField label="Line" at="text" multiline value="" onChange={nothing} />
                <NumberField label="Size" at="size" value={900} unit="px" onChange={nothing} />
                <SelectField label="File" at="src" value="arcade.jpg" options={[['arcade.jpg', 'arcade.jpg']]} onChange={nothing} />
                <ColorField label="Type" at="color" value="#888888" onChange={nothing} />
              </Group>
            </IssueContext>
          </div>
        </Sample>

        <div>
          <Sample name="Scenes">
            <div className="panel scenes">
              {[
                ['Two days in D.C., no car', 'Title', false],
                ['Got here before the trains did.', 'Picture', true],
              ].map(([name, kind, on], i) => (
                <button key={i} className="scene" aria-current={on as boolean}>
                  <span className="mono dim">{i + 1}</span>
                  <span className="thumb" style={{ height: 60, background: i ? '#F4B8C0' : '#0E4F38' }} />
                  <span className="scene-name">
                    <span>{name}</span>
                    <span className="dim">{kind}</span>
                  </span>
                  <span className="mono dim">75</span>
                </button>
              ))}
              <button className="scene">
                <span className="mono dim">3</span>
                <span className="thumb" style={{ height: 60 }} />
                <span className="scene-name">
                  <span>Empty title</span>
                  <span className="notice-text">Has a problem</span>
                </span>
                <span className="mono dim" />
              </button>
              <p className="empty">No scenes yet. Use Add to make the first one.</p>
            </div>
          </Sample>

          <Sample name="Timeline">
            <div className="kit-tracks">
              <div className="track">
                <button className="clip scene-clip" aria-current="true" style={{ left: 0, width: 118 }}>
                  <span>Two days in D.C., no car</span>
                </button>
                <button className="clip scene-clip" style={{ left: 119, width: 120 }}>
                  <span>Six miles</span>
                </button>
                <button className="clip scene-clip" style={{ left: 225, width: 130 }}>
                  <i className="overlap" style={{ width: 14 }} />
                  <span>What it cost</span>
                </button>
              </div>
              <div className="track">
                <button className="clip text-clip movable" style={{ left: 20, width: 98 }}>
                  <span>Text</span>
                </button>
                <button className="clip picture-clip" style={{ left: 119, width: 105 }}>
                  <span>capitol.jpg</span>
                </button>
                <button className="clip message-clip movable" aria-current="true" style={{ left: 225, width: 60 }}>
                  <span>it’s like two miles</span>
                </button>
                <i className="drop" style={{ left: 320 }} />
              </div>
              <div className="playhead" style={{ transform: 'translateX(180px)' }}>
                <span className="mono">282</span>
              </div>
            </div>
          </Sample>
        </div>
      </div>
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Kit />);
