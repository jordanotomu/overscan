# Command line

```text
overscan render <scene.json> -o <out.mp4> [--fps 30] [--workers N] [--preview out.gif]
                 [--cache-dir DIR | --no-cache] [--cache-max-mb 2048] [--crf 18] [--preset medium]
overscan studio <scene.json> [--port 4400]
overscan validate <scene.json>                        # errors, then warnings
overscan still <scene.json> --at <seconds> -o f.png
overscan serve [--port 8787] [--concurrency 1] [--workers N] [--assets DIR]
```

Errors name the exact field. Warnings cover things that are valid but probably wrong: characters the fonts can't draw (emoji, mostly), contrast below 4.5:1, text that doesn't fit, captions too short to read or touching the line, and a chart with no source.

```text
$ overscan validate broken.json
error: Invalid scene:
  - scenes[0].camera[1].time: outside the data, which runs from 2021-02-12T00:30-06:00 to 2021-02-19T23:30-06:00
```
