import type { Root, RootContent, PhrasingContent } from 'mdast';

/** Turns an answer into a Word, Excel, PowerPoint or PDF file, on this computer. */
export type FileKind = 'docx' | 'xlsx' | 'pptx' | 'pdf' | 'md';

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  link?: string;
}
type Line = Run[];
export type Block =
  | { kind: 'heading'; level: number; line: Line }
  | { kind: 'text'; line: Line; quote: boolean }
  | { kind: 'item'; line: Line; depth: number; number?: number; list: number }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: Line[][] }
  | { kind: 'rule' };

export const plain = (line: Line) => line.map((run) => run.text).join('');
const okLink = (url: string) => (/^(https?|mailto):/i.test(url) ? url : undefined);

function runsOf(nodes: PhrasingContent[], style: Omit<Run, 'text'> = {}): Line {
  return nodes.flatMap((node): Line => {
    if (node.type === 'text') return [{ ...style, text: node.value }];
    if (node.type === 'inlineCode') return [{ ...style, code: true, text: node.value }];
    if (node.type === 'strong') return runsOf(node.children, { ...style, bold: true });
    if (node.type === 'emphasis') return runsOf(node.children, { ...style, italic: true });
    if (node.type === 'delete') return runsOf(node.children, { ...style, strike: true });
    if (node.type === 'link') return runsOf(node.children, { ...style, link: okLink(node.url) });
    if (node.type === 'break') return [{ ...style, text: '\n' }];
    if (node.type === 'image' && node.alt) return [{ ...style, text: node.alt }];
    if ('children' in node) return runsOf(node.children, style);
    return [];
  });
}

/** Reads the parts of an answer in the order that they are shown. */
export async function readBlocks(text: string): Promise<Block[]> {
  const [{ unified }, { default: parse }, { default: gfm }] = await Promise.all([import('unified'), import('remark-parse'), import('remark-gfm')]);
  const root = unified().use(parse).use(gfm).parse(text) as Root;
  const blocks: Block[] = [];
  let lists = 0;
  const walk = (nodes: RootContent[], depth: number, quote: boolean) => {
    for (const node of nodes) {
      if (node.type === 'heading') blocks.push({ kind: 'heading', level: node.depth, line: runsOf(node.children) });
      else if (node.type === 'paragraph') blocks.push({ kind: 'text', line: runsOf(node.children), quote });
      else if (node.type === 'code') blocks.push({ kind: 'code', text: node.value });
      else if (node.type === 'thematicBreak') blocks.push({ kind: 'rule' });
      else if (node.type === 'blockquote') walk(node.children, depth, true);
      else if (node.type === 'table') blocks.push({ kind: 'table', rows: node.children.map((row) => row.children.map((cell) => runsOf(cell.children))) });
      else if (node.type === 'list') {
        const list = (lists += 1);
        node.children.forEach((item, index) => {
          const [first, ...rest] = item.children;
          const starts = first?.type === 'paragraph';
          const box = typeof item.checked === 'boolean' ? [{ text: item.checked ? '☑ ' : '☐ ' }] : [];
          blocks.push({
            kind: 'item',
            depth,
            list,
            number: node.ordered ? (node.start ?? 1) + index : undefined,
            line: [...box, ...(starts ? runsOf(first.children) : [])],
          });
          walk(starts ? rest : item.children, depth + 1, quote);
        });
      }
    }
  };
  walk(root.children, 0, false);
  return blocks;
}

/** A name for the file: the first heading, or else how the text begins. */
export function titleOf(blocks: Block[]): string {
  const first = blocks.find((block) => block.kind === 'heading') ?? blocks.find((block) => block.kind === 'text' || block.kind === 'item');
  const words = first && 'line' in first ? plain(first.line) : '';
  const short = words.replace(/\s+/g, ' ').trim().split(' ').slice(0, 8).join(' ').slice(0, 60);
  return short.replace(/[.,:;!?]+$/, '') || 'Answer';
}

export const hasTable = (text: string) => /^\s*\|?.*\|.*\n\s*\|?\s*:?-{2,}/m.test(text);

// ---------------------------------------------------------------- Excel

/** "$1,200.50" and "12%" become numbers that Excel can add up. */
export function cellOf(text: string): { value: string | number; format?: string } {
  const value = text.trim();
  const match = value.match(/^(-|−)?([$€£])?(-|−)?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(%)?$/);
  // A leading zero is a code or a phone number, and very long numbers would lose digits.
  if (!match || /^0\d/.test(match[4]) || match[4].replace(/,/g, '').length > 15) return { value };
  const [, minus, sign, late, whole, part = '', percent] = match;
  const number = Number(whole.replace(/,/g, '') + part) * (minus || late ? -1 : 1);
  const decimals = part ? `.${'0'.repeat(part.length - 1)}` : '';
  const format = `${sign ? `"${sign}"` : ''}${whole.includes(',') || sign ? '#,##0' : '0'}${decimals}${percent ? '%' : ''}`;
  return { value: percent ? Number((number / 100).toPrecision(15)) : number, format: format === '0' ? undefined : format };
}

