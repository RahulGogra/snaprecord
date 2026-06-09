# SnapRecord — Screen Recorder Chrome Extension

A fast, privacy-first screen + camera recorder. No account, no uploads, instant download.

## Features

- **Screen + Camera** — Records screen with a circular camera bubble overlay (composited directly into the video)
- **Screen Only / Camera Only** — Flexible recording modes
- **Microphone + System Audio** — Mixed automatically
- **Instant Download** — WebM file saved locally, no cloud involved
- **Pause/Resume** — Mid-recording pause with accurate timer
- **Live Preview** — Full playback before downloading
- **One-time Permission Flow** — Proper full-page onboarding to satisfy Chromium's permission model
- **Floating Recorder Window** — Minimizes to a compact camera bubble while recording

## Installation

### Option A — Load unpacked (development)

1. Run `node create-icons.js` once to generate icons (requires Node.js, no dependencies)
2. Open `chrome://extensions` (or `edge://extensions`)
3. Enable **Developer mode** (toggle, top-right)
4. Click **Load unpacked** → select the `snaprecord/` folder
5. The permissions onboarding page opens automatically on first install

### Option B — Load from zip

1. Unzip `snaprecord.zip`
2. Follow steps 2–5 above

## Usage

1. Click the **SnapRecord** icon in the toolbar
2. Choose your recording mode and audio options
3. Click **Start Recording** → select your screen, window, or tab
4. A compact floating window appears showing your camera feed and controls
5. Click **Stop** (■) when done → full preview + **Download** button

## Architecture

```
manifest.json       MV3 extension manifest
background.js       Service worker — state, window lifecycle, badge
popup.html/js/css   Toolbar popup — mode selector, start/stop
recorder.html/js/css Full recording UI (setup → recording → preview)
permissions.html/js/css  One-time camera/mic onboarding page
create-icons.js     Node.js PNG icon generator (no npm required)
icons/              Generated icon files
```

### Recording pipeline

```
getDisplayMedia()  →  screen MediaStream
getUserMedia()     →  camera + mic MediaStream
                           ↓
                   Canvas compositor (30fps)
                   draws screen + circular camera bubble
                           ↓
                   canvas.captureStream(30) + mixed AudioContext
                           ↓
                   MediaRecorder (WebM/VP9+Opus)
                           ↓
                   Blob → URL.createObjectURL → preview/download
```

### Why a full-page permissions flow?

Chromium's security model prevents popups and offscreen documents from triggering the camera/microphone permission prompt. The `permissions.html` page opens as a full browser tab (a "real" page context) so the prompt appears correctly. Once granted on this page, the permission is remembered by the browser for subsequent `getUserMedia` calls from the extension's recorder window.

## Browser Compatibility

| Browser | Supported |
|---------|-----------|
| Chrome 109+ | ✅ |
| Edge 109+ (Chromium) | ✅ |
| Brave | ✅ |
| Firefox | ⚠️ MV3 partial support |
| Safari | ❌ |

## Privacy

All recordings stay entirely on your device. SnapRecord contains no analytics, no remote endpoints, and no data collection of any kind.

## License

MIT
