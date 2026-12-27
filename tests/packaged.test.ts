import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';

test('The files that open the Mac app can be read', () => {
  for (const file of readdirSync('electron').filter((name) => name.endsWith('.cjs'))) {
    execFileSync(process.execPath, ['--check', `electron/${file}`], { stdio: 'pipe' });
  }
});

test('The server only needs packages that are installed with the app', () => {
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
  const missing = new Set<string>();
  for (const folder of ['server', 'server/routes', 'shared', 'electron']) {
    for (const name of readdirSync(folder).filter((file) => /\.(ts|cjs)$/.test(file))) {
      const text = readFileSync(`${folder}/${name}`, 'utf8');
      const imported = [...text.matchAll(/^(?!import type|export type).*\bfrom '([^'.][^']*)';$/gm), ...text.matchAll(/\brequire\('([^'.][^']*)'\)/g)];
      for (const [, from] of imported) {
        const pack = from.split('/').slice(0, from.startsWith('@') ? 2 : 1).join('/');
        if (from.startsWith('node:') || builtinModules.includes(pack) || pack === 'electron') continue;
        if (!dependencies[pack]) missing.add(`${pack} in ${folder}/${name}`);
      }
    }
  }
  assert.deepEqual([...missing], []);
});