async function toExcel(blocks: Block[]): Promise<Blob> {
  const { default: write } = await import('write-excel-file/universal-single-thread');
  let name = '';
  const used = new Set<string>();
  const sheets = blocks.flatMap((block, at) => {
    if (block.kind === 'heading') name = plain(block.line);
    if (block.kind !== 'table') return [];
    // Excel allows 31 letters, not these signs, and each name once.
    const base = (name || `Table ${used.size + 1}`).replace(/[\\/?*[\]:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 27) || `Table ${at + 1}`;
    let sheet = base;
    for (let copy = 2; used.has(sheet.toLowerCase()); copy += 1) sheet = `${base} ${copy}`;
    used.add(sheet.toLowerCase());
    const cells = block.rows.map((row) => row.map((cell) => plain(cell)));
    const columns = cells[0].map((_, column) => ({ width: Math.min(60, Math.max(10, ...cells.map((row) => (row[column] ?? '').length + 3))) }));
    const data = cells.map((row, index) =>
      row.map((text) => {
        if (index === 0) return { value: text, type: String, fontWeight: 'bold' as const, backgroundColor: '#E8EEF7' };
        const { value, format } = cellOf(text);
        return typeof value === 'number' ? { value, type: Number, format } : { value, type: String, wrap: true };
      }),
    );
    return [{ sheet, data, columns, stickyRowsCount: 1 }];
  });
  if (!sheets.length) throw new Error('This answer has no table for a spreadsheet.');
  return write(sheets).toBlob();
}

// ---------------------------------------------------------------- Word

async function toWord(blocks: Block[], title: string): Promise<Blob> {
  const { AlignmentType, BorderStyle, Document, ExternalHyperlink, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import('docx');
  const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
  const write = (line: Line, bold?: boolean) =>
    line.flatMap((run): Array<InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>> => {
      const pieces = run.text.split('\n').map(
        (text, index) =>
          new TextRun({
            text,
            break: index ? 1 : undefined,
            bold: bold || run.bold,
            italics: run.italic,
            strike: run.strike,
            font: run.code ? 'Menlo' : undefined,
            style: run.link ? 'Hyperlink' : undefined,
          }),
      );
      return run.link ? [new ExternalHyperlink({ link: run.link, children: pieces })] : pieces;
    });
  const ordered = [...new Set(blocks.flatMap((block) => (block.kind === 'item' && block.number !== undefined ? [block.list] : [])))];
  const thin = { style: BorderStyle.SINGLE, size: 4, color: 'C9CED6' };
  const children = blocks.flatMap((block) => {
    switch (block.kind) {
      case 'heading':
        return [new Paragraph({ heading: HEADINGS[block.level - 1], children: write(block.line) })];
      case 'text':
        return [new Paragraph({ children: write(block.line), indent: block.quote ? { left: 480 } : undefined })];
      case 'item': {
        const level = Math.min(block.depth, 5);
        return [
          new Paragraph({
            children: write(block.line),
            spacing: { after: 60 },
            ...(block.number === undefined ? { bullet: { level } } : { numbering: { reference: `list-${block.list}`, level } }),
          }),
        ];
      }
      case 'code':
        return block.text.split('\n').map((text) => new Paragraph({ spacing: { after: 0 }, shading: { fill: 'F2F4F7' }, children: [new TextRun({ text, font: 'Menlo', size: 18 })] }));
      case 'rule':
        return [new Paragraph({ border: { bottom: thin }, children: [] })];
      case 'table':
        return [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            borders: { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin },
            rows: block.rows.map(
              (row, index) =>
                new TableRow({
                  tableHeader: index === 0,
                  children: row.map(
                    (cell) =>
                      new TableCell({
                        margins: { top: 60, bottom: 60, left: 110, right: 110 },
                        shading: index === 0 ? { fill: 'E8EEF7' } : undefined,
                        children: [new Paragraph({ spacing: { after: 0 }, children: write(cell, index === 0) })],
                      }),
                  ),
                }),
            ),
          }),
          new Paragraph({ children: [] }),
        ];
    }
  });
  const levels = (start: number) =>
    [0, 1, 2, 3, 4, 5].map((level) => ({
      level,
      start: level === 0 ? start : 1,
      format: LevelFormat.DECIMAL,
      text: `%${level + 1}.`,
      alignment: AlignmentType.START,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }));
  const startOf = (list: number) => (blocks.find((block) => block.kind === 'item' && block.list === list) as { number: number }).number;
  return Packer.toBlob(
    new Document({
      title,
      creator: 'U1 AI',
      styles: {
        default: {
          document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 140, line: 276 } } },
          heading1: { run: { size: 36, bold: true, color: '1B2430' }, paragraph: { spacing: { before: 240, after: 120 } } },
          heading2: { run: { size: 28, bold: true, color: '1B2430' }, paragraph: { spacing: { before: 220, after: 100 } } },
          heading3: { run: { size: 24, bold: true, color: '1B2430' }, paragraph: { spacing: { before: 180, after: 80 } } },
        },
      },
      numbering: { config: ordered.map((list) => ({ reference: `list-${list}`, levels: levels(startOf(list)) })) },
      sections: [{ children }],
    }),
  );
}

