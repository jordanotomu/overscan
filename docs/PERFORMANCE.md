# Speed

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
