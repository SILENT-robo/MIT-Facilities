import { useEffect, useRef, useState } from 'react';
import './FileDrop.css';
import { checkPastedLink, driveUploadAvailable, preloadGoogle, uploadToDrive } from '../lib/drive.js';

/**
 * File for a request (drawing, robot program, circuit, ...). Drop or pick a file and it goes to the
 * student's own Google Drive as a view-only public link, or paste a link.
 *
 * value: { url, name } | null. onChange(value). onBusyChange(bool) while uploading.
 * what: how the file is described in the hint. accept: file picker filter
 * (a hint only; the student can still pick any file or paste any link).
 */
export default function FileDrop({
  value, onChange, onBusyChange, hintEmail, label = 'Drawing or CAD file',
  what = 'drawing, CAD or STL file', accept, optional = true,
}) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const [stage, setStage] = useState(null); // signin | upload | share
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [warn, setWarn] = useState(null);
  const [mode, setMode] = useState(driveUploadAvailable ? 'drop' : 'link');
  const [linkText, setLinkText] = useState('');
  const busy = stage !== null;

  useEffect(() => { preloadGoogle(); }, []);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  async function handleFile(file) {
    if (!file || busy) return;
    setError(null); setWarn(null); setProgress(0);
    try {
      const res = await uploadToDrive(file, { hintEmail, onProgress: setProgress, onStage: setStage });
      onChange({ url: res.url, name: res.name });
      if (!res.shared) {
        setWarn('Uploaded, but your Google account does not allow public links (college accounts often block this). Open the file in Drive and share it with the workshop, or paste a link that anyone can open.');
      }
    } catch (err) {
      setError(`${err.message}.`);
    } finally {
      setStage(null);
    }
  }

  function onDrop(e) {
    e.preventDefault(); setOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  }

  function applyLink(text, showError) {
    setLinkText(text);
    const r = checkPastedLink(text);
    if (!r.ok) { setError(showError ? r.error : null); setWarn(null); onChange(null); return; }
    setError(null);
    setWarn(r.url && !r.isDrive ? 'This is not a Google Drive link. Make sure anyone with the link can open it.' : null);
    onChange(r.url ? { url: r.url, name: null } : null);
  }

  function clear() {
    onChange(null); setLinkText(''); setWarn(null); setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  const stageText = stage === 'signin' ? 'Waiting for Google sign-in'
    : stage === 'upload' ? `Uploading to your Google Drive, ${Math.round(progress * 100)}%`
    : stage === 'share' ? 'Making a view-only link' : '';

  return (
    <div className="field filedrop">
      <span>{label}{optional ? <em className="filedrop-opt"> (optional)</em> : null}</span>
      <small>
        {driveUploadAvailable
          ? `Drop your ${what} here. It is saved in your own Google Drive, in a folder called MIT Facilities uploads, and only a view link is sent with the request.`
          : `Paste a Google Drive link to your ${what}. Set sharing to "Anyone with the link".`}
      </small>

      {value?.url && mode === 'drop' ? (
        <div className="filedrop-done">
          <span className="filedrop-icon" aria-hidden="true">✓</span>
          <a href={value.url} target="_blank" rel="noopener noreferrer">{value.name || value.url}</a>
          <button type="button" className="btn btn-quiet btn-sm" onClick={clear}>Remove</button>
        </div>
      ) : mode === 'drop' ? (
        <div
          className={`filedrop-zone${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
          onDragEnter={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
          onDragOver={(e) => { e.preventDefault(); }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
          onDrop={onDrop}
        >
          {busy ? (
            <div className="filedrop-progress" role="status">
              <span>{stageText}</span>
              <progress max="1" value={stage === 'upload' ? progress : undefined} />
            </div>
          ) : (
            <>
              <p><strong>Drag a file here</strong> or</p>
              <button type="button" className="btn btn-sm" onClick={() => inputRef.current?.click()}>Choose a file</button>
              <input
                ref={inputRef}
                type="file"
                accept={accept}
                hidden
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
            </>
          )}
        </div>
      ) : (
        <input
          type="url"
          inputMode="url"
          placeholder="https://drive.google.com/file/d/..."
          value={linkText}
          onChange={(e) => applyLink(e.target.value, false)}
          onBlur={(e) => applyLink(e.target.value, true)}
          aria-label="Link to your file"
        />
      )}

      {!(value?.url && mode === 'drop') && !busy && driveUploadAvailable && (
        <button type="button" className="filedrop-switch" onClick={() => { setMode(mode === 'drop' ? 'link' : 'drop'); clear(); }}>
          {mode === 'drop' ? 'Paste a link instead' : 'Upload a file instead'}
        </button>
      )}
      {error && <p className="filedrop-msg is-error" role="alert">{error}</p>}
      {warn && <p className="filedrop-msg" role="status">{warn}</p>}
    </div>
  );
}
