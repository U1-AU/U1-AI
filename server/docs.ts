import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

function decodePdfLiteral(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextFromPdfBuffer(buf: Buffer): string {
  const chunks: string[] = [];
  const latin = buf.toString('latin1');

  const collectOps = (content: string) => {
    // Extract (text) Tj strings and [(a) -10 (b)] TJ arrays
    const tjArrayRe = /\[((?:[^[\]]|\([^)]*\))*?)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tjArrayRe.exec(content)) !== null) {
      const inner = m[1];
      const strRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
      let sm: RegExpExecArray | null;
      let line = '';
      while ((sm = strRe.exec(inner)) !== null) {
        line += decodePdfLiteral(sm[1]);
      }
      if (line.trim()) chunks.push(line);
    }
    const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    while ((m = tjRe.exec(content)) !== null) {
      const txt = decodePdfLiteral(m[1]).trim();
      if (txt) chunks.push(txt);
    }
  };

  // Decompress FlateDecode streams inside the PDF
  let searchPos = 0;
  while (searchPos < latin.length) {
    const startIdx = latin.indexOf('stream', searchPos);
    if (startIdx < 0) break;
    const endIdx = latin.indexOf('endstream', startIdx + 6);
    if (endIdx < 0) break;
    let dataStart = startIdx + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;
    let dataEnd = endIdx;
    while (dataEnd > dataStart && (latin[dataEnd - 1] === '\n' || latin[dataEnd - 1] === '\r')) {
      dataEnd -= 1;
    }
    const rawStream = buf.subarray(dataStart, dataEnd);
    try {
      const inflated = zlib.inflateSync(rawStream).toString('latin1');
      if (inflated.includes('Tj') || inflated.includes('TJ')) {
        collectOps(inflated);
      }
    } catch {
      const plain = rawStream.toString('latin1');
      if (plain.includes('Tj') || plain.includes('TJ')) {
        collectOps(plain);
      }
    }
    searchPos = endIdx + 9;
    if (chunks.length > 5000) break;
  }

  return chunks
    .join(' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractDocumentText(filename: string, base64Data: string): string {
  const ext = path.extname(filename).toLowerCase();
  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length === 0) throw new Error('Uploaded file is empty.');
  if (buf.length > 10 * 1024 * 1024) throw new Error('File too large (10 MB max for offline indexing).');

  if (ext === '.pdf') {
    const text = extractTextFromPdfBuffer(buf);
    if (text.length < 15) {
      throw new Error(
        'Could not extract text from this PDF (it may be scanned images or encrypted). Export as TXT/MD or run OCR first.',
      );
    }
    return text.slice(0, 75_000);
  }

  if (ext === '.rtf' || ext === '.doc' || ext === '.docx' || ext === '.odt') {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'u1ai-doc-'));
    const safeName = `input${ext}`;
    const tmpPath = path.join(tmpDir, safeName);
    try {
      fs.writeFileSync(tmpPath, buf);
      const out = execFileSync('/usr/bin/textutil', ['-convert', 'txt', '-stdout', tmpPath], {
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
        timeout: 12_000,
      });
      const clean = out.trim();
      if (clean.length < 10) throw new Error('No readable text found in document.');
      return clean.slice(0, 75_000);
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }

  const text = buf.toString('utf8').trim();
  if (text.length < 10) throw new Error('Document needs at least 10 readable characters.');
  return text.slice(0, 75_000);
}
