// Runs the Mac part of electron/hands.cjs against real macOS. On GitHub's Macs it also clicks and pastes, in
// TextEdit. On a person's own Mac it only looks, unless it is started with --act.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const script = fileURLToPath(new URL('../electron/mac.jxa.js', import.meta.url));
const mac = (wanted) => JSON.parse(execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', script, JSON.stringify(wanted)], { encoding: 'utf8' }));
const failed = [];
const check = (what, good, seen) => {
  console.log(`${good ? 'ok  ' : 'FAIL'} ${what}${good ? '' : `: ${JSON.stringify(seen)?.slice(0, 600)}`}`);
  if (!good) failed.push(what);
};

const { trusted } = mac({ do: 'trusted' });
console.log(`Accessibility allowed: ${trusted}`);
const front = mac({ do: 'front' });
check('names the app in front', Boolean(front.app && front.pid), front);
check('does not think that a password is being typed', front.secret === false, front);

if (process.env.CI || process.argv.includes('--act')) {
  spawnSync('/usr/bin/open', ['-a', 'TextEdit', '-n', '--args', '-NSShowAppCentricOpenPanelInsteadOfUntitledFile', 'NO']);
  await wait(6000);
  const seen = mac({ do: 'front' });
  check('TextEdit is in front', seen.app === 'TextEdit', seen);
  // A click on a window that is said to be U1's own must be refused, whatever the Dock puts on top.
  const middle = { x: 500, y: 300 };
  const refused = mac({ do: 'click', ...middle, own: [seen.pid] });
  console.log('Click with TextEdit as its own app:', JSON.stringify(refused));
  check('refuses to click when it cannot tell what is its own', Boolean(mac({ do: 'click', ...middle }).error));
  if (trusted) {
    const look = mac({ do: 'look' });
    check('reads the window', Boolean(look.window) && look.items.length > 0, look);
    const area = look.items.find((item) => item.role === 'text area')?.box;
    check('finds the text area', Boolean(area), look.items);
    if (area) {
      const point = { x: area.x + area.w / 2, y: area.y + 20 };
      const own = mac({ do: 'click', ...point, own: [seen.pid] });
      check('refuses to click on its own window', /own window/.test(own.error ?? ''), own);
      const click = mac({ do: 'click', ...point, own: [1] });
      check('clicks in another app', click.ok === true, click);
      execFileSync('/usr/bin/pbcopy', { input: 'Hello from U1' });
      mac({ do: 'key', code: 9, flags: 0x100000, paste: true });
      await wait(1500);
      const after = mac({ do: 'look' });
      check('pastes text where the person types', after.items.some((item) => item.value?.includes('Hello from U1')), after.items);
    }
  }
}
if (failed.length) process.exit(1);
