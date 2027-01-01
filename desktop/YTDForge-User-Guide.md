# YTDForge — User Guide
**A ForgeAF product · Video Download & Media Processing Studio**  
Web 1.0.14 · Desktop 1.1.0

*Build because we love it. Share because it's useful.*

## 1. Start here

YTDForge provides a queue-based interface for yt-dlp and a separate FFmpeg media workstation. The Web and Desktop editions share the download and processing engine. Desktop opens in a native Electron window; Web opens in a browser and can also be operated in authenticated network mode.

1. Extract the ZIP into a writable folder of its own. Do not extract over an older release. On Windows, double-click **start.bat**. On Linux, open a terminal in the folder and use `chmod +x start.sh && ./start.sh`.
2. Web source requires **Node.js 18 or newer** (22+ recommended). Desktop source release requires **Node.js 22+ and npm**. The desktop launcher installs Electron on first run; Internet access and sufficient storage are needed. These ZIPs are source launch packages, not prebuilt platform installers.
3. Wait for the dependency checks. The launcher prepares missing managed tools automatically — no separate FFmpeg installation is normally required on supported Windows/Linux x64 and ARM64 systems. The initial downloads may be substantial. Subsequent launches reuse working tools.
4. When the dashboard appears, check the tool status at the upper right. Open **Diagnostics** for version checks and logs. If setup fails, the application still opens with available functionality. Use **Repair dependencies** to retry, or **Update managed tools** to update the portable tools.

### Dependency management

- yt-dlp: extractor and downloader. Managed official release binaries are updated from the yt-dlp project.
- JavaScript runtime: the app reuses a supported existing Deno 2.3+ or Node 22+ (including Electron’s Node runtime). If neither is available, it downloads managed Deno from its official release project, verifies its SHA-256 checksum, and validates its version before installation. Windows PowerShell checksum files and standard Unix checksums are supported. Diagnostics shows the selected runtime, source, version and path. Use Update managed tools to refresh an actively used managed Deno; existing system runtimes are not modified. Optional YTDLP_DENO_PATH and YTDLP_NODE_PATH can specify a compatible executable.
- FFmpeg and FFprobe: processing and stream inspection. Working external FFmpeg/FFprobe are reused; missing tools trigger installation of the paired static GPL FFmpeg 8.1 release-series builds from the build project linked by yt-dlp. The archive is SHA-256 checked against published checksums and both binaries must pass a version check before replacing the existing pair. This is integrity verification, not an independent security certification.
- Tools installed by YTDForge live in `tools/` under the writable application root. Their download sources are the respective upstream projects, not ForgeAF mirrors.
- No elevation or machine-wide PATH edits are performed. The installer uses the operating system's archive tools (PowerShell on Windows; tar/xz and unzip or Python for Deno on Linux). Custom environment paths, if set, take precedence; correct broken overrides manually.
- For unsupported platforms, install appropriate binaries separately and make them accessible to the app. Linux needs suitable native system libraries for Node/Electron. If GitHub access is blocked, use approved existing binaries and refresh Diagnostics, or retry once access returns.
- Source release notes: the Web app adds no npm packages. Desktop uses Electron plus optional packaging tooling from its existing manifest; its npm dependency audit must be run on a connected build host before public release. Never treat suppressed warnings as a security fix.

## 2. Download media

Paste one or more HTTP(S) media URLs in **Media URLs**, one per line. Click **Add to queue** to stage them, or **Download URL now** to submit directly. **Expand playlist / channel** loads up to 500 flat entries; review and remove unwanted entries first. Set the output format and directory, then click **Start queue**. Job order is the submission order even when parallel downloads finish out of order.

### Format choices

| Format | Result |
|---|---|
| Video · best quality | Highest available quality; combines separate video/audio streams automatically when needed |
| Video · compatible H.264 / AAC | Requests widely playable codecs |
| Video · up to 1080p / 720p | Selects streams at or below the chosen height when available |
| Video + audio (separate files) | Keeps the streams separate; no automatic track merge |
| Video-only stream | No audio |
| Audio · MP3 | Converts with FFmpeg |
| Audio · original quality | Retains the available audio quality |

Combining the audio and video tracks of one download is not the same as joining multiple videos. Sequential clip merging is always an explicit Media Tools action. Without FFmpeg, combined formats are used where available; MP3 conversion, media processing and some embedding functions cannot work until FFmpeg is available.

