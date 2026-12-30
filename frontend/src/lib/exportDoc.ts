const CSS = `body{font-family:Arial,sans-serif;font-size:12pt;color:#000}h1,h2,h3{margin:6px 0}table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:4px 6px;text-align:left}.line{border-bottom:1px dotted #000;display:inline-block;min-width:200px}`;

/** Replace local image URLs with embedded data URIs so the downloaded file is self-contained. */
async function embedImages(html: string): Promise<string> {
  const urls = [...new Set([...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:')))];
  let out = html;
  for (const url of urls) {
    try {
      const blob = await (await fetch(url)).blob();
      const data: string = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.onerror = rej;
        r.readAsDataURL(blob);
      });
      out = out.split(`src="${url}"`).join(`src="${data}"`);
    } catch { /* keep the original link if the image can't be read */ }
  }
  return out;
}

/** Word (.doc) export: HTML in an application/msword blob with embedded CSS and a BOM. */
export async function exportWord(html: string, filename: string) {
  const body = await embedImages(html);
  const doc = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;
  const blob = new Blob(['﻿' + doc], { type: 'application/msword' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename.replace(/[^\w.-]+/g, '_') + '.doc';
  a.click();
  URL.revokeObjectURL(a.href);
}

export const printArea = () => window.print();

/**
 * Print (or save as PDF) just the contents of el, e.g. the forms in a dialog. A copy is printed on its own: printing
 * the page itself repeats a fixed-position dialog on every sheet, so one form came out many times.
 */
export async function printElement(el: HTMLElement | null) {
  if (!el) return;
  document.getElementById('print-root')?.remove();
  const copy = document.createElement('div');
  copy.id = 'print-root';
  copy.innerHTML = el.innerHTML;
  document.body.appendChild(copy);
  document.body.classList.add('printing');
  await Promise.all([...copy.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined))); // photos in place first
  const done = () => {
    copy.remove();
    document.body.classList.remove('printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
