import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import {
  checkSafeHtmlPreview,
  UnsafeArtifactPreviewError,
  VersionedArtifactStore,
} from '../server/artifactStore.js';
import { CodeIndexer } from '../server/codeIndex.js';
import {
  buildClaimSourceMatrix,
  exportResearchReportMarkdown,
  formatApaCitation,
  formatBibtexCitation,
  generateMermaidRepoDiagram,
  IncompleteCitationError,
} from '../server/researchProvenance.js';
import { createStudioSuiteRoutes } from '../server/routes/studioSuite.js';

test('checkSafeHtmlPreview blocks unsafe scripts, javascript: URIs, inline handlers, and SVG foreignObject', () => {
  assert.equal(checkSafeHtmlPreview('<main><h1>Hello</h1></main>', 'html').safe, true);

  const unsafeHtml = checkSafeHtmlPreview('<img src=x onerror="alert(1)"><script src="https://evil.example/x.js"></script>', 'html');
  assert.equal(unsafeHtml.safe, false);
  assert.ok(unsafeHtml.violations.some((v) => v.code === 'external_script_src'));
  assert.ok(unsafeHtml.violations.some((v) => v.code === 'inline_event_handler'));

  const unsafeSvg = checkSafeHtmlPreview('<svg><foreignObject><a href="javascript:void(0)">x</a></foreignObject></svg>', 'svg');
  assert.equal(unsafeSvg.safe, false);
  assert.ok(unsafeSvg.violations.some((v) => v.code === 'svg_foreign_object'));
  assert.ok(unsafeSvg.violations.some((v) => v.code === 'javascript_uri'));
});

test('VersionedArtifactStore keeps immutable SHA-256 history, diffs versions, and restores non-destructively', () => {
  const store = new VersionedArtifactStore();
  assert.throws(
    () =>
      store.create({
        title: 'Bad preview',
        kind: 'html',
        content: '<a href="javascript:alert(1)">click</a>',
      }),
    UnsafeArtifactPreviewError,
  );

  const v1 = store.create({ title: 'Landing', kind: 'html', content: '<h1>Draft 1</h1>', note: 'Initial' });
  const v2 = store.revise(v1.id, '<h1>Draft 2</h1>\n<p>Updated</p>', 'Add paragraph');
  assert.equal(v2.currentVersion, 2);
  assert.equal(v2.revisions.length, 2);
  assert.notEqual(v2.revisions[0].sha256, v2.revisions[1].sha256);

  const patch = store.diff(v1.id, 1, 2);
  assert.match(patch, /-<h1>Draft 1<\/h1>/);
  assert.match(patch, /\+<h1>Draft 2<\/h1>/);

  const v3 = store.restore(v1.id, 1);
  assert.equal(v3.currentVersion, 3);
  assert.equal(v3.revisions.length, 3);
  assert.equal(v3.revisions[2].restoredFromVersion, 1);
  assert.equal(v3.revisions[2].sha256, v3.revisions[0].sha256);
});

test('Research citation formatters refuse to fabricate missing metadata and export honest Claim-Source reports', () => {
  assert.throws(
    () => formatApaCitation({ title: 'Untitled without author or year' }),
    IncompleteCitationError,
  );
  assert.throws(
    () => formatBibtexCitation({ authors: ['Ada Lovelace'], year: 2025, title: 'No venue or url' }),
    IncompleteCitationError,
  );

  const source = {
    id: 'src-1',
    authors: ['Lovelace, A.', 'Turing, A.'],
    year: 2026,
    title: 'Verified Local AI Architectures',
    venue: 'Journal of Local Systems',
    doi: '10.1000/u1-test',
  };
  const apa = formatApaCitation(source);
  assert.match(apa, /Lovelace, A\., & Turing, A\. \(2026\)\./);
  assert.match(apa, /https:\/\/doi\.org\/10\.1000\/u1-test/);

  const bib = formatBibtexCitation(source);
  assert.match(bib, /^@misc\{lovelace2026_src1,/);
  assert.match(bib, /author = \{Lovelace, A\. and Turing, A\.\}/);

  const matrix = buildClaimSourceMatrix(
    [
      { id: 'C1', statement: 'Local loopback binding prevents remote exposure.', supportingSourceIds: ['src-1'] },
      { id: 'C2', statement: 'Unverified speculation claim.', supportingSourceIds: [] },
    ],
    [source],
  );
  assert.equal(matrix.supportedCount, 1);
  assert.equal(matrix.unverifiedCount, 1);
  assert.equal(matrix.groundingRatio, 0.5);

  const md = exportResearchReportMarkdown({
    title: 'Security Verification Brief',
    summary: 'Summary of verified controls.',
    claims: [
      { id: 'C1', statement: 'Local loopback binding prevents remote exposure.', supportingSourceIds: ['src-1'] },
    ],
    sources: [source],
  });
  assert.match(md, /## Claim-Source Evidence Matrix/);
  assert.match(md, /## Verified References \(APA 7\)/);
});

test('generateMermaidRepoDiagram consumes CodeIndexer and quotes all labels cleanly', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-mermaid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'a.ts'), `import { b } from './b.js';\nexport const a = () => b();\n`);
  fs.writeFileSync(path.join(dir, 'src', 'b.ts'), `export const b = () => 42;\n`);

  const indexer = new CodeIndexer(dir);
  indexer.sync();
  const diagram = generateMermaidRepoDiagram(indexer, { direction: 'LR' });
  assert.equal(diagram.nodeCount, 2);
  assert.equal(diagram.edgeCount, 1);
  assert.match(diagram.mermaid, /^flowchart LR/);
  assert.match(diagram.mermaid, /n0\["src\/a\.ts"\]/);
  assert.match(diagram.mermaid, /n0 --> n1/);
});

test('studioSuiteRoutes HTTP endpoints serve artifacts, citations, research report, and repo diagram', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1-studio-route-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'index.ts'), `export const ok = true;\n`);

  const app = express();
  app.use(express.json());
  app.use(createStudioSuiteRoutes({ artifacts: new VersionedArtifactStore(), defaultRoot: () => dir }));
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const createRes = await fetch(`${base}/api/studio-suite/artifacts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Spec', kind: 'markdown', content: '# Hello' }),
  });
  assert.equal(createRes.status, 201);

  const badCite = await fetch(`${base}/api/studio-suite/citations/format`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Incomplete' }),
  });
  assert.equal(badCite.status, 422);

  const diagRes = await fetch(`${base}/api/studio-suite/repo-diagram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ workspaceRoot: dir }),
  });
  assert.equal(diagRes.status, 200);
  const diag = (await diagRes.json()) as { nodeCount: number; mermaid: string };
  assert.equal(diag.nodeCount, 1);
  assert.match(diag.mermaid, /flowchart LR/);
});