// ---------------------------------------------------------------- PowerPoint

export interface Slide {
  title: string;
  lines: Array<{ line: Line; depth: number; number?: number; bullet: boolean }>;
  table?: Line[][];
}

const LINES = 7;
const ROWS = 9;

/** Every heading starts a slide, and a long part goes on to the next one. */
export function slidesOf(blocks: Block[], title: string): Slide[] {
  const slides: Slide[] = [];
  let name = title;
  let open: Slide | undefined;
  let weight = 0;
  const start = () => {
    open = { title: name, lines: [] };
    weight = 0;
    slides.push(open);
    return open;
  };
  blocks.forEach((block) => {
    if (block.kind === 'heading') {
      name = plain(block.line);
      open = undefined;
      return;
    }
    if (block.kind === 'rule') return;
    if (block.kind === 'table') {
      const [head, ...rows] = block.rows;
      for (let from = 0; from === 0 || from < rows.length; from += ROWS) start().table = [head, ...rows.slice(from, from + ROWS)];
      open = undefined;
      return;
    }
    const line: Line = block.kind === 'code' ? [{ text: block.text.split('\n').slice(0, 12).join('\n'), code: true }] : block.line;
    if (!plain(line).trim()) return;
    const size = block.kind === 'code' ? Math.ceil(line[0].text.split('\n').length / 1.6) : Math.max(1, Math.ceil(plain(line).length / 95));
    if (!open || (weight && weight + size > LINES)) start();
    open!.lines.push({ line, bullet: block.kind === 'item', depth: block.kind === 'item' ? Math.min(block.depth, 3) : 0, number: block.kind === 'item' ? block.number : undefined });
    weight += size;

  });
  return slides;
}

async function toPowerPoint(blocks: Block[], title: string): Promise<Blob> {
  const { default: Pptx } = await import('pptxgenjs');
  const deck = new Pptx();
  deck.layout = 'LAYOUT_WIDE';
  deck.title = title;
  deck.author = 'U1 AI';
  const ink = '1B2430';
  const font = 'Calibri';
  const write = (line: Line, extra: object = {}) =>
    line.map((run, index) => ({
      text: run.text,
      options: {
        bold: run.bold,
        italic: run.italic,
        strike: run.strike,
        fontFace: run.code ? 'Menlo' : font,
        hyperlink: run.link ? { url: run.link } : undefined,
        ...(index === 0 ? extra : {}),
        breakLine: index === line.length - 1,
      },
    }));
  const cover = deck.addSlide();
  cover.background = { color: ink };
  cover.addText(title, { x: 0.9, y: 2.3, w: 11.5, h: 2.4, fontFace: font, fontSize: 44, bold: true, color: 'FFFFFF', valign: 'middle', fit: 'shrink' });
  for (const part of slidesOf(blocks, title)) {
    const slide = deck.addSlide();
    slide.addText(part.title, { x: 0.7, y: 0.45, w: 11.9, h: 0.9, fontFace: font, fontSize: 30, bold: true, color: ink, valign: 'middle', fit: 'shrink' });
    if (part.table) {
      slide.addTable(
        part.table.map((row, index) => row.map((cell) => ({ text: plain(cell), options: { bold: index === 0, fill: { color: index === 0 ? 'E8EEF7' : 'FFFFFF' } } }))),
        { x: 0.7, y: 1.6, w: 11.9, fontFace: font, fontSize: 16, color: ink, border: { type: 'solid', pt: 0.75, color: 'C9CED6' }, margin: 0.08 },
      );
    } else {
      slide.addText(
        part.lines.flatMap(({ line, bullet, depth, number }) =>
          write(line, { bullet: bullet ? (number === undefined ? true : { type: 'number', startAt: number }) : false, indentLevel: depth, paraSpaceAfter: 9 }),
        ),
        { x: 0.7, y: 1.5, w: 11.9, h: 5.4, fontSize: 20, color: ink, valign: 'top', fit: 'shrink' },
      );
    }
  }
  return (await deck.write({ outputType: 'blob' })) as Blob;
}

