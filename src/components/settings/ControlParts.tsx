import { Clock, Cpu, Globe, History, Mic, MonitorUp, ShieldCheck, TerminalSquare } from 'lucide-react';
import type { AppSettings } from '../../../shared/types';
import { ConnectionLog } from '../ConnectionLog';
import { HandsSettings } from '../HandsSettings';
import { AllowedCommands, SearchSettings } from '../WebSettings';
import { Card, Row, Switch } from './kit';

type Props = { settings: AppSettings; onUpdate: (patch: Partial<AppSettings>) => Promise<void> };
type Flag = 'askBeforeRead' | 'commandSandbox' | 'enableThinking' | 'blockOutside' | 'wakeWord' | 'screenLook' | 'screenToCloud';

const flag = ({ settings, onUpdate }: Props) => (key: Flag) => ({ checked: Boolean(settings[key]), onChange: (on: boolean) => void onUpdate({ [key]: on }) });

/** What U1 may read, run and control on this computer. */
export function PermissionsPart(props: Props) {
  const { settings, onUpdate } = props;
  const on = flag(props);
  return (
    <>
      <Card title="Files and commands" icon={TerminalSquare}>
        <Switch label="Limit commands to the project folder" hint="On a Mac, commands can't change other files or read saved keys." {...on('commandSandbox')} />
        <Switch label="Ask before reading files" hint="Also asks before it searches the web." {...on('askBeforeRead')} />
        <AllowedCommands />
      </Card>
      <Card title="Voice" icon={Mic}>
        <Switch label="Listen for “Hey U1”" hint="Keeps the microphone on while U1 AI is open. Your words are written down on this Mac, and everything that doesn’t start with “Hey U1” is thrown away. A sign stays on screen while it listens." {...on('wakeWord')} />
        <Row as="div" label="Dictate into any app" hint="Press Option+Shift+Space, talk, and press it again. Your words are written down on this Mac and put where you are typing. The microphone is only on in between.">
          <kbd className="st-kbd">⌥⇧ Space</kbd>
        </Row>
      </Card>
      <Card title="Screen and apps" icon={MonitorUp}>
        <Switch label="Screen capture in chat" hint="Adds screen capture to the + menu in chats. You choose a screen or window each time." {...on('screenLook')} />
        <HandsSettings settings={settings} onUpdate={onUpdate} />
        {(settings.screenLook || settings.macUse !== 'off' || settings.browserUse !== 'off') && (
          <Switch label="Cloud models may see browser and screen images" hint="Off prevents browser and desktop screenshots from going to cloud models. Cloud computer control is unavailable without this separate consent." {...on('screenToCloud')} />
        )}
      </Card>
    </>
  );
}

/** Web search, downloads and the record of every connection. */
export function OutsidePart(props: Props) {
  const on = flag(props);
  return (
    <>
      <Card title="Connections" icon={ShieldCheck}>
        <Switch
          label="Block outside connections"
          hint="Stops searches, downloads, updates, cloud models and connectors. Commands run without a network. An app you preview, or a connector on this computer, can still go online by itself."
          {...on('blockOutside')}
        />
      </Card>
      <Card title="Web search" icon={Globe}>
        <SearchSettings />
      </Card>
      <Card title="Every connection U1 made" icon={History}>
        <ConnectionLog />
      </Card>
    </>
  );
}

/** How models think and how long U1 waits. */
export function AnswersPart(props: Props) {
  const { settings, onUpdate } = props;
  const on = flag(props);
  const waits = [...new Set([30, 60, 120, 300, settings.commandTimeoutSec])].sort((a, b) => a - b);
  return (
    <>
      <Card title="Thinking" icon={Cpu}>
        <Switch label="Think before answering" hint="For models that can. At medium effort, a model on this Mac thinks only when a question needs it. On a Mac without an Apple chip, only when you ask it to think." {...on('enableThinking')} />
        <Row label="Answers at the same time" hint="The most chats that one model answers at once. A workload profile may lower it.">
          <select className="st-select" value={settings.maxParallelTurns} onChange={(event) => void onUpdate({ maxParallelTurns: Number(event.target.value) })}>
            {[1, 2, 3, 4].map((count) => (
              <option key={count}>{count}</option>
            ))}
          </select>
        </Row>
      </Card>
      <Card title="Commands" icon={Clock}>
        <Row label="Wait for a command" hint="A command that runs longer keeps going in the background while U1 watches its progress.">
          <select className="st-select" value={settings.commandTimeoutSec} onChange={(event) => void onUpdate({ commandTimeoutSec: Number(event.target.value) })}>
            {waits.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds < 120 ? `${seconds} seconds` : `${seconds / 60} minutes`}
              </option>
            ))}
          </select>
        </Row>
      </Card>
    </>
  );
}
