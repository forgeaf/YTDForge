# YTDForge

**Video download & media processing studio** — a ForgeAF project.

*Build because we love it. Share because it’s useful.*

YTDForge combines yt-dlp downloading, batch queues, format selection, and FFmpeg-based media processing in an intuitive interface for Windows and Linux.

## Editions

| Edition | Version | Location | Requirements |
| --- | --- | --- | --- |
| Desktop | 1.1.0 | [`desktop/`](desktop/) | Node.js 22+ and npm; Electron installed on first launch |
| Web | 1.0.14 | [`web/`](web/) | Node.js 18+ (22+ recommended) |

These are **source launch packages**, not signed native installers. First launch may download or set up required tools.

## Quick start

1. Download the edition you want from GitHub Releases, or obtain the source tree.
2. Extract into a **writable** folder.
3. On Windows run `start.bat` inside the edition folder. On Linux run `chmod +x start.sh && ./start.sh` there.
4. Paste authorized media URLs, keep the defaults if suitable, and start the queue.
5. For joining, converting, trimming, or audio extraction, open **Media Tools**.

The illustrated [27-page user manual](docs/YTDForge-1.1.0-User-Manual.pdf) has a visual quick start and complete reference.

## Features

- Multi-URL queues, configurable concurrent downloads, pause/resume/stop controls and activity history.
- Video/audio formats, subtitles, metadata, profiles, duplicate-URL protection, and format inspection.
- Installed yt-dlp extractor list and individual URL checks (site support may change).
- FFmpeg Media Tools: merge, convert, trim, remux, extract audio/stills, normalize audio, and batch process.
- Desktop window or local browser interface; Web includes optional authenticated trusted-network mode.
- Portable data, logs, diagnostics, and managed tool checks.

## Network security

The Web edition's network mode is intended for a trusted LAN or encrypted VPN, **not direct public internet exposure**. Read [`web/NETWORK_SETUP.txt`](web/NETWORK_SETUP.txt) before enabling it. Network users share a queue; it is not isolated multi-user hosting.

## Tests

From each edition directory, use `npm test` where supported by its package scripts. The included tests cover core queue, runtime, media, and interface behavior. Passing tests alone does not substitute for clean Windows and Linux release testing.

## Responsible use

Download only content you own or have permission to save. Respect copyright, site terms, access controls and DRM. Supported extractors are not guarantees that individual URLs will work.

## Dependencies and licensing

YTDForge integrates upstream tools including [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org/), [Deno](https://deno.com/), [Node.js](https://nodejs.org/), and [Electron](https://www.electronjs.org/). Their own licenses apply. YTDForge original project code is distributed under the **GNU General Public License version 3 or later (GPL-3.0-or-later)**. See [LICENSE](LICENSE). Third-party dependencies, bundled assets, and upstream tools remain subject to their respective licenses and notices.

## Support

Use GitHub Issues for reproducible bugs and feature suggestions. Remove cookies, private URLs, tokens, personal paths, and other sensitive information from logs before sharing.

ForgeAF: https://forgeaf.org
