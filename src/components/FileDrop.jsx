import { useEffect, useId, useRef, useState } from 'react';
import './FileDrop.css';
import { checkPastedLink, driveUploadAvailable, preloadGoogle, uploadToDrive } from '../lib/drive.js';

/**
 * File for a request (drawing, robot program, circuit, ...). Drop or pick a file and it goes to the
 * student's own Google Drive as a view-only public link, or paste a link.
 *
 * value: { url, name } | null. onChange(value). onBusyChange(bool) while uploading.
 * onInvalidChange(bool): true while the link box holds text that is not a usable
 * link, so the form can hold back instead of sending the request without the file.
 * what: how the file is described in the hint. accept: file picker filter
 * (a hint only; the student can still pick any file or paste any link).
 */
export default function FileDrop({
  value, onChange, onBusyChange, onInvalidChange, hintEmail, label = 'Drawing or CAD file',
  what = 'drawing, CAD or STL file', accept, optional = true,
}) {
  const inputRef = useRef(null);
  const msgId = useId();
  const [over, setOver] = useState(false);
  const [stage, setStage] = useState(null); // signin | upload | share
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [warn, setWarn] = useState(null);
  const [mode, setMode] = useState(driveUploadAvailable ? 'drop' : 'link');
  const [linkText, setLinkText] = useState(value?.url || '');
  const busy = stage !== null;
  const url = value?.url || '';
  // What the box last stood for. If the value changes without the box, the box follows it.
  const known = useRef(url);
  // The file that was here first keeps its name if its link is typed back in.
  const first = useRef(value);
  useEffect(() => {
    if (url === known.current) return;
    known.current = url;
    setLinkText(url);
  }, [url]);

  // A link that arrived with the request is left alone until someone edits it.
  const typed = mode === 'link' && linkText.trim() && linkText !== url ? checkPastedLink(linkText) : null;
  const invalid = Boolean(typed && !typed.ok);
  const linkWarn = mode === 'link' && url && !invalid && checkPastedLink(url).isDrive === false
    ? 'This is not a Google Drive link. Make sure anyone with the link can open it.' : null;
  const invalidRef = useRef(onInvalidChange);
  invalidRef.current = onInvalidChange;
  useEffect(() => {
    invalidRef.current?.(invalid);
    return () => { if (invalid) invalidRef.current?.(false); };
  }, [invalid]);

  useEffect(() => { preloadGoogle(); }, []);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);

  async function handleFile(file) {
    if (!file || busy) return;
    setError(null); setWarn(null); setProgress(0);
    try {
      const res = await uploadToDrive(file, { hintEmail, onProgress: setProgress, onStage: setStage });
      setLinkText(res.url);
      send({ url: res.url, name: res.name });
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

  /** Tell the form, remembering what was sent so the box is not rewritten while someone types in it. */
  function send(next) {
    known.current = next?.url || '';
    onChange(next);
  }

  function editLink(text) {
    setLinkText(text); setError(null); setWarn(null);
    const r = checkPastedLink(text);
    if (!r.ok || !r.url) { if (url) send(null); return; }
    if (r.url === url) return;
    send({ url: r.url, name: first.current?.url === r.url ? first.current.name : null });
  }

  function clear() {
    send(null); setLinkText(''); setWarn(null); setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  /** Changing how the file is given never drops a file that is already there. */
  function switchMode() {
    setMode(mode === 'drop' ? 'link' : 'drop');
    setLinkText(url); setWarn(null); setError(null);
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
        <div className="filedrop-link">
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://drive.google.com/file/d/..."
            value={linkText}
            onChange={(e) => editLink(e.target.value)}
            aria-label={`Link to your file${value?.name ? `, now ${value.name}` : ''}`}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? msgId : undefined}
          />
          {linkText && <button type="button" className="btn btn-quiet btn-sm" onClick={clear}>Remove</button>}
        </div>
      )}
      {mode === 'link' && url && value?.name && <small>File: {value.name}</small>}

      {!(value?.url && mode === 'drop') && !busy && driveUploadAvailable && (
        <button type="button" className="filedrop-switch" onClick={switchMode}>
          {mode === 'drop' ? 'Paste a link instead' : 'Upload a file instead'}
        </button>
      )}
      {(invalid || error) && <p className="filedrop-msg is-error" role="alert" id={msgId}>{invalid ? `${typed.error}.` : error}</p>}
      {(warn || linkWarn) && <p className="filedrop-msg" role="status">{warn || linkWarn}</p>}
    </div>
  );
}
