import './FileDrop.css';

/** The request's drawing / CAD link, opened in a new tab. Renders nothing when there is none. */
export default function FileLink({ r, fallback = null }) {
  if (!r?.file_url) return fallback;
  return (
    <a className="file-link" href={r.file_url} target="_blank" rel="noopener noreferrer">
      {r.file_name || 'Open file'}
    </a>
  );
}
