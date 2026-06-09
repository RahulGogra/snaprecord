'use strict';

const idleView     = document.getElementById('idle-view');
const recordingView = document.getElementById('recording-view');
const startBtn     = document.getElementById('start-btn');
const stopBtn      = document.getElementById('stop-btn');
const openRecorderBtn = document.getElementById('open-recorder-btn');
const permissionsBtn  = document.getElementById('permissions-btn');
const popupTimer   = document.getElementById('popup-timer');
const micToggle    = document.getElementById('mic-toggle');
const sysAudioToggle = document.getElementById('sysaudio-toggle');

let modeBtns = Array.from(document.querySelectorAll('.mode-btn'));
let selectedMode = 'screen-camera';

// ── Mode selection ────────────────────────────────────────────────────────────

modeBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    modeBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    selectedMode = btn.dataset.mode;
  });
});

// ── Check current state ───────────────────────────────────────────────────────

chrome.runtime.sendMessage({ type: 'GET_STATE' }, (res) => {
  if (chrome.runtime.lastError) return;
  if (res && res.isRecording) {
    showRecordingView();
    startPopupTimer();
  }
});

// ── Start recording ───────────────────────────────────────────────────────────

startBtn.addEventListener('click', () => {
  const options = {
    mode: selectedMode,
    mic: micToggle.checked ? 'true' : 'false',
    systemAudio: sysAudioToggle.checked ? 'true' : 'false',
  };
  chrome.runtime.sendMessage({ type: 'OPEN_RECORDER', options }, () => {
    window.close();
  });
});

// ── Stop from popup ───────────────────────────────────────────────────────────

stopBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'STOP_FROM_POPUP' }, () => {
    window.close();
  });
});

// ── Open recorder window ──────────────────────────────────────────────────────

openRecorderBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_RECORDER', options: {} }, () => {
    window.close();
  });
});

// ── Permissions ───────────────────────────────────────────────────────────────

permissionsBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'OPEN_PERMISSIONS' });
  window.close();
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function showRecordingView() {
  idleView.style.display = 'none';
  recordingView.style.display = 'block';
}

let timerStart = null;
let timerRaf = null;

function startPopupTimer() {
  timerStart = Date.now();
  function tick() {
    const elapsed = Math.floor((Date.now() - timerStart) / 1000);
    const m = Math.floor(elapsed / 60);
    const s = elapsed % 60;
    popupTimer.textContent = `${m}:${String(s).padStart(2, '0')}`;
    timerRaf = requestAnimationFrame(tick);
  }
  tick();
}
