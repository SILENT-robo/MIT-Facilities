import { Component } from 'react';

// What browsers say when a page's code file is gone, which happens to a tab
// that was open while a new version of the portal was published.
const MISSING_CODE = /dynamically imported module|importing a module script|module script failed|unable to preload|loading (css )?chunk/i;

/** Shows a message with Reload instead of a white screen. Give it a key per page so moving on clears it. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Unknown error') };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const outdated = MISSING_CODE.test(String(error.message));
    return (
      <div className="empty" role="alert">
        <h3>{outdated ? 'This page could not be loaded' : 'Something went wrong on this page'}</h3>
        <p>
          {outdated
            ? 'The portal may have been updated since you opened it, or your connection dropped. Reload to get the current version.'
            : 'Reload to try again. Anything you had already saved or sent is safe. If this keeps happening, tell the workshop in-charge what you were doing.'}
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
