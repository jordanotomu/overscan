# Design

Two things are designed here: the videos, and the studio that edits them. They share a typeface and nothing else. The videos are loud and flat; the studio is grey and small so the video is the only color on screen.

Every value below lives in [`src/design/tokens.json`](../src/design/tokens.json). The engine imports the `frame`, `colors` and `pairings` parts. The studio's build turns the `studio` part into CSS custom properties. Nothing else defines a color or a size.

# The videos

The data fills the frame, and its motion tells the story. One shape, one number, a few plain sentences, and a last move that pulls back to show all of it.

![Five frames of the blackout video](stills-blackout.jpg)

![Five frames of the eclipse video](stills-eclipse.jpg)

## Charts

| part | type | size at 1080 |
|---|---|---:|
| the number | Archivo 62%, 800, equal-width figures | 280 |
| its unit | 75%, 700 | 92 |
| day and hour | 75%, 600 | 66 |
| captions | 75%, 700 | 76 |
| closing words, in place of the number | 62%, 800 | 150 |
| title, source, axis, dotted line's label | 88%, 500 | 48 |

- **Color means something.** In the blackout, yellow is power that is on. Nothing else is yellow. Words outside the area are white (`ink`).
- **Zero is at the bottom.** A plot that starts elsewhere gets a warning.
- **The space right of the line is empty**, because it hasn't happened yet.
- **Words stay still.** Only the line, the number and the axis move. Captions appear on a frame, without an entrance.
- **Words keep clear.** Everything is inside the margins, and at least 20px from the line when set inside the area. `validate` steps through every frame to check.
- **A caption stays up long enough to read:** 0.6 seconds plus 0.28 a word.
- **The camera never stops dead** and never runs backwards.
- **The source is on screen** from the first frame to the last.

| do | don't |
|---|---|
| "More than a third of the power, gone in a day." | "The day Texas went dark": drama the data doesn't need |
| pin "The grid operator starts cutting power" to 1:20 am, when it did | time captions to the video and let them drift from the data |
| slow down for the fall: six hours of data in nearly five seconds | one speed for the whole chart |
| `"layout": "above"` for solar power, which is zero at night | words inside an area that shrinks under them |

## Color

Two colors per scene: a field, and one color for what is printed on it. Charts may add a third for words. Pairs run both ways round, so a clip can flip between them and still be one thing.

| pairing | field | type | contrast |
|---|---|---|---:|
| green, pink (default) | `#0E4F38` | `#F4B8C0` | 5.7 |
| ink, white | `#141414` | `#F7F7F5` | 17.2 |
| oxblood, sky | `#6A1020` | `#A8D4EC` | 7.8 |
| brown, mint | `#4B2314` | `#A9DDBF` | 8.9 |
| blue, lemon | `#1B3FAB` | `#F4E04D` | 6.7 |
| navy, tangerine | `#14224F` | `#FF8A3C` | 6.5 |

A test keeps every pairing at 4.5:1 or better. Custom colors are allowed; `validate` and the studio warn below that.

## Type

Archivo at three widths.

| role | width, weight | size at 1080 | leading | tracking |
|---|---|---:|---:|---:|
| display: titles | 62%, 800 | 270 | 0.84 | −0.015 em |
| heading: list titles | 62%, 800 | 216 | 0.84 | −0.015 em |
| text: captions, notes | 75%, 600 | 97 | 1.04 | 0 |
| message: chat | 75%, 600 | 90 | 1.08 | 0 |
| row: lists | 75%, 600 | 88 | 1.04 | 0 |
| label: names, times, receipts | 88%, 500 | 48 | 1.2 | 0 |

- Sizes are maximums. Type shrinks before it splits a word.
- Letters align to the margin by their ink, not their advance box, so a 270px T and a 48px name share an edge.
- Leading opens to 1.02 when a line after the first has accented capitals.
- Values in lists use figures of equal width.

## Layout

- Margins at 1080×1920: 54px at the sides, 240px at the top and bottom, where apps draw their own controls.
- Type hangs from the top margin by its capitals or stands on the bottom margin by its baseline. It is never centered.
- A photo fills the frame, or fills a band at one edge and leaves a field for the type.
- Rules are 5px, in the type color. Corners are square. No boxes behind captions, outlines, shadows or gradients.

## Motion

- Scenes cut. Transitions exist and are off by default.
- Type is there on the cut, or slides up from behind a mask in five frames, each line one frame after the last. It never fades, scales or overshoots.
- Photos hold still unless the scene asks for a move. A slow move at constant speed, about 8% over two and a half seconds, is enough.
- Chat blocks and list rows land on a frame. A full chat moves up in five frames to make room.

