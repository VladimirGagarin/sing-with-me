# Sing Along With Me — project notes

## What this is
A Vite + React app that turns an uploaded audio file into a karaoke-style bouncing-ball sing-along and exports it as an MP4. Everything runs in the browser (no server/API key for transcription).

- Project: `C:\Users\Einstein.PERMAZ\Desktop\bouncing-ball`
- Dev: `npm run dev` (Vite). A dev server was already running at `http://localhost:5173` during this session (PID 10932) — do not kill/restart it blindly; starting another fails with "Found another Vite dev process...".
- Checks: `npm run lint`, `npm run build` (build passes; warns about a large >500 kB transformers chunk and the big `ort-wasm-simd-threaded.asyncify-*.wasm` asset — expected).

## Run / deps
- Stack: React 19, Vite 8, plain JS/JSX.
- Deps: `@huggingface/transformers@^4.3.2` (in-browser Whisper), `mp4-muxer@^5.2.2` (WebCodecs -> MP4; npm notes it is superseded by Mediabunny but it works).
- `vite.config.js` sets `optimizeDeps.exclude: ['@huggingface/transformers']`.

## User flow (App.jsx)
1. Upload/drag-drop an audio file (`audio/*`, mp3/wav/m4a/aac/ogg/oga/opus/flac/webm). File is decoded client-side.
2. Get lyrics/timing by one of:
   - **Transcribe with AI** (in-browser Whisper) — fills lyrics + word timings.
   - **Paste/edit lyrics** then **Apply lyrics & re-time**.
   - **Upload .lrc** (line-timed and/or enhanced word-timed LRC) — imports text + timings.
   - **Manual timing** panel (line-by-line tap sync / fine-tune) for real accuracy.
3. Preview: canvas karaoke scene + audio playback (play/pause/seek/restart).
4. **Download MP4** exports the rendered canvas + original audio.

`src/App.jsx` holds the main state: decoded `audioBuffer`/`envelope`/`duration`, `words[]` (timed), `lineGroups` (preserves LRC line breaks), derived `lines`/`wordToLine` via `buildLines`, AI status, and refs to the hidden file/LRC inputs and the `Stage` imperative API.

## Core modules
- `src/lib/audio.js` — `decodeAudioFile` (AudioContext decode), `resampleAudioBuffer` (OfflineAudioContext), `toWhisperAudio` (16 kHz mono Float32 for Whisper), `buildEnvelope` (RMS envelope, 12 ms hop) used to drive visuals.
- `src/lib/transcribe.js` — lazy singleton Whisper pipeline via `@huggingface/transformers`:
  - model `Xenova/whisper-tiny.en`, `dtype: 'q8'`, `device: 'wasm'`.
  - `env.allowLocalModels = false`, `env.useBrowserCache = true`, `env.backends.onnx.wasm.numThreads = 1`.
  - **English-only model**: do NOT pass `language` or `task` (causes `Cannot specify \`task\` or \`language\` for an English-only model`).
  - Requests `return_timestamps: 'word'`; falls back to `return_timestamps: true` if word timestamps fail.
  - Progress callback aggregates per-file download % for the UI bar.
- `src/lib/lyrics.js` — lyric/timing utilities:
  - `cleanTranscript`, `wordsFromChunks` (distributes chunk timestamps across tokens by weight), `wordsFromText` (even/weighted spread over duration), `retimeWords` (keeps previous timings when word count matches, else redistributes).
  - `parseLrc(raw, duration)` — parses `[mm:ss.xx]`/`[mm:ss:xx]` stamps, multiple stamps per line, `[offset:]` (ms), metadata tags, and enhanced word tags `<mm:ss.xx>word`. Returns `{ text, words, lineGroups }` (lineGroups preserves original LRC lines). Lines without timestamps yield text only (words empty) so user can re-time/tap.
  - `wordsFromStarts(words, starts, duration)` — rebuilds monotonic start/end times from tapped/edited starts.
  - `buildLines(words, { lineGroups, maxWords=6, maxChars=30, gapBreak=0.55 })` — groups into display lines (or uses `lineGroups`); returns `{ lines, wordToLine }`.
