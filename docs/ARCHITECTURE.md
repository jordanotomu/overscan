# Architecture

```text
scene.json ─► validate ─► layout ─► frame f ─► SVG ─┬─► resvg ─► RGBA ─► ffmpeg ─► MP4     (workers, Node)
              (zod)       (pure)    (pure)          └─► the page                            (studio, browser)
```

| | |
|---|---|
| `src/core.ts` | everything that runs in both places: schema, validation, layout, timeline, frames |
| `src/scenes/` | one module per scene kind, each a `layoutX` and a `renderX` |
| `src/data/` | reading CSV and JSON, time zones, axis labels |
| `src/text/` | glyph runs, outlines, wrapping, fitting |
| `src/design/` | `tokens.json` and the code that reads it |
| `src/node/`, `src/compile.ts` | fonts, images and scene files from disk |
| `src/render/` | worker pool, rasterizing, photos, frame cache, encoder |
| `src/server/` | HTTP render service and the job queue |
| `src/studio/` | the studio's local server |
| `studio/` | the studio's page: React, built by Vite into `dist/studio-app` |

## A frame is a pure function

`renderFrameSvg(clip, frame)` reads nothing but its arguments. Everything slow or impure happens once, before it: `layoutClip` wraps text, schedules messages and places pictures, and returns plain data. That has three consequences. Any worker can render any frame in any order. The SVG text works as a cache key. And the same function can run in a browser.

## Charts

**Time.** A data file's times become milliseconds since 1970 as it is read, so an hour is an hour on the axis, also when clocks change. Only reading and labelling use a time zone, through `Intl`. A local time that happens twice in autumn is told apart by row order; one that never happens in spring is an error. *Rejected:* a date library, for about 100 lines of code that the page would also have to load.

**Camera.** Each move says where the front of the line is by a given second. Between moves, time, span and position follow a monotone cubic (Fritsch and Butland). It is smooth and can't pass a key and come back, which would show the line running backwards or a number that was never reached. Span is interpolated in logarithms so a zoom feels even. *Rejected:* easing each stretch separately, which stops the camera at every key, and Catmull-Rom splines, which overshoot.

**Captions are pinned to data times.** Layout inverts the camera to find the second at which the line gets there. Changing the pace can't move a caption away from its event. The cost is that captions for a line that has stopped need a `delay`.

**Checks need the data,** so they can't be in the JSON schema. `layoutChart` collects every disagreement between scene and file, and `layoutClip` throws them as validation errors with paths. The command line, the HTTP service and the studio's fields then show them like any other.

**Clearance.** For words inside an area, `lintClip` steps through every frame and compares the line above the words with their top edge. Building a frame's geometry takes a fraction of a millisecond, so this runs on every edit. *Rejected:* drawing text in both colors and clipping it at the line. It is always legible, but text cut by a moving edge is hard to read.

**Many points.** When more than two points fall on a pixel column, only the lowest and highest are drawn, so peaks survive.

## One engine, two places

The studio's preview has to match the export. A second renderer for the browser would drift, so the engine runs there instead. Only four things touch Node: font, image and data files, and hashing. Callers now supply them, through `setFontSource` and the `LayoutHost` passed to `layoutClip`. `test/core.test.ts` walks the import graph from `src/core.ts` and fails if it reaches a `node:` module.

The studio test suite checks parity in two steps for each kind of scene. The preview's DOM must equal the exported SVG, node for node. Then a screenshot at 1080×1920 is compared with resvg's pixels: the largest mean difference measured was 0.54 of 255, for a photo, because Chrome and resvg scale images with different filters. No scene had more than 0.08% of its pixels off by more than 32 levels.

**Rejected:** resvg compiled to WebAssembly in the page. Pixels would match exactly, but every frame would decode and resample photos on the main thread. That took over 50 ms a frame in native resvg, which is already too slow to scrub.

## Text is drawn as outlines

`src/text/shape.ts` turns each line into path data with opentype.js: character map, kerning, tracking, equal-width figures. Both renderers fill the same curves, so letter spacing can't differ, and resvg no longer builds a font database for every frame.

Doing this by hand means it handles only what it knows. Ligatures are skipped, and scripts that need contextual shaping aren't supported. Characters without a glyph are dropped instead of drawn as boxes, and `lintClip` reports them.

**Rejected:** `<text>` elements with bundled fonts, as version 0.1 had. resvg and Chrome use different shapers, and any difference in kerning between them shows up as a line that fits in one and not in the other.

## Fitting type

Type is measured from the top of the capitals to the last baseline, not by line box, so "240px from the top" is where the letters are. `setType` starts at the role's largest size and steps down until nothing overflows and no word is split. Line breaks in the source are kept if that costs at most 30% of the size. Lines are then balanced by minimizing the squared space left over at the same line count, which avoids a last line with one short word.

## Photos

resvg decodes an `<image>` again for every frame and resamples it with a 16-tap bicubic filter. On a moving photo that was nearly all of the frame's cost, and most of it was resampling, so caching the decoded file alone would have saved little.

`src/render/picture.ts` decodes each photo once into a `SharedArrayBuffer` that all workers read. Scenes return their photo separately from the markup under and over it. The worker resamples the photo with the same Mitchell kernel resvg uses, split into a horizontal and a vertical pass, then composites the type on top. Tests hold the result to within 2 levels of resvg's. Photos more than twice as large as any scene needs are halved first, so they don't shimmer.

During a transition, and for images with transparency, the frame goes through resvg whole. That path is slower, but it already handles every transform, and the kernels match, so the switch doesn't show.

**Rejected:** `sharp`. It would probably be faster, but it adds a second native dependency to save milliseconds in a pipeline that x264 already limits.

## Workers, ordering and memory

Frames go to a fixed pool of worker threads in chunks of two. `orderedMap` hands them to ffmpeg in order and keeps a bounded window outstanding, counting results that are finished but not written. When ffmpeg is slower than the workers, the workers wait. A frame identical to the one before it is sent as a marker instead of 8 MB of pixels, so a held title is drawn once per chunk at most.

## Frame cache

Entries are keyed by a hash of the SVG, the font and image bytes, the size and a version number, so editing one scene re-renders only that scene's frames. Reading an entry updates its modification time. During and after a render, the least recently used entries are deleted once the directory passes 2 GiB (`--cache-max-mb`).

## Time in scenes

Scene files store seconds because people think in seconds. Layout rounds every duration to whole frames at the clip's rate, so cuts land on frames and rounding never accumulates. The studio shows frames and stores seconds to three decimals, which is enough to recover the frame at any rate up to 120.

## The studio

**Two stores.** The document, history and selection live in one; the playhead lives in its own. The playhead can move 144 times a second, and only the preview, the timecode and the playhead line listen to it. The scene list, inspector and tracks don't re-render while you scrub across a scene.

**Keeping photos on screen.** `FrameView` patches the existing SVG instead of replacing it and reuses one `<image>` element per file. A new element can paint one blank frame while its file loads, which would flash on a cut to a photo.

**Invalid documents.** The document is always what you typed. Each edit runs the engine's validation and layout; if that fails, the messages go to the fields by path and the preview keeps the last clip that worked. The server validates again before it writes.

**Saving.** The server hashes the file. A save names the revision it started from and gets a 409 if the file has changed since. Writes and renders go to a temporary file and are renamed into place.

**Security.** Any web page can send requests to localhost, and this server can write files. It binds to 127.0.0.1 with no option to change that, rejects unknown `Host` names (DNS rebinding), requires writes to come from its own origin as JSON, resolves symlinks before checking that an image is inside the folder, and can write only the open scene file and its MP4.
