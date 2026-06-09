'use strict';

let state = 'setup'; // 'setup' | 'starting' | 'recording' | 'paused' | 'preview'
let screenStream = null;
let cameraStream = null;
let mediaRecorder = null;
let chunks = [];
let recordingBlob = null;
let compositorId = null; // setInterval id
let timerStart = null;
let timerInterval = null;
let pauseStart = null;
let totalPaused = 0;
let pipWindowRef = null; 
let isProgrammaticClose = false;

// ─── Options from URL params ──────────────────────────────────────────────────

const params = new URLSearchParams(location.search);
let opts = {
  mode: params.get('mode') || 'screen-camera',
  mic: params.get('mic') !== 'false',
  systemAudio: params.get('systemAudio') !== 'false',
};

// ─── DOM refs ─────────────────────────────────────────────────────────────────

const setupSection    = document.getElementById('setup-section');
const recordingSection = document.getElementById('recording-section');
const previewSection  = document.getElementById('preview-section');
const startBtn        = document.getElementById('start-recording-btn');
const pauseBtn        = document.getElementById('pause-btn');
const stopBtn         = document.getElementById('stop-recording-btn');
const downloadBtn     = document.getElementById('download-btn');
const recordAgainBtn  = document.getElementById('record-again-btn');
const errorMsg        = document.getElementById('setup-error');
const recTimer        = document.getElementById('rec-timer');
const recLabel        = document.getElementById('rec-label');
const cameraLive      = document.getElementById('camera-live');
const noCameraIcon    = document.getElementById('no-camera-icon');
const previewVideo    = document.getElementById('preview-video');
const recDuration     = document.getElementById('rec-duration');
const recSize         = document.getElementById('rec-size');
const recFormat       = document.getElementById('rec-format');
const screenVideo     = document.getElementById('screen-video');
const compositorCanvas = document.getElementById('compositor-canvas');
const camPreviewWrap  = document.getElementById('cam-preview-wrap');
const camPreviewSetup = document.getElementById('cam-preview-setup');
const pillBtns        = Array.from(document.querySelectorAll('.pill'));
const micCheck        = document.getElementById('mic-check');
const sysaudioCheck   = document.getElementById('sysaudio-check');

// ─── Sync UI with URL options ─────────────────────────────────────────────────

micCheck.checked = opts.mic;
sysaudioCheck.checked = opts.systemAudio;
pillBtns.forEach((p) => {
  if (p.dataset.mode === opts.mode) p.classList.add('active');
  else p.classList.remove('active');
});

pillBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    pillBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    opts.mode = btn.dataset.mode;
    updateCameraPreview();
  });
});

micCheck.addEventListener('change', () => { opts.mic = micCheck.checked; });
sysaudioCheck.addEventListener('change', () => { opts.systemAudio = sysaudioCheck.checked; });

// ─── Camera preview during setup ─────────────────────────────────────────────