### Supported sites and formats

- Open **Supported sites**. The directory is generated from the installed yt-dlp extractor list, with the installed version and count. Search by extractor name or description; **Refresh list** reloads the directory. A single service may have multiple extractors, and listing does not guarantee every URL works. Official project list: https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md
- Paste a single URL into **Check a media URL** and select **Check URL** for a metadata-only test. Or use the dashboard's **Inspect formats** button. The inspector shows the format ID, container, resolution/FPS, video and audio codecs, size where supplied, and notes. Estimated sizes carry an approximation marker. It does not download the media or change your selected download format.
- Only use content you own or are authorized to save. DRM protection is not bypassed. Logins, regional restrictions and site changes may affect availability.

### Profiles and duplicates

**Profiles** opens built-in download configurations and saved custom profiles. Apply a profile to set its options; choose a name and **Save profile** to save current settings. Delete a custom profile if no longer needed. Custom profiles preserve format, destination/template where local, folder-per-video and embedding/subtitle settings. They do not store credentials, cookie files or arbitrary command flags. Profiles are stored in the local browser or the portable Desktop preferences.

**Skip previously queued or completed URLs in the same format** is enabled by default. Exact/canonical URL comparison covers common YouTube URL variants and common campaign parameters. Existing active, waiting or completed jobs (including cleared history) and duplicates within a submission are skipped. Different requested formats are allowed. Uncheck to intentionally download again. Failed or cancelled jobs can be retried. This is not content hashing, and different URLs on unrelated websites may refer to the same media. Drafts still deduplicate exact URL entries.

### Activity and logs

- Pause queue: stop launching waiting jobs, let active jobs finish.
- Resume: start the saved waiting jobs.
- Stop active: cancel active downloads and hold the remaining queue.
- Cancel waiting: remove waiting jobs from processing.
- Clear finished: hide terminal activity without deleting media, job records or logs. Choose Cleared history and Restore cleared to bring it back.
- Select a job to see its log, save the full log, or open its folder. Downloads are kept under `downloads/` by default. Automatic audio/video merging is part of a single download.

## 3. FFmpeg Media Tools

Click **Media Tools** for the two-column workstation. The left pane contains sources and selected inputs; the right pane contains processing options, output destination, activity and processing log.

### Sources, preview and visual trimming

Browse a folder, optionally include subfolders, and add files; Desktop also offers native file selection. Reorder with the up/down buttons and remove unwanted inputs. Select one input and use **Inspect selected file** for duration, codec, resolution, bitrate and audio details. **Preview / trim** opens a native browser media player for local sources or completed server files. A completed processing job also offers **Preview result**. Playback is limited to the codecs supported by the browser/Electron; convert an unplayable source to compatible MP4 or MP3 first.

For visual trimming, seek to the desired start and click **Mark start**; seek to the end and click **Mark end**. Click **Use trim range** to load the clip and timestamps into Trim video with accurate re-encoding selected. Nothing is processed until you click **Trim video**. For fast stream-copy cuts, disable re-encoding; cuts may align to keyframes rather than exact frames.

### Operations

| Operation | Purpose |
|---|---|
| Merge video files (sequential clips) | Join 2 or more clips in displayed order |
| Combine video + audio tracks | First input is video, second is audio |
| Convert / compress video | Change codec/container, size or resolution |
| Convert / extract audio | Export MP3, M4A, WAV, FLAC, Ogg or Opus |
| Remux container (lossless) | Copy streams into another container where compatible |
| Extract original audio track | Copy the first audio stream into MKA |
| Trim video | Create a new clip in a time range |
| Remove audio | Copy the video without its sound |
| Extract still frame | Save a single PNG or JPG at a chosen time |
| Normalize audio volume | Normalize audio to approximately −16 LUFS and export |

### Join the downloaded folder

From the dashboard, **Merge download folder…** loads previously completed videos in original submission order (not filename or completion order). Review the list; failed, missing or incompatible source entries may require manual adjustment. Choose an output filename/folder and click **Merge video files**. The default merge method is Automatic: compatible streams are joined with the fast, lossless FFmpeg concat workflow, while incompatible streams are normalized and encoded. For strictly lossless speed choose Fast; it fails with incompatible streams instead of switching to encoding. Compatibility re-encodes deliberately and can take much longer, particularly with large files. Original downloads are never overwritten.

