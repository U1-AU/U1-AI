import { useEffect, useState } from 'react';
import { ExternalLink, RotateCw } from 'lucide-react';

import { localAddress as validate } from '../../../shared/localPreview';

const localAddress = (value: string) => validate(value, window.location.port || (window.location.protocol === 'https:' ? '443' : '80'));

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
        <iframe key={reload} title="App preview" src={shown} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-modals" />
      ) : (
        <p role="alert">Use a local app on a different port, such as localhost:3000. Leave out usernames and passwords.</p>
      )}
    </div>
  );
}
