// Positioned text and ruled lines of a PDF page, so tables can be read cell by cell instead of as interleaved lines.
// Pure (takes a pdf.js page and its OPS table): runs in the browser and in Node tests alike.

export interface TextPiece { s: string; x: number; y: number; w: number; h: number }
/** An axis-aligned ruled line: horizontal when y1 === y2, vertical when x1 === x2. */
export interface Rule { x1: number; y1: number; x2: number; y2: number }
export interface PageLayout { pieces: TextPiece[]; hRules: Rule[]; vRules: Rule[] }

type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const apply = (m: M, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

const THIN = 2.5; // a filled rectangle thinner than this (pt) is a drawn line, e.g. a table border

export async function pageLayout(page: any, OPS: Record<string, number>): Promise<PageLayout> {
  const content = await page.getTextContent();
  const pieces: TextPiece[] = (content.items as any[])
    .filter((i) => typeof i.str === 'string' && i.str.length)
    .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height || Math.hypot(i.transform[2], i.transform[3]) }));

  const hRules: Rule[] = [];
  const vRules: Rule[] = [];
  const addRect = (ctm: M, x: number, y: number, w: number, h: number, stroked: boolean) => {
    const [ax, ay] = apply(ctm, x, y);
    const [bx, by] = apply(ctm, x + w, y + h);
    const [x1, x2, y1, y2] = [Math.min(ax, bx), Math.max(ax, bx), Math.min(ay, by), Math.max(ay, by)];
    if (y2 - y1 <= THIN && x2 - x1 > THIN) hRules.push({ x1, x2, y1: (y1 + y2) / 2, y2: (y1 + y2) / 2 });
    else if (x2 - x1 <= THIN && y2 - y1 > THIN) vRules.push({ x1: (x1 + x2) / 2, x2: (x1 + x2) / 2, y1, y2 });
    else if (stroked) { // a stroked box: its four edges are lines
      hRules.push({ x1, x2, y1, y2: y1 }, { x1, x2, y1: y2, y2 });
      vRules.push({ x1, x2: x1, y1, y2 }, { x1: x2, x2, y1, y2 });
    }
  };
  const addSeg = (ctm: M, [x0, y0]: number[], [x1, y1]: number[]) => {
    const [ax, ay] = apply(ctm, x0, y0);
    const [bx, by] = apply(ctm, x1, y1);
    if (Math.abs(ay - by) < 0.5 && Math.abs(ax - bx) > THIN) hRules.push({ x1: Math.min(ax, bx), x2: Math.max(ax, bx), y1: ay, y2: ay });
    else if (Math.abs(ax - bx) < 0.5 && Math.abs(ay - by) > THIN) vRules.push({ x1: ax, x2: ax, y1: Math.min(ay, by), y2: Math.max(ay, by) });
  };

  const ops = await page.getOperatorList();
  let ctm: M = [1, 0, 0, 1, 0, 0];
  const stack: M[] = [];
  let path: { rects: number[][]; segs: number[][][] } = { rects: [], segs: [] };
  const paint = (stroked: boolean) => {
    path.rects.forEach(([x, y, w, h]) => addRect(ctm, x, y, w, h, stroked));
    if (stroked) path.segs.forEach(([a, b]) => addSeg(ctm, a, b));
    path = { rects: [], segs: [] };
  };
  const fills = new Set([OPS.fill, OPS.eoFill]);
  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  ops.fnArray.forEach((fn: number, i: number) => {
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args as M);
    else if (fn === OPS.constructPath) {
      const [sub, coords] = args as [number[], number[]];
      let k = 0;
      let cur: number[] = [0, 0];
      let start: number[] = [0, 0];
      for (const op of sub) {
        if (op === OPS.rectangle) { path.rects.push(coords.slice(k, k + 4)); k += 4; }
        else if (op === OPS.moveTo) { cur = start = coords.slice(k, k + 2); k += 2; }
        else if (op === OPS.lineTo) { const nxt = coords.slice(k, k + 2); path.segs.push([cur, nxt]); cur = nxt; k += 2; }
        else if (op === OPS.curveTo) { cur = coords.slice(k + 4, k + 6); k += 6; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { cur = coords.slice(k + 2, k + 4); k += 4; }
        else if (op === OPS.closePath) { path.segs.push([cur, start]); cur = start; }
      }
    } else if (fills.has(fn)) paint(false);
    else if (strokes.has(fn)) paint(true);
    else if (fn === OPS.endPath) path = { rects: [], segs: [] };
  });
  return { pieces, hRules, vRules };
}
