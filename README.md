# clipforge

A short-form video engine and a local editor for it. Describe scenes in JSON or TypeScript, get a vertical 1080×1920 MP4.

<p align="center"><img src="docs/demo.gif" alt="A 15-second clip: a title, two photos, a chat and a list of costs, joined by hard cuts" width="288"></p>

That is [`examples/dc-no-car.json`](examples/dc-no-car.json), 54 lines of JSON ([MP4](examples/out/dc-no-car.mp4)).

![A title, a full-bleed photo, a chat, a windowed photo and a list](docs/stills-dc-no-car.jpg)

![Stills from the other two examples: last-train.json and attempt-five.json](docs/stills-more.jpg)

The photos are mine. The words, names, prices, times and distances in the examples are sample content.

## Quickstart

You need **Node 24 or newer** and **ffmpeg** with libx264 on your `PATH`.

```sh
git clone https://github.com/jordanotomu/clipforge && cd clipforge
npm install
npm run build

node dist/cli.js render examples/dc-no-car.json -o out.mp4
node dist/cli.js studio examples/dc-no-car.json     # then open http://127.0.0.1:4400
```

`npm link` puts a `clipforge` command on your `PATH`.

## The studio

![The studio: scene list, preview, inspector and timeline](docs/studio.png)

`clipforge studio clip.json` edits one scene file in the browser. If the file doesn't exist, the first save creates it.

- The preview isn't a lookalike. The page runs the engine's own layout and frame code and shows the SVG that an export rasterizes. A test compares the two for every kind of scene.
- Drag on the timeline to scrub, trim a scene, reorder scenes, or move a message or caption in time.
- A problem shows on the field that caused it. Until it is fixed, the preview keeps the last good version and saving is off.
- **Render MP4** saves first, then renders the saved file to an MP4 beside it with the same code as `clipforge render`. Cancelling keeps the previous MP4.
- If the file changes on disk while you have unsaved edits, the studio asks before overwriting it.
- Pictures come from the scene file's folder. Put PNG or JPEG files there and they appear in the File menu of a picture scene.

| keys | |
|---|---|
| Space | play or pause |
| J, K, L | backwards, stop, forwards; press again to double the speed |
| ← → | one frame; with Shift, ten |
| ↑ ↓ | previous or next scene; with Alt, move the scene |
| [ ] | make the scene a frame shorter or longer |
| ⌘Z, ⇧⌘Z, ⌘S, ⌘D | undo, redo, save, duplicate |

Windows narrower than 900px show the preview, the transport and the scene list, without editing.

The server listens on 127.0.0.1 only, serves images only from the scene file's folder, and refuses writes from any other origin.

## Command line

```text
clipforge render <scene.json> -o <out.mp4> [--fps 30] [--workers N] [--preview out.gif]
                 [--cache-dir DIR | --no-cache] [--cache-max-mb 2048] [--crf 18] [--preset medium]
clipforge studio <scene.json> [--port 4400]
clipforge validate <scene.json>                        # errors, then warnings
clipforge still <scene.json> --at <seconds> -o f.png
clipforge serve [--port 8787] [--concurrency 1] [--workers N] [--assets DIR]
```

Errors name the exact field. Warnings cover things that are valid but probably wrong: characters the fonts can't draw (emoji, mostly), contrast below 4.5:1, text that doesn't fit, and messages that land after their scene ends.

```text
$ clipforge validate broken.json
error: Invalid scene in broken.json:
  - scenes[0].contact.name: Too small: expected string to have >=1 characters
  - scenes[0].messages[0].from: Invalid option: expected one of "me"|"them"
```

## Scene files

A clip is a list of scenes. Point `$schema` at [`schema/clip.schema.json`](schema/clip.schema.json) and your editor will complete the fields.

```json
{
  "$schema": "./schema/clip.schema.json",
  "fps": 30,
  "scenes": [
    { "type": "title", "duration": 2, "text": "Two\ndays in\nD.C.,\nno car", "enter": "mask" },
    { "type": "image", "duration": 2.5, "src": "assets/arcade.jpg", "caption": { "text": "Got here before the trains did." } },
    {
      "type": "chat",
      "contact": { "name": "Maya" },
      "me": "Jordan",
      "messages": [
        { "from": "them", "text": "you’re walking the whole thing?" },
        { "from": "me", "text": "it’s like two miles" }
      ]
    },
    { "type": "list", "duration": 3, "title": "What it cost", "rows": [{ "label": "Metro, 2 days", "value": "$26" }] }
  ]
}
```

**The document** takes `width` (1080), `height` (1920), `fps` (30), `background` (shown behind transitions) and `scenes`. Sizes are in pixels at 1080 wide and scale with the frame.

**Every scene** takes:

| field | default | |
|---|---|---|
| `duration` | required | seconds, rounded to whole frames; `"auto"` by default for chat |
| `palette` | `green-pink` | one of the pairings below, written field-type |
| `field`, `color` | from the palette | override either color |
| `transition` | none, a hard cut | `{ type, duration, easing }` where type is `fade`, `slide-left`, `slide-up`, `wipe` or `zoom` |
| `easing` | `easeOutCubic` | shapes moves inside the scene: a name or `cubic-bezier(x1, y1, x2, y2)` |

![Twelve pairings: green and pink, ink and white, oxblood and sky, brown and mint, blue and lemon, navy and tangerine, each both ways round](docs/pairings.jpg)

