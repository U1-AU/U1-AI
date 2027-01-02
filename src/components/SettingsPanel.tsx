import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SearchX } from 'lucide-react';
import type { AppSettings, McpServerConfig } from '../../shared/types';
import { Empty } from '../ui';
import { Backup } from './Backup';
import { MaintenanceCleanerCard } from './MaintenanceCleanerCard';
import { BrainSettings } from './BrainSettings';
import { PhoneSettings } from './PhoneSettings';
import { PartContext, SettingsPart, onWantedPart, type Part } from './SettingsPart';
import { AppearancePart } from './settings/AppearancePart';
import { AnswersPart, OutsidePart, PermissionsPart } from './settings/ControlParts';
import { SettingsNav } from './settings/SettingsNav';
import { useSettingsSearch } from './settings/useSettingsSearch';

/** Settings: the parts on the left, the chosen part as a calm page on the right. */
export function SettingsPanel({
  settings,
  sound,
  onSound,
  onUpdate,
  connections,
  onOpenConnections,
  assistant,
  upkeep,
  children,
}: {
  settings: AppSettings;
  sound: boolean;
  onSound: () => void;
  onUpdate: (patch: Partial<AppSettings>) => Promise<void>;
  connections?: McpServerConfig[];
  onOpenConnections?: () => void;
  /** Memory, documents, prompts and the engine */
  assistant: ReactNode;
  /** Updates, repairs and improvements of U1 itself */
  upkeep: ReactNode;
  /** Hardware, speed and protection checks */
  children: ReactNode;
}) {
  const [part, setPart] = useState<Part>('Appearance');
  const [query, setQuery] = useState('');
  const searching = Boolean(query.trim());
  const { list, none, counts } = useSettingsSearch(query.trim());
  const page = useRef<HTMLDivElement>(null);
  const show = (next: Part) => {
    setQuery('');
    setPart(next);
    if (page.current) page.current.scrollTop = 0;
  };
  useEffect(() => onWantedPart(show), []);
  const props = { settings, onUpdate };
  return (
    <PartContext.Provider value={{ part, searching }}>
      <div className="stg">
        <SettingsNav part={part} query={query} counts={counts} onQuery={setQuery} onShow={show} />
        <div className="st-page custom-scroll" ref={page} data-searching={searching || undefined}>
          <div className="st-page-inner" ref={list}>
            {searching && !none && (
              <p className="st-results" role="status">
                Settings that match “{query.trim()}”
              </p>
            )}
            <SettingsPart name="Appearance">
              <AppearancePart settings={settings} sound={sound} onSound={onSound} onUpdate={onUpdate} />
            </SettingsPart>
            <SettingsPart name="Brain">
              <BrainSettings {...props} connections={connections} onOpenConnections={onOpenConnections} />
            </SettingsPart>
            <SettingsPart name="Answers">
              <AnswersPart {...props} />
            </SettingsPart>
            {assistant}
            <SettingsPart name="Permissions">
              <PermissionsPart {...props} />
            </SettingsPart>
            <SettingsPart name="Outside connections">
              <OutsidePart {...props} />
            </SettingsPart>
            <SettingsPart name="Backup">
              <Backup />
            </SettingsPart>
            <SettingsPart name="Phone">
              <PhoneSettings />
            </SettingsPart>
            <SettingsPart name="System">{children}</SettingsPart>
            <SettingsPart name="Updates and improvements">{upkeep}<MaintenanceCleanerCard /></SettingsPart>
            {none && (
              <div className="st-none">
                <Empty icon={SearchX} title={`Nothing matches “${query.trim()}”`} action={<button type="button" className="btn" onClick={() => setQuery('')}>Clear the search</button>}>
                  Try a shorter word, or the name of a part on the left.
                </Empty>
              </div>
            )}
          </div>
        </div>
      </div>
    </PartContext.Provider>
  );
}
