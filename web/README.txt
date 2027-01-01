See YTDForge-User-Guide.md for the complete updated guide.

YTDForge 1.0.14 Web | ForgeAF
Build because we love it. Share because it's useful.
==================================================

START
Windows: double-click start.bat.
Linux/macOS: chmod +x start.sh && ./start.sh
Requires Node.js 18 or newer (22+ recommended). No npm install is needed.
The launchers check and prepare yt-dlp, a compatible JavaScript runtime, FFmpeg and FFprobe, then open
http://127.0.0.1:3500. Missing tools are downloaded and SHA-256 checked.
Internet access is needed for initial setup and downloads. Existing working
FFmpeg/FFprobe are used; missing binaries are managed in tools/.
Linux alternate port: PORT=3501 ./start.sh
Windows alternate port (Command Prompt): set PORT=3501 && start.bat

WORKFLOW
Paste one or more HTTP(S) URLs, add them to the draft queue, choose settings,
and Start queue. Download URL now submits the input directly. For playlists
or channels, use Expand playlist / channel: up to 500 flat entries per
request, deduplicated against the draft queue. Inspect formats checks metadata
for a single URL. Individual submissions intentionally download single
items; expand playlists first. Use only material you have permission to save.

Activity is controlled by the local server. Close the browser and reopen
it without interrupting downloads. The queue is held on restart; Resume
starts waiting jobs. Pause prevents new jobs from starting; active jobs
finish. Stop active cancels all active jobs AND holds waiting jobs, while
Cancel waiting cancels pending jobs. Retry requeues a failed, cancelled or
interrupted item with its original settings. Resume if the queue is paused.
Partial files are kept and yt-dlp attempts to continue them on retry.
Each item has its own progress, speed, ETA and complete log. Progress is
per current download stream or postprocessing stage, not total file size.
A download is only marked completed when yt-dlp exits successfully.

FILES & SETTINGS
Output paths are relative to the project folder. Per-video folders now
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
Local mode listens on loopback only and uses a same-origin request token.
Optional network mode is described in NETWORK_SETUP.txt. Do not expose it
to untrusted users or the public Internet.
For support, save diagnostics and the relevant job log, after redacting
private URL/cookie/path information.

UPGRADE FROM 0.0.7 OR 1.0.0
Extract to a new folder. Keep the old installation and downloads intact.
For an existing 1.0.0 installation, you may copy data/, jobs/, logs/ and
downloads/ into the new folder while both servers are fully stopped,
keeping a backup. Network history and delivery storage are separate.
Optional: copy your old downloads folder into the new installation (do
not replace existing files), and copy existing tools/ if desired. Historic
0.0.7 job logs can be kept as a separate archive but are not automatically
imported as 1.0.0 queue records. Do not copy old server or UI files.

TESTING
node --test tests/*.test.js runs offline tests using a simulated downloader
and does not download any external media.

Activity: Clear finished hides completed, failed, cancelled and interrupted jobs
without deleting files or logs. Choose Show > Cleared history and Restore
cleared to bring them back. Waiting and running jobs remain visible. Folder
merging continues to use the stored download order. Network activity clearing
is private to the current browser.

Media Tools: click Use result as input on a completed operation to validate
its file and start a new single-file video or audio workflow with a fresh
output name. You can then choose trim, normalize, convert, or other operations.
No processing starts without your explicit Run click. For sequential merging,
add at least two videos and choose Merge video files.

DOCUMENTATION
Use the Documentation button in the application header to open the offline manual.
The 27-page manual opens with an illustrated Quick Start (pages 3-6),
and includes field-by-field examples (pages 18-27),
all permitted advanced flags, and recipes for every Media Tools operation.
Browse clickable sections, search, switch to selectable text, zoom or download the PDF.
The printable PDF is also in public/manual/YTDForge-User-Manual.pdf.
