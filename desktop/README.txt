See YTDForge-User-Guide.md for the complete updated guide.

YTDForge 1.1.0 Desktop | ForgeAF
Build because we love it. Share because it's useful.
==================================================

START
See DESKTOP_SETUP.txt for launch, native folder access, and installer builds.

WORKFLOW
Paste one or more HTTP(S) URLs, add them to the draft queue, choose settings,
and Start queue. Download URL now submits the input directly. For playlists
or channels, use Expand playlist / channel: up to 500 flat entries per
request, deduplicated against the draft queue. Inspect formats checks metadata
for a single URL. Individual submissions intentionally download single
items; expand playlists first. Use only material you have permission to save.

Activity is controlled by the local desktop backend. Close App waits for
active jobs to finish or be stopped. The queue is held on restart; Resume
starts waiting jobs. Pause prevents new jobs from starting; active jobs
finish. Stop active cancels all active jobs AND holds waiting jobs, while
Cancel waiting cancels pending jobs. Retry requeues a failed, cancelled or
interrupted item with its original settings. Resume if the queue is paused.
Partial files are kept and yt-dlp attempts to continue them on retry.
Each item has its own progress, speed, ETA and complete log. Progress is
per current download stream or postprocessing stage, not total file size.
A download is only marked completed when yt-dlp exits successfully.

FILES & SETTINGS
Output paths can be relative to the writable desktop data root or chosen via the native Browse button. Per-video folders now
include an ID suffix to reduce collisions; turn this option off to save
directly to the selected output directory. Filename templates cannot
contain path separators. The application preserves existing files and uses
yt-dlp's no-overwrite/continue behavior. The Format menu determines stream handling. Normal video formats
automatically combine separate audio/video tracks using FFmpeg when needed
for the requested quality. If FFmpeg is missing, a matching pre-combined
format is requested and a warning is logged; available quality may be
lower. Video + audio (separate files) and video-only remain explicit
format options. MP3 conversion needs FFmpeg; selected thumbnail/metadata
embedding is skipped with a warning when FFmpeg is missing. Best audio
preserves the original format or extracts audio losslessly with FFmpeg.
Compatible mode requests H.264/AAC when FFmpeg is available. The 1080p
and 720p modes cap requested resolution. Metadata and thumbnail embedding
and MP3 conversion require FFmpeg. Subtitle option requests English
subtitles when available.
Browser cookie support is optional. For cookies.txt, enter its absolute
local file path. Cookie contents are never stored by YTDForge, but jobs
retain the cookie source/path and media URL locally for retry. Logs and
diagnostic data may contain sensitive local paths and URLs; review before
sharing. Use matching browser profiles and ensure you have permission.

Advanced flags (allowlist; values may be quoted):
--embed-thumbnail --add-metadata --embed-metadata --write-thumbnail
--write-description --write-info-json --write-subs --write-auto-subs
--embed-subs --no-mtime --no-overwrites --no-continue --restrict-filenames
--windows-filenames --no-part --write-all-thumbnails
--sub-langs VALUE --sub-format VALUE --limit-rate VALUE --retries VALUE
--fragment-retries VALUE --sleep-interval VALUE --max-sleep-interval VALUE
--audio-quality VALUE --concurrent-fragments VALUE
Arbitrary commands, config loading, proxy/URL injection, and output
overrides are intentionally not permitted through the UI.

MEDIA TOOLS
Click Merge download folder in Activity. YTDForge loads completed videos
from the current download destination in original submission order, not
alphabetical or completion order. Review the prefilled selection and
click Merge video files. Automatic mode uses FFmpeg concat stream copy
when streams and output container are compatible, otherwise normalizes
and re-encodes. Choose Fast to forbid re-encoding or Compatibility to
force it. The new Merged-*.mp4 defaults to the same download folder.
Originals, earlier merged outputs and other files not matched to download
jobs are kept separate. Pending downloads must finish before loading the
folder. Missing/ambiguous files are flagged rather than guessed.
Combining tracks within a single normal download is automatic and independent of folder merging.
Manual file selection/reordering and other FFmpeg operations remain in
Media Tools.
 See MEDIA_TOOLS.txt.

DIAGNOSTICS
The Diagnostics panel displays the active application version, downloader,
runtime, FFmpeg and platform. Update managed tools checks the official
tool releases; Refresh checks detects newly installed system tools.
Updating is blocked while downloads or metadata queries are active. It
holds the queue until Resume. Close app stops the server only when idle.
Application and launcher logs: logs/
Complete download logs: jobs/<job ID>/job.log
Persistent queue/history: data/queue.json
Desktop listens on loopback only and uses a per-instance request token. Use the separate Web edition for network service.
For support, save diagnostics and the relevant job log, after redacting
private URL/cookie/path information.

PORTABLE DATA AND UPGRADES
Desktop source launches use the application folder itself as the data
root; portable executables use the directory containing the executable.
Downloads and manual Media Tools results default to downloads/ and
media-output/ in that root. Settings, queue, tools, logs and Electron
profile/cache also stay there. The optional installed build retains a
per-user writable root. Diagnostics identifies the actual storage root.
Extract each new release into a new writable directory. Preview 3 used
AppData (Windows) or the user configuration directory (Linux). Preview 6
leaves those files untouched; copy old media into the new folder if
desired. See DESKTOP_SETUP.txt for details.

TESTING
node --test tests/*.test.js runs offline tests using a simulated downloader
and does not download any external media.

DOCUMENTATION
Use the Documentation button in the application header to open the offline manual.
The 27-page manual opens with an illustrated Quick Start (pages 3-6),
and includes field-by-field examples (pages 18-27),
all permitted advanced flags, and recipes for every Media Tools operation.
Browse clickable sections, search, switch to selectable text, zoom or download the PDF.
The printable PDF is also in public/manual/YTDForge-User-Manual.pdf.
