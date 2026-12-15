# clipforge

**A programmatic short-form video engine: describe scenes in JSON or TypeScript, get a vertical 1080×1920 MP4.**

<p align="center">
  <img src="docs/demo.gif" alt="clipforge demo: caption card, chat scene, Ken Burns image, word-by-word caption" width="300">
</p>

<p align="center"><img src="docs/frames.jpg" alt="Stills from the three example scenes" width="100%"></p>

The GIF above is a preview of [`examples/showcase.json`](examples/showcase.json), rendered by clipforge itself ([full-quality MP4](examples/out/showcase.mp4)).

- **Declarative scenes:** chat conversations, bold caption cards and Ken Burns image slides, joined by fade, slide, zoom or wipe transitions. Every scene has its own duration and easing.
- **No browser, no canvas:** each frame is an SVG string, rasterized by [resvg](https://github.com/linebender/resvg) and streamed into `ffmpeg` as raw RGBA.
- **Parallel and incremental:** frames render on a `worker_threads` pool and are reassembled in order. A content-addressed cache skips frames that haven't changed since the last render.
- **Deterministic:** bundled fonts, no system font lookup, and fixed number formatting. The same scene gives the same pixels on any machine.
- **Three ways to use it:** a CLI, a typed builder API, and an HTTP render service with a job queue.

## Quickstart

Requirements: **Node 24+** (developed on Node 26) and **ffmpeg** on your `PATH` (built with libx264).

```sh
git clone <this repo> clipforge && cd clipforge
npm install
npm run build

node dist/cli.js render examples/showcase.json -o showcase.mp4 --preview showcase.gif
# [############################] 560/560 frames  172 fps
# wrote showcase.mp4: 560 frames (18.67s) in 3.25s = 172.3 fps [8 workers, cache 0 hit / 461 miss, 99 repeats]
```

`npm link` puts a `clipforge` command on your PATH. While developing you can skip the build: Node runs the TypeScript sources directly (`node src/cli.ts ...`).

### CLI

```text
clipforge render <scene.json> -o <out.mp4> [--fps 30] [--workers N] [--preview out.gif]
                 [--cache-dir DIR | --no-cache] [--crf 18] [--preset medium]
clipforge validate <scene.json>                        # schema + asset + timeline checks
clipforge still <scene.json> --at <seconds> -o f.png   # render one frame, for iterating on a look
clipforge serve [--port 8787] [--concurrency 1] [--workers N] [--assets DIR]
```

Validation errors point at the exact field:

```text
$ clipforge validate broken.json
error: Invalid scene in broken.json:
  - scenes[0].contact.name: Too small: expected string to have >=1 characters
  - scenes[0].messages[0].from: Invalid option: expected one of "me"|"them"
```

## Scene format

A clip is a list of scenes. Scene files can point at [`schema/clip.schema.json`](schema/clip.schema.json) (generated from the zod schema) to get autocomplete in editors.

```json
{
  "$schema": "./schema/clip.schema.json",
  "fps": 30,
  "scenes": [
    { "type": "caption", "duration": 2, "text": "Scenes in. Video out.", "highlight": ["video"] },
    {
      "type": "chat",
      "transition": { "type": "slide-left", "duration": 0.45 },
      "contact": { "name": "Maya Chen", "status": "online" },
      "messages": [
        { "timestamp": "Today 11:08 PM" },
        { "from": "them", "text": "did the render finish??" },
        { "from": "me", "text": "yep", "receipt": "Delivered" }
      ]
    },
    { "type": "image", "duration": 3, "src": "assets/dusk.jpg", "transition": { "type": "fade" } }
  ]
}
```

### Document

| field | default | notes |
|---|---|---|
| `width`, `height` | `1080`, `1920` | even integers; all layout scales with width |
| `fps` | `30` | overridable with `--fps` |
| `background` | `#000000` | shows behind transitions |
| `scenes` | required | 1 to 500 scenes |

### Every scene

| field | default | notes |
|---|---|---|
| `duration` | required (`"auto"` for chat) | seconds |
| `easing` | `easeOutCubic` | shapes the scene's own animation (entrances, pans, scrolling). Names: `linear`, `easeIn/Out/InOut{Quad,Cubic}`, `easeOutQuart`, `easeOutExpo`, `easeInOutSine`, `easeOutBack`, or any `cubic-bezier(x1, y1, x2, y2)` |
| `transition` | none | `{ type, duration = 0.4, easing = easeInOutCubic }` into this scene from the previous one. Types: `fade`, `slide-left`, `slide-up`, `zoom`, `wipe`. The two scenes overlap for `duration` seconds |

### `chat`

A generic messaging-app conversation: a header with avatar, name and status; bubbles that pop in one at a time; a typing indicator before incoming messages; outgoing text typed into the composer; timestamps; read receipts; and eased auto-scroll once the thread fills the screen.

| field | default | notes |
|---|---|---|
| `contact` | required | `{ name, status?, initials?, avatarColor? }` |
| `messages` | required | message `{ from: "me" \| "them", text, delay?, typing?, receipt? }` or timestamp row `{ timestamp, delay? }` |
| `theme` | `light` | `light` or `dark`; override any color with `colors: { outgoing, incoming, background, ... }` |
| `duration` | `auto` | `auto` ends `hold` seconds (default 1.5) after the last message lands |
| `startDelay` | `0.4` | pause before the first item |

Timing is automatic unless you override it. `delay` defaults to a reading-time estimate of the previous message. `typing` defaults to a length-based estimate; set it to `0` to skip the indicator.

### `caption`

Bold text card. With no `size`, the font size is auto-fitted: the largest size where the text fits the safe area without breaking words.

| field | default | notes |
|---|---|---|
| `text` | required | |
| `kicker`, `subtitle` | none | small accent line above, lighter line below |
| `highlight` | `[]` | words drawn in `accent` (case and punctuation insensitive) |
| `animation` | `rise` | `fade`, `rise`, `pop`, or `words` (staggered word-by-word) |
| `background` | indigo gradient | a color or `{ from, to, angle }` |
| `size`, `weight`, `align`, `color`, `accent` | auto, 800, center, white, yellow | |

### `image`

PNG or JPEG, cover-fitted, with a Ken Burns move between two framings.

| field | default | notes |
|---|---|---|
| `src` | required | path relative to the scene file |
| `kenBurns` | 1.0× to 1.15× zoom, centered | `{ from: { scale, x, y }, to: { scale, x, y } }`. `scale` is relative to a cover fit; `x`/`y` is the focal point in 0..1. Edges are never exposed |
| `dim` | `0` | black overlay opacity |
| `caption` | none | `{ text, position: top \| center \| bottom, size, color }` |

### Builder API

The builder produces exactly the document a JSON file would and goes through the same validator.

```ts
import { clip, render } from 'clipforge';

const doc = clip({ fps: 30 })
  .caption('Scenes in. Video out.', { duration: 2.4, highlight: ['video'], animation: 'rise' })
  .chat(
    { name: 'Maya Chen', status: 'online' },
    (c) => c.timestamp('Today 11:08 PM').them('did the render finish??').me('yep', { receipt: 'Delivered' }),
    { transition: 'slide-left' },
  )
  .image('assets/dusk.jpg', { duration: 3, transition: { type: 'fade', duration: 0.5 } });

const stats = await render(doc.toJSON(), 'out.mp4', { baseDir: 'examples', workers: 8 });
console.log(`${stats.frames} frames at ${stats.framesPerSecond.toFixed(0)} fps`);
```

### HTTP render service

```sh
clipforge serve --port 8787 --assets examples
```

```sh
curl -s -X POST localhost:8787/render -H 'content-type: application/json' -d @examples/slideshow.json
# 202 {"id":"3f0c…","status":"running","progress":{"frame":0,"total":324,"percent":0},"links":{"self":"/jobs/3f0c…"}}

curl -s localhost:8787/jobs/3f0c…            # status, progress, stats when done
curl -s -o out.mp4 localhost:8787/jobs/3f0c…/output
curl -s -X DELETE localhost:8787/jobs/3f0c…  # cancel a queued or running job
```

- Invalid scenes get a `400` with the same JSON-path issues the CLI prints. Validation and compilation run before the job is queued.
- The in-memory queue runs `--concurrency` jobs at once (FIFO). Queued jobs report their `queuePosition`.
- Cancelling a running job aborts it: the worker pool is terminated, ffmpeg is killed and the partial file is deleted.
- Image paths must resolve inside `--assets`, so `../../etc/passwd` is rejected.
- Finished jobs are kept up to a limit. The oldest are evicted along with their files.

## Architecture

```text
 scene.json / builder
        │ zod: validate + defaults
        ▼
   compileClip()  ── all I/O and layout up front: image sizes, text wrapping,
        │            chat schedule + scroll events, auto-fit font sizes
        ▼
    timeline       ── scene start/end times, overlapping transitions
        │
        │  frames 0..N split into chunks ──► worker_threads pool
        ▼                                      ┌───────────────────────────────┐
   for each frame (in a worker):               │ renderFrameSvg(clip, f)  pure │
        SVG string ── sha256 ──► cache hit? ───┤   yes: zstd-decompress RGBA   │
                                               │   no:  resvg ─► RGBA ─► cache │
                                               └───────────────────────────────┘
        │  chunks come back out of order
        ▼
   orderedMap()    ── reorder buffer, bounded window (backpressure)
        │
        ▼  raw RGBA over stdin
     ffmpeg        ── libx264, yuv420p, BT.709, +faststart ──► out.mp4 (+ GIF preview)
```

Design notes:

- **Frames are a pure function of `(clip, frameIndex)`.** `compileClip` does every side effect and expensive layout once in the main thread, producing plain data that is structured-cloned to each worker. Workers can then render any frame in any order, and the SVG text works as a cache key.
- **Why SVG + resvg.** SVG is a small, declarative target that's easy to generate and diff. resvg is a fast, dependency-free Rust rasterizer with Node bindings. Together they avoid a headless browser (slow to start, heavy, nondeterministic) and node-canvas (native build pain).
- **Text layout matches the rasterizer.** Wrapping is measured with opentype.js against the same Inter TTFs that resvg renders, and resvg is told never to load system fonts. Numbers in the SVG are rounded to 2 decimals so the markup, and therefore the cache key, is stable.
- **Ordered reassembly with bounded memory.** `orderedMap` keeps at most `window` chunks outstanding, counting results that are finished but not yet written. When ffmpeg is slower than the workers, the workers wait instead of buffering gigabytes of frames.
- **Two kinds of reuse.** The disk cache is keyed by `sha256(cacheVersion | fontDigest | assetDigest | size | svg)`, so editing one scene only re-rasterizes the frames that actually changed. Separately, a frame identical to the one before it in the same chunk (a held chat, a static card) goes back to the main thread as a `null` marker instead of 8 MB of pixels.
- **Crash isolation.** A worker that throws fails only its own task. A worker that dies is replaced, and the pool keeps its size.

### Source layout

```text
src/
  scene/        zod schema, validation (JSON-path errors), builder API
  timeline/     easing (incl. cubic-bezier solver), scene timeline
  text/         font loading, measurement, wrapping, auto-fit text blocks
  scenes/       chat (layout + render), caption, image renderers
  render/       frame composition, rasterize, worker pool, ordered map,
                frame cache, frame worker, ffmpeg encoder, orchestrator
  server/       job queue + node:http service
  compile.ts    asset loading and layout, producing a CompiledClip
  cli.ts        command-line entry point
```

## Performance

Measured on an Apple M4 Pro (12 cores: 8 performance + 4 efficiency) with Node 26.13 and ffmpeg 8.1. The scene is `examples/showcase.json`: 560 frames at 1080×1920, 30 fps, 18.7 s of video. Each number is the best of 3 runs with the cache disabled. Reproduce with `npm run bench`.

| workers | render only (fps) | speedup | render + encode (fps) |
|--------:|------------------:|--------:|----------------------:|
| 1 | 55.6 | 1.00× | 53.0 |
| 2 | 108.4 | 1.95× | 95.1 |
| 4 | 195.3 | 3.51× | 144.9 |
| 6 | 247.5 | 4.45× | 139.1 |
| 8 | 291.4 | 5.24× | 167.6 |
| 10 | 315.9 | 5.68× | 169.6 |

- **Render only** builds the SVG and rasterizes it, then discards the frame. Scaling is near-linear up to 2 workers, then flattens. Per-frame raster time rises from about 20 ms with 1 worker to about 35 ms with 8, which points to shared-cache and memory-bandwidth contention (each frame is an 8 MB pixmap) and to the efficiency cores.
- **Render + encode** is the real pipeline. Beyond about 8 workers, libx264 (`preset medium`) is the bottleneck at around 170 fps, which is 5.6× faster than real time. That's why the default worker count is about two thirds of the cores, leaving the rest to ffmpeg.
- **Warm cache:** re-rendering the unchanged showcase runs at **253 fps** end to end, and **1262 fps** if encoding is skipped (frames are only decompressed). On a cold render, 388 frames were unique and 96 repeats were skipped without being rasterized.
- **Scene mix matters.** The chat-heavy `group-plans.json` renders at 166 fps end to end, but the image-heavy `slideshow.json` only reaches 68–76 fps. resvg decodes the 1600×2400 JPEG again for every frame of a Ken Burns move (see roadmap).
- **Chunking:** switching from 4-frame to 2-frame chunks and widening the reorder window to 2× the workers took 8-worker render-only throughput from 233 to 291 fps, because expensive image frames no longer hold up the window.

## Development

```sh
npm test            # vitest: 96 tests, about 2 s
npm run lint        # eslint, typescript-eslint strict-type-checked
npm run typecheck   # tsc --noEmit (strict, noUncheckedIndexedAccess)
npm run build       # emit dist/
npm run bench       # throughput table above
npm run schema      # regenerate schema/clip.schema.json
npm run examples:assets  # regenerate the procedural example backdrops
```

The test suite covers:

- scene validation (defaults, error paths, every example file)
- easing math, including a brute-force oracle for the cubic-bezier solver
- timeline placement and transition overlap
- text wrapping, and chat bubble layout (width, height, gaps, tails, scroll)
- worker-pool ordering under random delays, crash recovery and close semantics
- cache hits and partial invalidation
- the job queue and HTTP service, including cancellation
- an end-to-end render of a 2-second 1080×1920 clip, checked with `ffprobe` for codec, resolution, frame rate, frame count and duration

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on Ubuntu with ffmpeg from apt.

## Roadmap

- **Audio:** a background track and per-scene sound effects (`-i track.m4a -shortest`), plus beat-synced cuts.
- **Decode images once:** keep decoded pixels per worker, or pre-scale assets at compile time to the largest size the Ken Burns move needs. Today every image frame pays for a full JPEG decode.
- **Text as paths:** shape glyphs once per string and emit `<path>`s instead of `<text>`. This avoids resvg's per-frame font database setup, about 2–3 ms of each frame.
- **Emoji:** bundle an open emoji font (e.g. Noto Color Emoji) and add font fallback.
- **More scene types:** a code/terminal typing scene, a chart scene, and a split-screen layout.
- **Distributed rendering:** the frame range already splits cleanly, so the pool could hand chunks to remote workers.
- **Cache housekeeping:** size-capped LRU eviction for `.clipforge-cache`.
- **Hardware encoding:** an option to use `h264_videotoolbox` / NVENC when available.
- **Live preview:** a watch mode that re-renders changed frames on save.

## License

MIT © Jordan Otomu. See [LICENSE](LICENSE).

The bundled [Inter](https://github.com/rsms/inter) font is © The Inter Project Authors, licensed under the SIL Open Font License 1.1 ([assets/fonts/OFL.txt](assets/fonts/OFL.txt)).