### title

| field | default | |
|---|---|---|
| `text` | required | line breaks are kept; type shrinks before it splits a word |
| `anchor` | `bottom` | `top` or `bottom` margin |
| `size` | 270 | largest size in px |
| `note` | none | a smaller line at the opposite margin |
| `enter` | `cut` | `mask` slides the type up from behind a five-frame mask |

### image

| field | default | |
|---|---|---|
| `src` | required | PNG or JPEG, relative to the scene file |
| `window` | `full` | `{ edge: "top" \| "bottom", size: 0.6 }` fills that share of the frame and leaves a field beside it |
| `kenBurns` | still | `{ from: { scale, x, y }, to: { scale, x, y } }`; scale 1 just covers the window |
| `dim` | 0 | darkens the photo behind a caption |
| `caption` | none | `{ text, position, size, style, color, delay, enter }`; display type on a field, text type on a full photo |

### chat

| field | default | |
|---|---|---|
| `contact`, `me` | required, `Me` | `{ name }` and your own name |
| `messages` | required | `{ from, text, delay, typing, receipt, name }` or `{ timestamp, delay }` |
| `skin` | `blocks` | `blocks` stacks full-width speaker blocks; `phone` draws a messaging screen with typing and a composer |
| `startDelay`, `hold` | 0.4, 1.5 | seconds before the first message and after the last |
| `theme`, `colors` | `light` | the phone skin's ground; overrides for single colors |

Without a `delay`, a message waits about as long as the previous one takes to read.

### list

| field | default | |
|---|---|---|
| `rows` | required | 1 to 12 of `{ label, value }`; values align right in equal-width figures |
| `title`, `size` | none, 216 | |
| `reveal`, `interval` | `all`, 0.4 | `rows` shows one more row every `interval` seconds |
| `enter` | `cut` | or `mask` |

### caption

The centered text card from version 0.1. It stays so that older files keep working; use `title` for new ones.

## From code

```ts
import { clip, render } from 'clipforge';

const doc = clip({ fps: 30 })
  .title('The last train is at 12:04', { duration: 1.8, palette: 'oxblood-sky' })
  .chat({ name: 'Priya' }, (c) => c.them('where are you').me('paying'), { me: 'Sam', palette: 'oxblood-sky' })
  .list([['Ask for the bill', '11:15'], ['Actually stand up', '11:30']], { duration: 3, title: 'Next time' });

const stats = await render(doc.toJSON(), 'out.mp4');
```

There is also an HTTP render service, `clipforge serve`, with a queue, progress and cancellation:

```sh
curl -X POST localhost:8787/render -H 'content-type: application/json' -d @clip.json   # 202, { id, links }
curl localhost:8787/jobs/<id>                # progress
curl -o out.mp4 localhost:8787/jobs/<id>/output
curl -X DELETE localhost:8787/jobs/<id>      # cancel
```

## Speed

Apple M4 Pro (12 cores), Node 26.13. Other work was running on the machine, so treat these as a floor.

`npm run bench`: the 450-frame D.C. clip, best of 3, cache off.

| workers | render only (fps) | render + encode (fps) |
|--------:|------------------:|----------------------:|
| 1 | 116.8 | 98.8 |
| 2 | 220.4 | 157.4 |
| 4 | 370.3 | 187.9 |
| 6 | 467.8 | 158.8 |
| 8 | 462.3 | 183.6 |
| 10 | 514.5 | 185.6 |

- libx264 is the limit from about 4 workers on, at roughly six times real time.
- With every frame cached, the same clip takes 203.6 fps with encoding and 1130.6 fps without.
- Photos are decoded once and resampled from shared memory. In the same script, on one busy thread, a photo frame takes 44.0 ms that way and 92.9 ms through resvg.

`npm run bench:scrub`: the playhead dragged back and forth across the clip for 6 seconds, in Chrome.

| | previews per second | longest gap |
|---|---:|---:|
| headless, 60 Hz | 59.8 | 33.4 ms |
| on a 144 Hz display (`-- --headed`) | 143.3 | 27.8 ms |

## Development

```sh
npm test               # engine and server, vitest
npm run test:studio    # studio in Chrome, Playwright; needs `npm run build` first
npm run lint
npm run typecheck
npm run schema         # regenerate schema/clip.schema.json
npm run docs:media     # regenerate every picture on this page
npm run studio:dev     # studio with hot reload; run `clipforge studio` beside it
```

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explains how it works and what was tried. [`docs/DESIGN.md`](docs/DESIGN.md) covers the look of the videos and the studio.

## Limits

- No audio.
- Latin, Latin Extended and Vietnamese text only. Emoji and other scripts are left out of the picture, with a warning.
- Photos keep their own resolution. The two example photos are 576 and 768 px wide, so they look soft at 1080.
- The studio can't import pictures from elsewhere, and it edits one file at a time.

## License

MIT © Jordan Otomu. See [LICENSE](LICENSE). The photos in `examples/assets` are © Jordan Otomu and are included to run the examples.

[Archivo](https://github.com/Omnibus-Type/Archivo) and [Martian Mono](https://github.com/evilmartians/mono) are under the SIL Open Font License 1.1; the licenses are in [`assets/fonts`](assets/fonts/OFL-Archivo.txt) and [`studio/public/licenses`](studio/public/licenses).
