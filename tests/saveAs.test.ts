import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { cellOf, hasTable, makeFile, readBlocks, slidesOf, titleOf, toPage } from '../src/lib/saveAs.ts';

const TEXT = `# Budget for March: plan

Some **bold**, *slanted* and \`code\` text with a [link](https://example.com) and a [bad one](javascript:alert(1)).

3. Third
4. Fourth
   - Deeper

| Item | Cost | Share |
| --- | --- | --- |
| Rent & bills | $1,200.50 | 40% |
| =HYPERLINK("x") | -30 | 0012 |

## Next steps

- [x] Call the bank

\`\`\`js
if (a < b) run();
\`\`\`
`;
const open = async (kind: 'docx' | 'xlsx' | 'pptx') => {
  const { name, blob } = await makeFile(TEXT, kind);
  return { name, files: Object.fromEntries(Object.entries(unzipSync(new Uint8Array(await blob.arrayBuffer()))).map(([path, data]) => [path, strFromU8(data)])) };
};

test('Only real numbers become numbers in a spreadsheet', () => {
  assert.deepEqual(cellOf('$1,200.50'), { value: 1200.5, format: '"$"#,##0.00' });
  assert.deepEqual(cellOf('-$5'), { value: -5, format: '"$"#,##0' });
  assert.deepEqual(cellOf('12.5%'), { value: 0.125, format: '0.0%' });
  assert.deepEqual(cellOf('42'), { value: 42, format: undefined });
  for (const text of ['0412 345 678', '0012', '2026-12-22', '1,2', '12 kg', '', '12345678901234567890']) assert.equal(typeof cellOf(text).value, 'string', text);
});

test('An answer becomes a Word document', async () => {
  const { name, files } = await open('docx');
  assert.equal(name, 'Budget for March plan.docx');
  const body = files['word/document.xml'];
  assert.match(body, /Heading1/);
  assert.match(body, /Rent &amp; bills/);
  assert.match(body, /if \(a &lt; b\) run\(\);/);
  assert.match(files['word/_rels/document.xml.rels'], /https:\/\/example\.com/);
  assert.ok(!JSON.stringify(files).includes('javascript:'));
  // The list goes on from 3, as it was written.
  assert.match(files['word/numbering.xml'], /<w:start w:val="3"\/>/);
});

test('Tables become sheets, and text never becomes a formula', async () => {
  const { files } = await open('xlsx');
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(files['xl/workbook.xml'], /name="Budget for March plan"/);
  assert.match(sheet, /<v>1200\.5<\/v>/);
  assert.match(sheet, /<v>0\.4<\/v>/);
  assert.ok(!/<f[ >]/.test(sheet));
  await assert.rejects(makeFile('No table here', 'xlsx'), /no table/);
});

test('Headings become slides, and long parts go on to the next', async () => {
  const { files } = await open('pptx');
  assert.ok(files['ppt/slides/slide1.xml'].includes('Budget for March: plan'));
  assert.ok(Object.values(files).some((file) => file.includes('Call the bank')));
  const long = slidesOf(await readBlocks(`## Many\n${Array.from({ length: 20 }, (_, i) => `- Point ${i}`).join('\n')}`), 'x');
  assert.deepEqual(long.map((slide) => slide.lines.length), [7, 7, 6]);
  assert.ok(long.every((slide) => slide.title === 'Many'));
});

test('A page to print shows text as text', async () => {
  const blocks = await readBlocks('# <script>bad()</script>\n\nHello <img src=x onerror=bad()> [x](javascript:bad())');
  const page = toPage(blocks, titleOf(blocks));
  assert.ok(!/<script|<img|href="javascript/.test(page));
  assert.ok(hasTable('a | b\n--- | ---\n1 | 2'));
  assert.ok(!hasTable('No table\n\n---\n\nhere'));
});
