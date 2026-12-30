import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url';
import mammoth from 'mammoth/mammoth.browser';
import { normalizeText, parseText } from './parser';
import { pageLayout, type PageLayout } from './pdflayout';
import type { ParsedCV } from './types';

(pdfjs as any).GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

async function extractPdf(buf: ArrayBuffer): Promise<string> {
  const doc = await (pdfjs as any).getDocument({ data: buf }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items as any[]).filter((i) => i.str !== undefined).map((i) => ({ s: i.str as string, x: i.transform[4] as number, y: i.transform[5] as number }));
    const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
    for (const it of items) {
      if (!it.s.trim()) continue;
      const line = lines.find((l) => Math.abs(l.y - it.y) <= 4);
      if (line) line.parts.push({ x: it.x, s: it.s });
      else lines.push({ y: it.y, parts: [{ x: it.x, s: it.s }] });
    }
    lines.sort((a, b) => b.y - a.y);
    pages.push(lines.map((l) => l.parts.sort((a, b) => a.x - b.x).map((x) => x.s).join(' ')).join('\n'));
  }
  return pages.join('\n');
}

/** Each page's positioned text and ruled lines, for reading tables (vacancy announcements) cell by cell. */
export async function extractPdfLayout(file: File): Promise<PageLayout[]> {
  const doc = await (pdfjs as any).getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: PageLayout[] = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push(await pageLayout(await doc.getPage(p), (pdfjs as any).OPS));
  return pages;
}

export async function extractText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  let raw: string;
  if (name.endsWith('.pdf')) raw = await extractPdf(await file.arrayBuffer());
  else if (name.endsWith('.docx')) raw = (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  else if (name.endsWith('.txt')) raw = await file.text();
  else throw new Error('Unsupported file type (use PDF, DOCX or TXT)');
  const text = normalizeText(raw);
  if (text.length < 30) throw new Error('No readable text found (likely a scanned image)');
  return text;
}

export async function parseFile(file: File, timeoutMs = 12000): Promise<{ text: string; parsed: ParsedCV }> {
  const work = (async () => {
    const text = await extractText(file);
    return { text, parsed: parseText(text, file.name) };
  })();
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Timed out reading file')), timeoutMs));
  return Promise.race([work, timeout]);
}