## Do and don't, for titles and photos

| do | don't |
|---|---|
| `"The week\nthe power\nwent out"`: break lines where you'd pause | a title of 70 characters; it fits, at half the size |
| flip `green-pink` to `pink-green` between scenes | a different pairing for every scene |
| `"window": { "edge": "bottom", "size": 0.61 }` when the photo is busy | display type across the middle of a busy photo |
| write it the way you'd text it: "ok I checked. it’s six" | write a slogan |
| `"dim": 0.3` under a caption on a bright photo | a box behind the caption |

The `caption` scene and the `zoom` and `fade` transitions break some of these rules. They are there for files from version 0.1.

# The studio

A cutting room: dense, neutral, quiet. It should look like a tool someone uses all day.

![The studio](studio.png)

## Color

| token | value | |
|---|---|---|
| `panel` | `#2A2A2A` | bars, lists, inspector |
| `well` | `#1C1C1C` | preview ground, fields, lines inside panels |
| `seam` | `#111111` | 1px gaps between panes |
| `track` | `#232323` | timeline tracks |
| `hover`, `open`, `selected` | `#343434` `#323232` `#3C3C3C` | |
| `bright`, `text`, `dim` | `#F7F7F5` `#D6D6D6` `#A0A0A0` | content, controls, labels |
| `outline` | `#F7F7F5` | selection and focus |
| `playhead` | `#D92A17` | the playhead and nothing else |
| `notice` | `#E8BC4A` | problems and warnings |
| `clip-scene`, `-text`, `-camera`, `-picture`, `-message` | `#A8A8A4` `#A39368` `#7FA39B` `#7C93AB` `#A3869B` | timeline bars, by what they hold |

Red means "you are here", so errors are amber.

## Type and density

12px Archivo for everything that is read. 10px Martian Mono for timecode, frame counts and figures, where digits have to line up and not jitter. 600 weight marks the file name, group titles and the main button. Sentence case throughout.

Rows are 24px, fields 20px, timeline tracks 30px, panel padding 10px. Panes meet at 1px seams. No cards, no radius, no shadows.

## Components

`/kit.html` on a running studio shows each one in each state.

- **Text button.** Plain text with a 24px target; a flat ground on hover. Used for every command except one.
- **Button.** Light and solid. There is one on screen: Render MP4, or Cancel while it runs.
- **Field.** Label on the left, value on the right. A placeholder is the value the engine will use, such as the size it fitted. Numbers step with the arrow keys; Shift steps by ten.
- **Pairing.** Swatches drawn as small title cards, with the type color where the last line of a title would be.
- **Problem.** Amber outline on the field, the message under it in the field's own unit ("Can’t be more than 90", next to a %), and a count in the top bar that leads to it.
- **Timeline bar.** The selected scene turns white. The outline marks the one thing the inspector is editing: the scene, or a message, caption or camera move inside it. Other text and picture bars follow their scene and are never outlined. Tracks the clip has no use for are left out. A cut corner shows where a transition overlaps.

## States

- **Empty:** "No scenes yet. Use Add to make the first one."
- **Loading:** one line of text. Nothing animates in.
- **Invalid:** the preview keeps the last good version and says so.
- **Rendering:** a 4px bar, frames done of total, Cancel. Afterwards, a link to the file.
- **Conflict:** an amber bar with the two choices, "Load the file" and "Overwrite it".
- **No server:** what happened, what to check, "Try again".

## Small windows

Below 900px the inspector and timeline go away and a slider replaces the ruler. Controls grow to 32 to 44px for touch. It is for watching a clip and picking a scene, not for editing.

## Accessibility

- Text is at least 4.5:1 on its ground, disabled controls excepted. Tests run axe on every inspector, an open menu, a field with a problem, the kit and the narrow layout, and allow no serious or critical violation.
- Everything in the inspector, lists and menus works from the keyboard, with a visible 1 or 2px outline. The timeline's drags have keys too: `[` and `]` trim, Alt with arrows reorders, and the frame of a camera move, the time of a caption and the wait of a message are fields.
- Problems are text tied to their field with `aria-describedby`, never color alone.
- There are no interface animations to reduce.

## Do and don't

| do | don't |
|---|---|
| "Picture", "Arrives", "Waits" | "Media asset", "Entrance animation", "Delay offset" |
| "1 problem" that takes you to the field | a toast that says saving failed |
| dim labels, bright values | bold labels |
| color only in the preview, thumbnails, swatches and bars | an accent color for the interface |
