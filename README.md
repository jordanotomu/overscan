# clipforge

Write a video as a text file. Get a vertical MP4.

![The studio: scene list, preview, settings and timeline](docs/studio.png)

## Try it

You need Node 24 or newer and ffmpeg.

```sh
git clone https://github.com/jordanotomu/clipforge && cd clipforge
npm install && npm run build
node dist/cli.js studio examples/dc-no-car.json
```

Open http://127.0.0.1:4400, change something, and press **Render MP4**.

## How it works

- **A video is a JSON file** listing scenes: titles, photos, chats and lists.
- **The studio previews with the same code that exports**, and a test compares the two.
- **Frames render in parallel** and are cached, so a small edit doesn't redraw the whole video.
- **Mistakes are named.** A bad value points to the exact field.

## Docs

- [Scene files](docs/SCENES.md)
- [The studio](docs/STUDIO.md)
- [Command line](docs/CLI.md)
- [Architecture](docs/ARCHITECTURE.md) and [design](docs/DESIGN.md)
- [Speed](docs/PERFORMANCE.md) and [limits](docs/LIMITS.md)

[MIT](LICENSE). Text in the examples is made up; the photos are mine.
