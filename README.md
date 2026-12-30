# Tidelamp

Sleep and study sessions with a spoken guide, for someone who wants to wind down or work in blocks on their phone. It installs from the browser, works offline and has no account. Settings and ratings stay on the device.

**Open it:** https://yonghwa11701-hash.github.io/tidelamp/

On iPhone, open the link in Safari, tap Share, then Add to Home Screen. It needs iOS 15.4 or later. On iOS 26, update to 26.2 or later.

## Sessions
- **Unwind** (10 or 20 min): guided relaxation, then a gentle return.
- **Drift off** (30 or 45 min): guidance that fades to silence.
- **Short block** (25 + 5 min) and **Long block** (50 + 10 min): study, then a break. Repeat up to four times.

Each session has three wordings that take turns. Choose sea, rain or brown noise, all made on the device, and a breathing pace or none.

## Evidence and limits
[EVIDENCE.md](EVIDENCE.md) lists what the research supports and what it doesn't. Tidelamp is not a medical device and has not been tested in a study. Playback with the screen locked has not yet been confirmed on a physical iPhone.

## Development
There is no build step. Serve the folder with `python3 -m http.server`. Run the tests with `node test.js` (needs ffmpeg). `browser-test.js` checks the app itself in Chrome or WebKit (needs Playwright). After changing a spoken line, run `make_voice.py`. After changing any file, raise `VERSION` in `sw.js`.
