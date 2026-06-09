// SnapRecord background service worker

let recorderWindowId = null;
let isRecording = false;
let recorderTabId = null;
let currentWinLeft = 0;
let currentWinTop = 0;

// ─── Install hook ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('permissions.html') });
  }
});

// ─── Message router ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case 'OPEN_RECORDER':
      openRecorder(msg.options || {});
      sendResponse({ ok: true });
      break;

    case 'RECORDING_STARTED':
      isRecording = true;
      recorderTabId = sender.tab?.id ?? recorderTabId;
      shrinkWindow();
      setBadge(true);
      sendResponse({ ok: true });
      break;

    case 'RECORDING_STOPPED':
      isRecording = false;
      expandWindow();
      setBadge(false);
      sendResponse({ ok: true });
      break;

    case 'STOP_FROM_POPUP':
      sendToRecorder({ type: 'DO_STOP' });
      sendResponse({ ok: true });
      break;

    case 'PAUSE_FROM_POPUP':
      sendToRecorder({ type: 'DO_PAUSE' });
      sendResponse({ ok: true });
      break;

    case 'GET_STATE':
      sendResponse({ isRecording, recorderWindowId });
      break;

    case 'OPEN_PERMISSIONS':
      chrome.tabs.create({ url: chrome.runtime.getURL('permissions.html') });
      sendResponse({ ok: true });
      break;

    case 'MOVE_WINDOW':
      if (recorderWindowId !== null) {
        currentWinLeft += msg.deltaX;
        currentWinTop += msg.deltaY;
        chrome.windows.update(recorderWindowId, {
          left: currentWinLeft,
          top: currentWinTop
        });
      }
        break;
  }
  return true; // keep channel open for async responses
});

// ─── Window management ───────────────────────────────────────────────────────

async function openRecorder(options = {}) {
  // Focus existing window if present
  if (recorderWindowId !== null) {
    try {
      await chrome.windows.update(recorderWindowId, { focused: true });
      return;
    } catch {
      recorderWindowId = null;
    }
  }

  const { w: sw, h: sh } = await getScreen();
  const W = 920, H = 640;
  const left = Math.round((sw - W) / 2);
  const top = Math.round((sh - H) / 2);

  const query = new URLSearchParams(options).toString();
  const url = chrome.runtime.getURL('recorder.html') + (query ? '?' + query : '');

  const win = await chrome.windows.create({
    url,
    type: 'popup',
    width: W,
    height: H,
    left,
    top,
    focused: true,
  });

  recorderWindowId = win.id;
  // Grab the tab id created with this window
  if (win.tabs && win.tabs.length > 0) {
    recorderTabId = win.tabs[0].id;
  }
}

async function shrinkWindow() {
  if (recorderWindowId === null) return;
  try {
    // Just minimize the main window to get it out of the way
    await chrome.windows.update(recorderWindowId, { state: 'minimized' });
  } catch { /* window may already be closed */ }
}

async function expandWindow() {
  if (recorderWindowId === null) return;
  try {
    // Restore the window from its minimized state and bring it to the front
    await chrome.windows.update(recorderWindowId, {
      state: 'normal',
      focused: true
    });
  } catch { /* window may already be closed */ }
}

async function sendToRecorder(message) {
  if (!recorderTabId) return;
  try {
    await chrome.tabs.sendMessage(recorderTabId, message);
  } catch { /* tab gone */ }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function getScreen() {
  return new Promise((resolve) => {
    if (chrome.system?.display) {
      chrome.system.display.getInfo((displays) => {
        const primary = (displays || []).find((d) => d.isPrimary) || displays?.[0];
        if (primary) {
          resolve({ w: primary.workArea.width, h: primary.workArea.height });
        } else {
          resolve({ w: 1920, h: 1080 });
        }
      });
    } else {
      resolve({ w: 1920, h: 1080 });
    }
  });
}

function setBadge(recording) {
  if (recording) {
    chrome.action.setBadgeText({ text: '●' });
    chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// ─── Cleanup when recorder window is closed ───────────────────────────────────

chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === recorderWindowId) {
    recorderWindowId = null;
    recorderTabId = null;
    isRecording = false;
    setBadge(false);
  }
});
