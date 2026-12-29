import { checkPastedLink } from '../lib/drive.js';
import './FileDrop.css';

/**
 * The request's drawing / CAD link, opened in a new tab, with the site it leads
 * to. Students can paste any address, so staff should see it before they click.
 * Renders the fallback when there is none.
 */
export default function FileLink({ r, fallback = null }) {
  if (!r?.file_url) return fallback;
  const link = checkPastedLink(r.file_url);
  if (!link.ok || !link.url) {
    return <span className="file-link-warn">The link sent with this request is not safe to open, so it is not shown. Ask the student for a Google Drive link.</span>;
  }
  return (
    <span className="file-link-wrap">
      <a className="file-link" href={link.url} target="_blank" rel="noopener noreferrer">{r.file_name || 'Open file'}</a>{' '}
      <span className="file-link-host">on {link.host}</span>
      {!link.isDrive && <span className="file-link-warn"> This is not a Google Drive link. Open it only if you recognise the site.</span>}
    </span>
  );
}