async function updateCameraPreview() {
  const needsCam = opts.mode === 'screen-camera' || opts.mode === 'camera-only';
  if (!needsCam) {
    camPreviewWrap.style.display = 'none';
    if (cameraStream && state === 'setup') {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    return;
  }

  try {
    if (!cameraStream || !cameraStream.active) {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    camPreviewSetup.srcObject = cameraStream;
    camPreviewWrap.style.display = 'flex';
  } catch (err) {
    camPreviewWrap.style.display = 'none';
  }
}

updateCameraPreview();

// ─── Start recording ──────────────────────────────────────────────────────────

startBtn.addEventListener('click', async () => {
  if (state !== 'setup') return;
  setState('starting');
  hideError();

  try {
    // 1. Screen stream (includes optional system audio)
    const displayConstraints = {
      video: { cursor: 'always' },
      audio: opts.systemAudio,
    };

    // Only request screen for non-camera-only modes
    if (opts.mode !== 'camera-only') {
      screenStream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
      // User cancelled
      if (!screenStream) { setState('setup'); return; }
    }

    // 2. Camera / mic stream
    const needsCam = opts.mode === 'screen-camera' || opts.mode === 'camera-only';
    const needsMic = opts.mic;

    if (needsCam || needsMic) {
      // Reuse existing camera stream if available and active
      if (cameraStream && cameraStream.active) {
        // Only had video; if mic needed too, get fresh
        if (needsMic && !cameraStream.getAudioTracks().length) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            micStream.getAudioTracks().forEach((t) => cameraStream.addTrack(t));
          } catch { /* mic denied, continue without */ }
        }
      } else {
        try {
          cameraStream = await navigator.mediaDevices.getUserMedia({
            video: needsCam ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
            audio: needsMic,
          });
        } catch (err) {
          if (err.name === 'NotAllowedError') {
            showError('Camera/microphone access denied. Please allow access on the Permissions page.');
          }
          // Continue without camera/mic
          cameraStream = null;
        }
      }
    } else {
      // Camera stream no longer needed
      if (cameraStream && state !== 'recording') {
        cameraStream.getTracks().forEach((t) => t.stop());
        cameraStream = null;
      }
    }

    // 3. Build recording stream
    const recordingStream = buildRecordingStream();

    // 4. Set up MediaRecorder
    const mimeType = getSupportedMimeType();
    const recOpts = mimeType ? { mimeType, videoBitsPerSecond: 5_000_000 } : {};
    mediaRecorder = new MediaRecorder(recordingStream, recOpts);
    chunks = [];

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onstop = onRecordingStopped;

    // 5. Start compositor (canvas overlay for camera bubble)
    if (opts.mode !== 'camera-only' && screenStream) {
      startCompositor();
    }

    // 6. Show camera in recording UI
    if (cameraStream && cameraStream.getVideoTracks().length > 0) {
      cameraLive.srcObject = cameraStream;
      cameraLive.style.display = 'block';
      if (noCameraIcon) noCameraIcon.style.display = 'none';
    } else {
      cameraLive.style.display = 'none';
      if (noCameraIcon) noCameraIcon.style.display = 'flex';
    }

    // 7. Begin recording (1s chunks for reliable stopping)
    mediaRecorder.start(1000);
    setState('recording');
    startTimer();

    // Notify background → shrink window
    chrome.runtime.sendMessage({ type: 'RECORDING_STARTED' });

    if ('documentPictureInPicture' in window) {
      try {
        // Assign to our global variable
        pipWindowRef = await documentPictureInPicture.requestWindow({
          width: 260,
          height: 260
        });

        [...document.styleSheets].forEach((styleSheet) => {
          try {
            const cssRules = [...styleSheet.cssRules].map((rule) => rule.cssText).join('');
            const style = document.createElement('style');
            style.textContent = cssRules;
            pipWindowRef.document.head.appendChild(style);
          } catch (e) {
            const link = document.createElement('link');
            link.rel = 'stylesheet';
            link.type = styleSheet.type;
            link.media = styleSheet.media;
            link.href = styleSheet.href;
            pipWindowRef.document.head.appendChild(link);
          }
        });

        pipWindowRef.document.body.style.margin = '0';
        pipWindowRef.document.body.style.display = 'flex';
        pipWindowRef.document.body.style.justifyContent = 'center';
        pipWindowRef.document.body.style.alignItems = 'center';
        pipWindowRef.document.body.style.height = '100vh';
        pipWindowRef.document.body.style.background = '#0f172a';

        const cameraWrap = document.querySelector('.camera-wrap');
        pipWindowRef.document.body.appendChild(cameraWrap);

        // Update the close listener to use our safety flags
        pipWindowRef.addEventListener('pagehide', () => {
          document.querySelector('.rec-inner').appendChild(cameraWrap);
          pipWindowRef = null;
          
          // Only trigger a stop if the user manually clicked the 'X' on the PiP window
          if (!isProgrammaticClose && (state === 'recording' || state === 'paused')) {
            stopRecording();
          }
          isProgrammaticClose = false;
        });

      } catch (err) {
        console.error('PiP failed to open:', err);
      }
    }

    // Auto-stop if user ends screen share via browser UI
    if (screenStream) {
      screenStream.getVideoTracks()[0].addEventListener('ended', () => {
        if (state === 'recording' || state === 'paused') stopRecording();
      });
    }

  } catch (err) {
    console.error('Start error:', err);
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
      showError('Screen share was cancelled or permission denied.');
    } else {
      showError(`Failed to start: ${err.message}`);
    }
    setState('setup');
    cleanupStreams();
  }
});

// ─── Build composite recording stream ────────────────────────────────────────

function buildRecordingStream() {
  if (opts.mode === 'camera-only') {
    // Record camera/mic stream directly
    return cameraStream || new MediaStream();
  }

  // Build composite stream: canvas video + mixed audio
  const ctx = compositorCanvas.getContext('2d');
  const vTrack = screenStream.getVideoTracks()[0];
  const settings = vTrack.getSettings();
  compositorCanvas.width = settings.width || 1920;
  compositorCanvas.height = settings.height || 1080;

  screenVideo.srcObject = screenStream;
  screenVideo.play().catch(() => {});

  if (cameraStream && cameraStream.getVideoTracks().length > 0) {
    cameraLive.srcObject = cameraStream;
    cameraLive.play().catch(() => {});
  }

  const canvasStream = compositorCanvas.captureStream(30);
  const audioTracks = getMixedAudioTracks();

  const tracks = [...canvasStream.getVideoTracks(), ...audioTracks];
  return new MediaStream(tracks);
}