// ---------------------------------------------------------------- PDF, through the print window

const safe = (text: string) => text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!);

export function toPage(blocks: Block[], title: string): string {
  const write = (line: Line) =>
    line
      .map((run) => {
        let html = safe(run.text).replace(/\n/g, '<br>');
        if (run.code) html = `<code>${html}</code>`;
        if (run.bold) html = `<b>${html}</b>`;
        if (run.italic) html = `<i>${html}</i>`;
        if (run.strike) html = `<s>${html}</s>`;
        return run.link ? `<a href="${safe(run.link)}">${html}</a>` : html;
      })
      .join('');
  const body = blocks
    .map((block) => {
      if (block.kind === 'heading') return `<h${block.level}>${write(block.line)}</h${block.level}>`;
      if (block.kind === 'text') return `<p${block.quote ? ' class="quote"' : ''}>${write(block.line)}</p>`;
      if (block.kind === 'code') return `<pre>${safe(block.text)}</pre>`;
      if (block.kind === 'rule') return '<hr>';
      if (block.kind === 'item') return `<p class="item" style="margin-left:${8 + block.depth * 7}mm"><span>${block.number === undefined ? '•' : `${block.number}.`}</span>${write(block.line)}</p>`;
      const [head, ...rows] = block.rows;
      const cells = (row: Line[], tag: string) => `<tr>${row.map((cell) => `<${tag}>${write(cell)}</${tag}>`).join('')}</tr>`;
      return `<table><thead>${cells(head, 'th')}</thead><tbody>${rows.map((row) => cells(row, 'td')).join('')}</tbody></table>`;
    })
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${safe(title)}</title><style>
@page{margin:20mm}body{margin:0;font:11pt/1.55 -apple-system,"Helvetica Neue",Arial,sans-serif;color:#1b2430}
h1,h2,h3,h4,h5,h6{margin:1.2em 0 .4em;line-height:1.25;break-after:avoid}h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}h4,h5,h6{font-size:11pt}
p{margin:0 0 .7em}.item{position:relative;margin-bottom:.35em}.item span{position:absolute;right:calc(100% + 2mm);white-space:nowrap}.quote{padding-left:5mm;border-left:.6mm solid #c9ced6}
table{width:100%;margin:.8em 0 1.2em;border-collapse:collapse}th,td{padding:2mm 3mm;border:.25mm solid #c9ced6;text-align:left;vertical-align:top}th{background:#e8eef7}tr{break-inside:avoid}
code,pre{font:9.5pt/1.5 Menlo,monospace}pre{padding:3mm 4mm;background:#f2f4f7;white-space:pre-wrap;overflow-wrap:anywhere}hr{border:0;border-top:.25mm solid #c9ced6}a{color:#1f5fbf}
*{print-color-adjust:exact;-webkit-print-color-adjust:exact}</style></head><body>${body}</body></html>`;
}

function print(page: string): Promise<void> {
  return new Promise((done, fail) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
    frame.title = 'Page to print';
    frame.srcdoc = page;
    frame.onload = () => {
      const view = frame.contentWindow;
      if (!view) return fail(new Error('The print window could not be opened.'));
      view.onafterprint = () => setTimeout(() => frame.remove(), 500);
      view.focus();
      view.print();
      done();
    };
    document.body.append(frame);
  });
}

// ---------------------------------------------------------------- saving

export async function makeFile(text: string, kind: Exclude<FileKind, 'pdf'>): Promise<{ name: string; blob: Blob }> {
  const blocks = await readBlocks(text);
  const title = titleOf(blocks);
  const makers = {
    docx: () => toWord(blocks, title),
    xlsx: () => toExcel(blocks),
    pptx: () => toPowerPoint(blocks, title),
    md: () => new Blob([text], { type: 'text/markdown;charset=utf-8' }),
  };
  const blob = await makers[kind]();
  return { name: `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Answer'}.${kind}`, blob };
}

/** Saves the file, and returns its name. A PDF goes through the print window, which has "Save as PDF". */
export async function saveAs(text: string, kind: FileKind): Promise<string | undefined> {
  if (kind === 'pdf') {
    const blocks = await readBlocks(text);
    await print(toPage(blocks, titleOf(blocks)));
    return undefined;
  }
  const { name, blob } = await makeFile(text, kind);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return name;
}
