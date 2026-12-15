# Scene files
## Scene files

A clip is a list of scenes. Point `$schema` at [`schema/clip.schema.json`](../schema/clip.schema.json) and your editor will complete the fields.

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

![Twelve pairings: green and pink, ink and white, oxblood and sky, brown and mint, blue and lemon, navy and tangerine, each both ways round](pairings.jpg)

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
