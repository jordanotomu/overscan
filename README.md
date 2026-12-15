# overscan

Turn real data into a short vertical video.

<img src="docs/blackout.gif" width="300" alt="Electricity use in Texas, February 2021. The line climbs to a record on Sunday evening, then drops by more than a third within a day and stays down for days.">

Give it a CSV, say where the camera goes and when each caption appears, and it makes an MP4.

## Try it

You need Node 24 or newer and ffmpeg.

```sh
git clone https://github.com/jordanotomu/overscan && cd overscan
npm install && npm run build
node dist/cli.js studio examples/blackout.json
```

Open http://127.0.0.1:4400. Drag a caption or a camera move on the timeline, then press **Render MP4**.

## What it does

- **Captions are pinned to the data.** Change the pace and each one still appears at its moment.
- **It keeps charts honest.** Plots start at zero, and gaps in the data stay gaps.
- **It checks your timing.** You get a warning if a caption is too short to read or touches the line.
- **The preview is the export.** Both run the same code, and a test compares them.

## Examples

- [The 2021 Texas blackout](examples/out/blackout.mp4), shown above
- [The 2024 solar eclipse](examples/out/eclipse.mp4), as seen by solar farms

Both use public data from ERCOT, the Texas grid operator. [Every caption has a source](examples/README.md).

## Docs

- [Scene files](docs/SCENES.md): every setting
- [The studio](docs/STUDIO.md) and the [command line](docs/CLI.md)
- [Architecture](docs/ARCHITECTURE.md) and [design](docs/DESIGN.md)
- [Speed](docs/PERFORMANCE.md) and [limits](docs/LIMITS.md)

[MIT](LICENSE)
