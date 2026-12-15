# Scene files

A video is a JSON file with a list of scenes. Most need one scene: a chart. Point `$schema` at [`schema/clip.schema.json`](../schema/clip.schema.json) and your editor will complete the fields.

```json
{
  "$schema": "./schema/clip.schema.json",
  "scenes": [
    {
      "type": "chart",
      "duration": 8,
      "data": "data/blackout-2021.csv",
      "timeZone": "America/Chicago",
      "title": "Electricity use in Texas",
      "source": "ERCOT",
      "unit": "GW",
      "camera": [
        { "at": 0, "time": "2021-02-14T12:00", "span": 20 },
        { "at": 5, "time": "2021-02-15T06:00", "span": 20 },
        { "at": 6.5, "time": "2021-02-18T00:00", "span": 120, "head": 1 }
      ],
      "captions": [
        { "time": "2021-02-15T01:20", "text": "The grid operator starts cutting power.", "hold": 2.5 }
      ]
    }
  ]
}
```

Jump to: [chart](#chart), [title](#title), [image](#image), [chat](#chat), [list](#list), [from code](#from-code).

## Settings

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

### chart

Two full examples are in [`examples/`](../examples).

**Data**

| field | default | |
|---|---|---|
| `data` | required | CSV with a header, or JSON: `[[time, value], …]` or a list of objects. Relative to the scene file |
| `x`, `y` | first and second column | column names |
| `timeZone` | `UTC` | name like `America/Chicago`, for times without an offset and for every label |

Times look like `2021`, `2021-02`, `2021-02-14`, `2021-02-14T19:30` or `2021-02-14T19:30-06:00`. JSON may also use seconds or milliseconds since 1970. Rows have to be in time order. Leave a value empty, or write `NA`, where there is none. In a CSV, lines starting with `#` are notes; use them to say where the file came from.

**Camera**: a list of moves. The line draws itself up to the front, and the front follows these.

| field | default | |
|---|---|---|
| `at` | required | seconds into the scene |
| `time` | required | the data time the front has reached by then |
| `span` | required | hours of data across the frame |
| `head` | 0.72 | where the front stands; 1 is the right edge |

Moves run smoothly from one to the next and never backwards. Two moves with the same `time` make a pause. A last move with a long `span` and `head` at 1 pulls back to show everything.

**Captions**

| field | default | |
|---|---|---|
| `time` | required | appears when the front gets to this data time |
| `text` | required | |
| `hold` | until the next one | seconds on screen |
| `delay` | 0 | seconds to wait after `time`, for several captions where the line has stopped |
| `style` | `text` | `display` is large and replaces the number |

**Looks**

| field | default | |
|---|---|---|
| `title`, `source`, `unit` | none | what the number is, who published it, and its unit |
| `layout` | `above` | `above` puts the words over the plot and works for any data; `inside` sets them in the filled area, which has to stay tall enough |
| `mark` | `area` | or `line` |
| `min`, `max` | 0, just above the data | the ends of the scale |
| `reference` | none | `{ value, label, from }`: a dotted line, from a data time on |
| `readout`, `decimals` | `true`, 1 | the number at the front of the line |
| `ink` | the type color | words and dot outside the area |

Between two data points the line and the number run straight.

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
import { clip, render } from 'overscan';

const doc = clip({ fps: 30 }).chart('data/blackout-2021.csv', {
  duration: 8,
  timeZone: 'America/Chicago',
  source: 'ERCOT',
  camera: [
    { at: 0, time: '2021-02-14T12:00', span: 20 },
    { at: 7, time: '2021-02-16T12:00', span: 40 },
  ],
});

const stats = await render(doc.toJSON(), 'out.mp4', { baseDir: 'examples' });
```

There is also an HTTP render service, `overscan serve`, with a queue, progress and cancellation:

```sh
curl -X POST localhost:8787/render -H 'content-type: application/json' -d @clip.json   # 202, { id, links }
curl localhost:8787/jobs/<id>                # progress
curl -o out.mp4 localhost:8787/jobs/<id>/output
curl -X DELETE localhost:8787/jobs/<id>      # cancel
```
