'use strict';

const grantBtn    = document.getElementById('grant-btn');
const skipCamBtn  = document.getElementById('skip-cam-btn');
const previewArea = document.getElementById('preview-area');
const errorArea   = document.getElementById('error-area');
const errorText   = document.getElementById('error-text');
const grantedBadge = document.getElementById('granted-badge');
const permissionVideo = document.getElementById('permission-video');

let stream = null;

grantBtn.addEventListener('click', async () => {
  grantBtn.disabled = true;
  grantBtn.textContent = 'Requesting access…';
  errorArea.style.display = 'none';

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: true,
    });

    // Show live preview
    permissionVideo.srcObject = stream;
    previewArea.style.display = 'block';
    grantedBadge.style.display = 'flex';
    grantBtn.style.display = 'none';
    skipCamBtn.style.display = 'none';

    // Keep stream alive so the permission stays active in this session
    // The actual recording will get a fresh stream
  } catch (err) {
    grantBtn.disabled = false;
    grantBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M15 10l4.553-2.069A1 1 0 0121 8.845v6.31a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h10a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z"/>
      </svg>
      Grant Camera &amp; Microphone`;

    let message = 'Permission denied.';
    if (err.name === 'NotFoundError') {
      message = 'No camera or microphone found on this device.';
    } else if (err.name === 'NotReadableError') {
      message = 'Camera or microphone is in use by another application.';
    } else if (err.name === 'OverconstrainedError') {
      message = 'Could not access camera with the requested settings.';
    }

    errorText.textContent = message;
    errorArea.style.display = 'block';
  }
});

skipCamBtn.addEventListener('click', () => {
  previewArea.style.display = 'none';
  errorArea.style.display = 'none';
  grantedBadge.style.display = 'none';
  grantBtn.style.display = 'none';
  skipCamBtn.style.display = 'none';

  const notice = document.createElement('p');
  notice.style.cssText = 'color:#64748b;font-size:13px;margin-top:8px';
  notice.textContent = 'Skipped. You can still record your screen without camera.';
  document.getElementById('step-grant').appendChild(notice);
});

// Cleanup on page unload
window.addEventListener('beforeunload', () => {
  if (stream) stream.getTracks().forEach((t) => t.stop());
});
