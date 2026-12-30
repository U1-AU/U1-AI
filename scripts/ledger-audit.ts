// Writes docs/phase0/ledger-audit.{json,md} from the two requirement ledgers and the test files.
// Run: node --import tsx scripts/ledger-audit.ts        (add --check to fail when the files are out of date)
import fs from 'node:fs';
import path from 'node:path';
import { readLedgerAudit, renderLedgerAuditMarkdown } from '../server/ledgerAudit.ts';

const root = path.resolve(import.meta.dirname, '..');
const report = readLedgerAudit(root);
const outputs: Array<[string, string]> = [
  ['docs/phase0/ledger-audit.json', `${JSON.stringify(report, null, 2)}\n`],
  ['docs/phase0/ledger-audit.md', renderLedgerAuditMarkdown(report)],
];
const check = process.argv.includes('--check');
let stale = false;
for (const [rel, text] of outputs) {
  const file = path.join(root, rel);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (current === text) continue;
  stale = true;
  if (!check) fs.writeFileSync(file, text);
  console.log(`${check ? 'Out of date' : 'Wrote'} ${rel}`);
}
console.log(JSON.stringify({ byEvidenceClass: report.byEvidenceClass, p0: report.p0ByEvidenceClass, integrity: report.integrity.length }));
if (check && stale) process.exit(1);
