// Shrinks a supporting document to the candidate's per-file limit (e.g. 300 KB) in the browser before upload,
// without going below a readable size. Files already within the limit are uploaded untouched.
//   images: re-encoded as JPEG at the largest size that fits; never below ~1150 px on the long side (about 130 dpi
//           for an A4 page), switching to greyscale only as a last resort
//   PDFs:   each page re-drawn at 125-150 dpi into a new PDF of JPEG pages (scanned PDFs shrink a lot)
// When even the smallest readable version is too large, it refuses with advice rather than uploading an unreadable file.
import * as pdfjs from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url';

(pdfjs as any).GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PreparedFile { dataUrl: string; size: number; fileName: string; originalSize: number; compressed: boolean }

const IMAGE_SIDES = [2200, 1900, 1650, 1400, 1150]; // long side in px; 1150 px is the readability floor
const QUALITIES = [0.82, 0.72, 0.62, 0.52];
const PDF_WIDTHS = [1240, 1100, 1030]; // page width in px: 150, ~133 and ~125 dpi on A4
const MAX_PDF_PAGES = 10;

export const fmtKb = (n: number) => (n >= 1024 * 1024 ? `${+(n / 1024 / 1024).toFixed(1)} MB` : n <= 0 ? '0 KB' : `${Math.max(1, Math.round(n / 1024))} KB`);

const readDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('Could not read the file'));
  r.readAsDataURL(blob);
});
const toJpeg = (canvas: HTMLCanvasElement, q: number) => new Promise<Blob>((resolve, reject) =>
  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not compress the file'))), 'image/jpeg', q));

function greyscale(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const ctx = out.getContext('2d')!;
  ctx.filter = 'grayscale(1)';
  ctx.drawImage(canvas, 0, 0);
  return out;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image')); };
    img.src = url;
  });
}

async function compressImage(file: File, maxBytes: number): Promise<Blob> {
  const img = await loadImage(file);
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  const sides = [...new Set(IMAGE_SIDES.map((s) => Math.min(s, long)))];
  for (const grey of [false, true]) {
    for (const side of sides) {
      const scale = side / long;
      let canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff'; // transparent PNG areas become white, not black
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      if (grey) canvas = greyscale(canvas);
      for (const q of QUALITIES) {
        const blob = await toJpeg(canvas, q);
        if (blob.size <= maxBytes) return blob;
      }
    }
  }
  throw new Error(`This image is too large to shrink to ${fmtKb(maxBytes)} and stay readable. Crop it to just the document, or take the photo again from closer, and upload again.`);
}

/** A minimal PDF whose pages are the given JPEG images, each sized to its original page (in points). */
async function jpegPdf(pages: { jpeg: Blob; width: number; height: number; pw: number; ph: number }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (p: Uint8Array) => { parts.push(p as Uint8Array<ArrayBuffer>); length += p.length; };
  const text = (s: string) => push(enc.encode(s));
  const obj = (n: number) => { offsets[n] = length; };
  text('%PDF-1.4\n');
  const n = pages.length;
  obj(1); text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  obj(2); text(`2 0 obj\n<< /Type /Pages /Count ${n} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>\nendobj\n`);
  for (let i = 0; i < n; i++) {
    const p = pages[i];
    const [page, content, image] = [3 + i * 3, 4 + i * 3, 5 + i * 3];
    const w = p.pw.toFixed(2), h = p.ph.toFixed(2);
    obj(page); text(`${page} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>\nendobj\n`);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    obj(content); text(`${content} 0 obj\n<< /Length ${draw.length} >>\nstream\n${draw}\nendstream\nendobj\n`);
    const data = new Uint8Array(await p.jpeg.arrayBuffer());
    obj(image); text(`${image} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${data.length} >>\nstream\n`);
    push(data); text('\nendstream\nendobj\n');
  }
  const total = 3 + n * 3;
  const xref = length;
  text(`xref\n0 ${total}\n0000000000 65535 f \n${offsets.slice(1, total).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  text(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function compressPdf(file: File, maxBytes: number): Promise<Blob> {
  let doc: any;
  try { doc = await (pdfjs as any).getDocument({ data: await file.arrayBuffer() }).promise; } catch {
    throw new Error('This PDF could not be read. Check that it opens on your device, or upload a photo of the document instead.');
  }
  if (doc.numPages > MAX_PDF_PAGES) {
    throw new Error(`This PDF has ${doc.numPages} pages, too many to fit in ${fmtKb(maxBytes)} and stay readable. Upload only the pages needed (at most ${MAX_PDF_PAGES}).`);
  }
  for (const width of PDF_WIDTHS) {
    const canvases: { canvas: HTMLCanvasElement; pw: number; ph: number }[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      canvases.push({ canvas, pw: base.width, ph: base.height });
    }
    for (const grey of [false, true]) {
      const pages = grey ? canvases.map((c) => ({ ...c, canvas: greyscale(c.canvas) })) : canvases;
      for (const q of QUALITIES) {
        const jpegs = await Promise.all(pages.map((c) => toJpeg(c.canvas, q)));
        if (jpegs.reduce((a, b) => a + b.size, 0) + 2048 * pages.length > maxBytes) continue;
        const pdf = await jpegPdf(jpegs.map((jpeg, i) => ({ jpeg, width: pages[i].canvas.width, height: pages[i].canvas.height, pw: pages[i].pw, ph: pages[i].ph })));
        if (pdf.size <= maxBytes) return pdf;
      }
    }
  }
  throw new Error(`This PDF is too large to shrink to ${fmtKb(maxBytes)} and stay readable${doc.numPages > 1 ? ` (it has ${doc.numPages} pages)` : ''}. Upload fewer pages, or scan it again in black and white at 150 dpi.`);
}

/** The file as it will be uploaded: untouched when within maxBytes, otherwise compressed (or an Error explaining why not). */
export async function prepareDocument(file: File, maxBytes: number): Promise<PreparedFile> {
  if (file.size <= maxBytes) return { dataUrl: await readDataUrl(file), size: file.size, fileName: file.name, originalSize: file.size, compressed: false };
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const blob = isPdf ? await compressPdf(file, maxBytes) : await compressImage(file, maxBytes);
  const fileName = isPdf ? file.name : file.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg';
  return { dataUrl: await readDataUrl(blob), size: blob.size, fileName, originalSize: file.size, compressed: true };
}
