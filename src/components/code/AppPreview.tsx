import { useEffect, useState } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';

/** U1's own page must never be framed, and only this computer's addresses are allowed. */
function localAddress(value: string): string | undefined {
  try {
    const url = new URL(/^https?:/.test(value) ? value : `http://${value}`);
    if (!/^(localhost|127\.0\.0\.1)$/.test(url.hostname) || url.port === window.location.port) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

/** Shows the app that a dev server on this computer is running. */
export function AppPreview({ url }: { url: string }) {
  const [address, setAddress] = useState(url);
  const [shown, setShown] = useState(localAddress(url));
  const [reload, setReload] = useState(0);
  useEffect(() => {
    setAddress(url);
    setShown(localAddress(url));
  }, [url]);
  return (
    <div className="panel-body app-preview">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setShown(localAddress(address));
          setReload(reload + 1);
        }}
      >
        <button className="btn quiet" title="Reload">
          <RotateCw />
        </button>
        <input aria-label="Address" spellCheck={false} value={address} onChange={(event) => setAddress(event.target.value)} />
        {shown && (
          <a className="btn quiet" href={shown} target="_blank" rel="noreferrer" title="Open in your browser">
            <ExternalLink />
          </a>
        )}
      </form>
      {shown ? (
        <iframe key={reload} title="App preview" src={shown} sandbox="allow-scripts allow-same-origin allow-forms allow-modals" />
      ) : (
        <p role="alert">Enter the address of an app that runs on this computer, such as localhost:3000.</p>
      )}
    </div>
  );
}
