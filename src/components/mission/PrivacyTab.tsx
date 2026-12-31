/** Privacy and memory tab: the private-info check, support contacts and what U1 remembers. */
import type { Notify } from './format';
import type { Overview } from './useOverview';
import { CrisisPanel } from './CrisisPanel';
import { MemoryPanel } from './MemoryPanel';
import { PreflightPanel } from './PreflightPanel';

export function PrivacyTab({ overview, notify }: { overview: Overview; notify: Notify }) {
  return (
    <>
      <div className="mc-grid-2">
        <PreflightPanel notify={notify} />
        <CrisisPanel notify={notify} />
      </div>
      <MemoryPanel trustStatus={overview.trustStatus} reloadTrust={overview.loadTrustStatus} notify={notify} />
    </>
  );
}