### Process a batch of independent files

Select 2–100 distinct source files and an operation that normally takes one input (such as video conversion, audio extraction, normalization, remux, frame extraction or trimming). Set the required options. **Process separately** creates a server-side sequential batch with a unique output filename for each source; it does not concatenate clips or combine tracks. Confirm the batch to start. Each job has its own activity entry and log, and failures are reported separately. For trimming or extracting frames, the same time settings are used for all files.

**Stop batch** cancels waiting batch jobs and stops the current one. Closing the Media Tools dialog does not interrupt the batch; closing the application is blocked while processing. A forced shutdown marks unfinished batch entries interrupted. Select sources and submit a new batch to retry them.

### Presets and further processing

Use **Presets** to apply high-quality MP4, compact 720p, MP3 extraction, normalize WAV or fast lossless join. Save custom presets of the current processing settings. Presets do not include source paths, output names or trim timestamps.

Select the completed activity entry to see the exact output path. Click **Open output folder** (local) or **Save** (network). **Use result as input** selects the result as a new source and chooses a suitable single-file operation. Select another operation if desired, choose a fresh output name and run it. Original files are never overwritten; still images are outputs, not sources for additional media operations.

## 4. Network mode (Web edition)

Read NETWORK_SETUP.txt before enabling this mode. Use start-network.bat or start-network.sh on the server, with the documented authentication and TLS/reverse proxy configuration. Local mode remains loopback-only by default. Avoid exposing the service directly to the public Internet.

The remote browser submits jobs to the server; the server acquires the authorized media and stores it in isolated job folders. Choose Save to this computer after completion, then explicitly click **Save file** to download it to your browser's normal download location. Or select Keep on YTDForge server. Browser permissions control the final client destination. No browser-side Node/FFmpeg installation is required.

Network mode intentionally permits only supported YouTube URLs, not unrestricted website fetching. The supported-site directory reflects that restriction. Advanced flags, server-side cookies, arbitrary server paths, diagnostics and administrative operations are unavailable remotely. Media Tools can process or preview completed server files via opaque file references. Authentication is shared, not a multi-tenant account system. Keep server storage within the documented limits and use trusted clients only; use TLS to protect credentials in transit.

## 5. Portable storage, migration and troubleshooting

- Keep the extracted application in a writable folder. Portable Desktop and Web builds store tools, downloads, job/queue data, caches and logs under the application root. Existing external paths or system tools may be outside it. An installed native package (not supplied here) may instead use the OS application-data directory.
- Manual processing defaults to `media-output/`; the download-folder merge shortcut defaults to the selected download directory. The completed output path is displayed in the Media Tools result area.
- Keep the previous release intact until the new one is validated. To carry media over, copy your downloads/media-output folders or select their paths; preserve old queue history and logs separately. Do not copy node_modules, electron-profile, or cached binaries blindly between versions or platforms.
- If startup appears stalled, wait for setup downloads and inspect the console / `logs/launcher.log` (Web) or `logs/desktop.log` (Desktop). Repair dependencies if checks fail. If no internet is available, use existing verified tools.
- If the local Web port is busy, close the other instance or choose a different port: `PORT=3501 ./start.sh` (Linux), or `set PORT=3501 && start.bat` (Windows Command Prompt).
- If an operation is disabled, read its operation hint; check tool readiness and the required input count. One processing operation or one batch runs at a time.
- If a download fails, inspect the log and use Retry for a failed/cancelled job. Update yt-dlp if an upstream site changes. Clear finished does not delete media or free disk space.
- If merging takes time, check whether the activity reports Compatibility (re-encoding). Inspect the codecs and resolutions of the inputs first if strict stream copy is required.
- If preference changes do not persist, check directory permissions or browser storage settings. Desktop uses the portable preference store.

## 6. Release validation

This is a feature milestone, not a signed native installer or a claim of universal site support. Automated regression tests use mock yt-dlp metadata and local synthetic media, plus actual FFmpeg on Linux when available. Fresh Windows and Linux first-launch smoke testing against live upstream binaries, native Electron playback and dependency audit on the packaging host are required before certifying the Desktop source release for public distribution.

Upstream references: https://github.com/yt-dlp/yt-dlp · https://github.com/denoland/deno · https://github.com/FFmpeg-Builds/FFmpeg-Builds · https://ffmpeg.org/
