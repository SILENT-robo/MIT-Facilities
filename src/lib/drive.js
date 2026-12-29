/*
  Upload a file to the signed-in student's own Google Drive and turn it into
  an "anyone with the link can view" share link.

  Uses Google Identity Services for a short-lived access token with the
  drive.file scope: the site can only see files it created itself, never the
  rest of the student's Drive. No client secret is involved; the OAuth client
  ID is public and comes from VITE_GOOGLE_CLIENT_ID at build time.
*/

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GSI_SRC = 'https://accounts.google.com/gsi/client';
const FOLDER_NAME = 'MIT Facilities uploads';

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
export const driveUploadAvailable = Boolean(CLIENT_ID);

let gsiPromise = null;
let tokenClient = null;
let cached = null; // { token, expiresAt, owner }
let signInRound = 0; // goes up on forgetGoogle(), so a popup left open cannot store its token afterwards

const ownerKey = (email) => (email || '').trim().toLowerCase();

/** Drop the saved Google token, so the next person on this computer cannot upload to this person's Drive. */
export function forgetGoogle() {
  cached = null;
  signInRound += 1;
}

function loadGsi() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GSI_SRC; s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { gsiPromise = null; reject(new Error('Could not load Google sign-in. Check your connection or ad blocker')); };
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}

/** Load the Google script early (e.g. when the form opens) so the popup opens on the first click. */
export function preloadGoogle() {
  if (driveUploadAvailable) loadGsi().catch(() => {});
}

/** Ask Google for a Drive token. Must be called from a click or drop so the popup is not blocked. */
async function getToken(hintEmail) {
  const owner = ownerKey(hintEmail);
  if (cached && cached.owner === owner && cached.expiresAt - 60_000 > Date.now()) return cached.token;
  const round = signInRound;
  await loadGsi();
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      hint: hintEmail || undefined,
      callback: (resp) => {
        if (resp.error) { reject(new Error(resp.error_description || resp.error)); return; }
        if (round !== signInRound) { reject(new Error('You signed out before Google finished. Please try again')); return; }
        cached = { token: resp.access_token, expiresAt: Date.now() + Number(resp.expires_in || 3600) * 1000, owner };
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err?.type === 'popup_closed' ? 'Google sign-in was closed before it finished'
          : err?.type === 'popup_failed_to_open' ? 'The browser blocked the Google sign-in popup. Allow popups for this site and try again'
          : (err?.message || 'Google sign-in failed')));
      },
    });
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

async function api(token, url, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  if (res.status === 401) cached = null;
  if (!res.ok) {
    let msg = `Google Drive answered ${res.status}`;
    try { const j = await res.json(); if (j?.error?.message) msg = j.error.message; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

/** Find (or create) the app's own folder. drive.file only lists items this app created. */
async function ensureFolder(token) {
  const q = encodeURIComponent(`name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const found = await api(token, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1&spaces=drive`);
  if (found.files?.length) return found.files[0].id;
  const made = await api(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  });
  return made.id;
}

/** Resumable upload with progress, via XHR (fetch has no upload progress). */
function uploadBytes(sessionUrl, file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', sessionUrl);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error('Google Drive sent an unreadable reply')); }
      } else reject(new Error(`Upload to Google Drive failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('The upload was interrupted. Check your connection and try again'));
    xhr.send(file);
  });
}

/**
 * Upload `file` to the student's Drive and share it with anyone who has the link.
 * Returns { url, name, shared } where shared=false means Drive refused public
 * sharing (common on college Workspace accounts) and the link may need access.
 */
export async function uploadToDrive(file, { hintEmail, onProgress, onStage } = {}) {
  if (!driveUploadAvailable) throw new Error('Google Drive upload is not set up on this site');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('That file is over 100 MB. Upload it to Drive yourself and paste the link instead');

  onStage?.('signin');
  const token = await getToken(hintEmail);

  onStage?.('upload');
  const folderId = await ensureFolder(token);
  const start = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': file.type || 'application/octet-stream',
      'X-Upload-Content-Length': String(file.size),
    },
    body: JSON.stringify({ name: file.name, parents: [folderId] }),
  });
  if (!start.ok) {
    if (start.status === 401) cached = null;
    throw new Error(`Google Drive did not accept the upload (${start.status})`);
  }
  const sessionUrl = start.headers.get('Location');
  if (!sessionUrl) throw new Error('Google Drive did not return an upload address');
  const meta = await uploadBytes(sessionUrl, file, onProgress);

  onStage?.('share');
  let shared = true;
  try {
    await api(token, `https://www.googleapis.com/drive/v3/files/${meta.id}/permissions?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
  } catch {
    shared = false;
  }
  return {
    url: meta.webViewLink || `https://drive.google.com/file/d/${meta.id}/view`,
    name: meta.name || file.name,
    shared,
  };
}

const DRIVE_HOST = /^(drive|docs)\.google\.com$/;

/** Light check for a pasted link. Any https link is accepted; Drive links get a friendlier label. */
export function checkPastedLink(raw) {
  const v = (raw || '').trim();
  if (!v) return { ok: true, url: '' };
  let u;
  try { u = new URL(v); } catch { return { ok: false, error: 'That does not look like a link. Copy the full address starting with https://' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'The link must start with https://' };
  if (u.username || u.password) return { ok: false, error: 'That link has a username or password in it. Paste a plain share link instead' };
  const url = u.toString();
  // The database applies the same two checks when the request is sent.
  if (url.length > 2000) return { ok: false, error: 'That link is too long. Use the short share link from Google Drive' };
  if (!/^https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z0-9-]*[a-z0-9](:\d{1,5})?([/?#][^\s\\]*)?$/i.test(url)) {
    return { ok: false, error: 'That does not look like a full link. Copy the whole address again' };
  }
  return { ok: true, url, host: u.host, isDrive: DRIVE_HOST.test(u.hostname) };
}