// ─── Canvas compositor (draws screen + camera bubble) ────────────────────────

function startCompositor() {
  if (compositorId) clearInterval(compositorId);

  const ctx = compositorCanvas.getContext('2d');
  const W = compositorCanvas.width;
  const H = compositorCanvas.height;
  const hasCam = cameraStream && cameraStream.getVideoTracks().length > 0;

  compositorId = setInterval(() => {
    // Draw screen
    if (screenVideo.readyState >= 2) {
      ctx.drawImage(screenVideo, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }

    // Draw camera bubble (bottom-right)
    // if (hasCam && cameraLive.readyState >= 2 && opts.mode === 'screen-camera') {
    //   const D = Math.round(H * 0.2); // diameter = 20% of height
    //   const margin = Math.round(H * 0.025);
    //   const cx = W - margin - D / 2;
    //   const cy = H - margin - D / 2;
    //   const r = D / 2;

    //   // Drop shadow
    //   ctx.save();
    //   ctx.shadowBlur = 20;
    //   ctx.shadowColor = 'rgba(0,0,0,0.6)';
    //   ctx.shadowOffsetX = 0;
    //   ctx.shadowOffsetY = 4;

    //   // Clip to circle
    //   ctx.beginPath();
    //   ctx.arc(cx, cy, r, 0, Math.PI * 2);
    //   ctx.clip();

    //   // Draw mirrored camera feed
    //   ctx.save();
    //   ctx.translate(cx + r, cy - r);
    //   ctx.scale(-1, 1);
    //   ctx.drawImage(cameraLive, 0, 0, D, D);
    //   ctx.restore();

    //   ctx.restore();

    //   // White border
    //   ctx.beginPath();
    //   ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
    //   ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    //   ctx.lineWidth = 3;
    //   ctx.stroke();
    // }

    // Recording indicator dot (top-right)
    if (state === 'recording') {
      ctx.beginPath();
      ctx.arc(W - 28, 28, 10, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
    }
  }, 1000 / 30); // 30fps
}

function stopCompositor() {
  if (compositorId) {
    clearInterval(compositorId);
    compositorId = null;
  }
}

// ─── Audio mixing ─────────────────────────────────────────────────────────────

function getMixedAudioTracks() {
  const screenAudio = screenStream ? screenStream.getAudioTracks() : [];
  const camAudio = cameraStream ? cameraStream.getAudioTracks() : [];

  if (screenAudio.length === 0 && camAudio.length === 0) return [];
  if (screenAudio.length > 0 && camAudio.length === 0) return screenAudio;
  if (screenAudio.length === 0 && camAudio.length > 0) return camAudio;

  // Mix both via AudioContext
  try {
    const audioCtx = new AudioContext();
    const dest = audioCtx.createMediaStreamDestination();
    audioCtx.createMediaStreamSource(new MediaStream(screenAudio)).connect(dest);
    audioCtx.createMediaStreamSource(new MediaStream(camAudio)).connect(dest);
    return dest.stream.getAudioTracks();
  } catch {
    return [...screenAudio, ...camAudio];
  }
}

// ─── Pause / Resume ───────────────────────────────────────────────────────────

pauseBtn.addEventListener('click', () => {
  if (state === 'recording') {
    pauseRecording();
  } else if (state === 'paused') {
    resumeRecording();
  }
});

function pauseRecording() {
  if (mediaRecorder?.state === 'recording') {
    mediaRecorder.pause();
    pauseStart = Date.now();
    setState('paused');
    pauseBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <polygon points="5,3 19,12 5,21"/>
      </svg>`;
    pauseBtn.title = 'Resume';
  }
}

function resumeRecording() {
  if (mediaRecorder?.state === 'paused') {
    if (pauseStart) totalPaused += Date.now() - pauseStart;
    pauseStart = null;
    mediaRecorder.resume();
    setState('recording');
    pauseBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <rect x="6" y="4" width="4" height="16" rx="1"/>
        <rect x="14" y="4" width="4" height="16" rx="1"/>
      </svg>`;
    pauseBtn.title = 'Pause';
  }
}

// ─── Stop recording ───────────────────────────────────────────────────────────

stopBtn.addEventListener('click', stopRecording);

function stopRecording() {
  if (state !== 'recording' && state !== 'paused') return;
  stopTimer();
  stopCompositor();

  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.stop(); // triggers onstop → onRecordingStopped
  } else {
    onRecordingStopped();
  }
}

function onRecordingStopped() {
  if (pipWindowRef) {
    isProgrammaticClose = true;
    pipWindowRef.close();
  }

  const mimeType = mediaRecorder?.mimeType || 'video/webm';
  recordingBlob = new Blob(chunks, { type: mimeType });
  chunks = [];

  cleanupStreams();

  const duration = timerStart ? Math.floor((Date.now() - timerStart - totalPaused) / 1000) : 0;
  showPreview(recordingBlob, duration);

  chrome.runtime.sendMessage({ type: 'RECORDING_STOPPED' }); 
}

// ─── Preview ──────────────────────────────────────────────────────────────────

function showPreview(blob, durationSeconds) {
  const url = URL.createObjectURL(blob);
  previewVideo.src = url;

  const m = Math.floor(durationSeconds / 60);
  const s = durationSeconds % 60;
  recDuration.textContent = `⏱ ${m}:${String(s).padStart(2, '0')}`;

  const mb = (blob.size / 1024 / 1024).toFixed(1);
  recSize.textContent = `💾 ${mb} MB`;

  const ext = blob.type.includes('mp4') ? 'MP4' : 'WebM';
  recFormat.textContent = ext;

  setState('preview');
}

downloadBtn.addEventListener('click', () => {
  if (!recordingBlob) return;
  const url = URL.createObjectURL(recordingBlob);
  const ext = recordingBlob.type.includes('mp4') ? 'mp4' : 'webm';
  const a = document.createElement('a');
  a.href = url;
  a.download = `snaprecord-${Date.now()}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

recordAgainBtn.addEventListener('click', () => {
  if (recordingBlob) URL.revokeObjectURL(previewVideo.src);
  recordingBlob = null;
  previewVideo.src = '';
  chunks = [];
  timerStart = null;
  totalPaused = 0;
  pauseStart = null;
  opts = {
    mode: params.get('mode') || 'screen-camera',
    mic: params.get('mic') !== 'false',
    systemAudio: params.get('systemAudio') !== 'false',
  };
  setState('setup');
  updateCameraPreview();
});

// ─── Timer ────────────────────────────────────────────────────────────────────

function startTimer() {
  timerStart = Date.now();
  totalPaused = 0;
  pauseStart = null;
  timerInterval = setInterval(updateTimerDisplay, 500);
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function updateTimerDisplay() {
  if (!timerStart) return;
  const paused = pauseStart ? Date.now() - pauseStart : 0;
  const elapsed = Math.floor((Date.now() - timerStart - totalPaused - paused) / 1000);
  const m = Math.floor(elapsed / 60);
  const s = elapsed % 60;
  recTimer.textContent = `${m}:${String(s).padStart(2, '0')}`;
}

// ─── State machine ────────────────────────────────────────────────────────────

function setState(newState) {
  state = newState;
  setupSection.style.display    = newState === 'setup'    || newState === 'starting' ? '' : 'none';
  recordingSection.style.display = newState === 'recording' || newState === 'paused' ? '' : 'none';
  previewSection.style.display  = newState === 'preview' ? '' : 'none';

  if (newState === 'starting') {
    startBtn.disabled = true;
    startBtn.textContent = 'Waiting for screen selection…';
  }

  if (newState === 'paused') {
    if (recLabel) {
      recLabel.textContent = 'PAUSED';
      recLabel.style.color = '#f59e0b';
    }
  } else if (newState === 'recording') {
    if (recLabel) {
      recLabel.textContent = 'REC';
      recLabel.style.color = '#ef4444';
    }
  }

  if (newState === 'setup') {
    startBtn.disabled = false;
    startBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
        <circle cx="12" cy="12" r="10"/>
        <circle cx="12" cy="12" r="4" fill="#1e1b4b"/>
      </svg>
      Start Recording`;
  }
}

// ─── Receive messages from background (stop from popup) ──────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'DO_STOP') stopRecording();
  if (msg.type === 'DO_PAUSE') {
    if (state === 'recording') pauseRecording();
    else if (state === 'paused') resumeRecording();
  }
});

// ─── Cleanup ──────────────────────────────────────────────────────────────────

function cleanupStreams() {
  screenStream?.getTracks().forEach((t) => t.stop());
  cameraStream?.getTracks().forEach((t) => t.stop());
  screenStream = null;
  cameraStream = null;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function getSupportedMimeType() {
  const types = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const t of types) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

function showError(msg) {
  errorMsg.textContent = msg;
  errorMsg.style.display = '';
}

function hideError() {
  errorMsg.style.display = 'none';
}