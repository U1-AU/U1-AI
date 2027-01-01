/** Code checks tab: read and search a project, and the records of each change U1 made. */
import type { Notify } from './format';
import { ProjectPanels } from './ProjectPanels';
import { RecordsPanel } from './RecordsPanel';

export function EvidenceTab({ notify }: { notify: Notify }) {
  return (
    <>
      <ProjectPanels notify={notify} />
      <RecordsPanel notify={notify} />
    </>
  );
}