- `src/lib/renderer.js` — deterministic 1280×720 canvas renderer (`createScene` + `draw(ctx, time, now)`). Draws gradient/bg, amplitude-reactive equalizer/particles/glows, lyric lines with a word-wipe highlight, and a bouncing ball that hops per word. Shared by preview and export (same scene driven by time). Background image is `src/assets/hero.png` (loaded async; drawn when ready).
- `src/lib/exporter.js` — `canExportMp4()` (WebCodecs + VideoEncoder/AudioEncoder/VideoFrame/AudioData) and `exportMp4({ audioBuffer, scene, duration, filename, signal, onProgress })`:
  - 1280×720 @ 30 fps, 3 Mbps H.264 AVC (`avc1.42001f` candidates, fallback to encoder default). AAC `mp4a.40.2` (fallback `opus`), 48 kHz stereo/mono, resampled via OfflineAudioContext. `fastStart: 'in-memory'`. Supports abort via `AbortSignal`.
- `src/components/Stage.jsx` — canvas preview + audio element. `forwardRef` imperative API: `getTime/seek/play/pause/isPlaying` (used by manual timing). rAF render loop (~30fps throttle) draws scene at `audio.currentTime`. Handles play/pause/seek/restart, export progress overlay/cancel, and notices.
- `src/components/TimingPanel.jsx` — **manual accuracy** UI (line-by-line):
  - Line chips to pick a lyric line; shows current line text, time range, live playhead.
  - `Play line` previews just that line (seeks to line start, pauses at line end). `Start/Resume/Retap line sync` plays for tapping.
  - Tap the pad or press Space/Enter to stamp each word; markers/dots + timestamps show where taps landed. `Undo tap`; click a tapped word to retap from it. `Done` saves the line (writes starts via `wordsFromStarts`) and advances to next line.
  - "Fine-tune this line (manual seconds)" details: per-word numeric start time + seek + `↦` stamp-at-playhead.
  - Note: refs that mirror props/state are synced in effects (not during render) to satisfy react-hooks lint rules.
- Styling: `src/index.css` (theme vars/reset) and `src/App.css` (layout, hero, studio, stage/player, lyrics panel, timing panel, responsive). Mobile-safe (no horizontal overflow at 390px). Font: Outfit (Google Fonts in `index.html`). Favicon: `public/favicon.svg`.

## Important behavior / gotchas
- Transcription is English-only and runs locally (WASM). First run downloads the model; cached after (browser cache / transformers cache). Slow on CPU; progress bar shown.
- Word-count text is pluralized (`1 word` / `N words`).
- `retimeWords` preserves existing timings when edited text has the same word count (lets users fix typos without losing timing); otherwise it redistributes by word weight over duration.
- LRC import: timestamped lines become timed words and preserve line grouping; untimestamped-but-present text loads into the textarea with an error prompting apply/tap-sync.
- MP4 export requires WebCodecs (desktop Chrome/Edge). Export renders offline frame-by-frame and muxes the resampled original audio.
- The `<audio>` is driven by `Stage`; `TimingPanel` controls it through the Stage ref (seek/play/pause/getTime).

## Verified this session
- `npm run lint` clean; `npm run build` succeeds.
- Smoke (headless Edge/Puppeteer-core): upload+decode, 27 words applied, canvas renders (1280x720, non-blank), playback advances, MP4 export downloads (`test-tone-sing-along.mp4` ~1.9 MB, ffprobe: h264 1280x720 ~5s + aac 48k mono) with "MP4 saved..." toast, no console/page errors.
- Transcription smoke: model downloaded/ran, produced lyrics (tone -> "You"), no "language/task" error.
- LRC: line-timed import gave correct starts (1.00/1.53/2.17/2.60); enhanced `<...>` word tags gave 0.50/1.20/2.00. Tap sync recorded taps, undo/stop/apply behaved, manual seconds edit worked.
- Line-sync: line chips render, Play line seeks (~1.59s), tap stamps recorded (e.g. 0:01.77/0:02.17/0:02.55), Done saves and advances to next line. No horizontal overflow (desktop/mobile).

## Possible next improvements
- Per-word drag-on-waveform / visual timeline for timing (more precise than tapping).
- Better multi-language transcription (would require non-.en model + `language/task` handling and a larger download).
- Persist project (audio name + lyrics + timings) to localStorage/JSON.
- Consider migrating muxer to Mediabunny (mp4-muxer deprecation notice).
- Code-split transformers to reduce initial bundle warning.
