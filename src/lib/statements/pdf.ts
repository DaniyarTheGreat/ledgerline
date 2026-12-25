/**
 * Reads the text of a PDF on the device and groups it into rows. The PDF library is loaded
 * only when a statement is imported, so it does not slow down opening the app.
 */
import type { PdfRow } from './types';

const MAX_PAGES = 60;

interface TextItemLike {
  str: string;
  transform: number[];
}

/** Items whose baselines are within two points of each other form one row, read left to right. */
export function groupRows(items: TextItemLike[], page: number): PdfRow[] {
  const rows: PdfRow[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const y = Math.round(it.transform[5]);
    let row = rows.find((r) => Math.abs(r.y - y) <= 2);
    if (!row) rows.push((row = { page, y, cells: [] }));
    row.cells.push({ x: Math.round(it.transform[4]), text: it.str });
  }
  for (const r of rows) r.cells.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => b.y - a.y);
}

export async function rowsFromPdf(data: ArrayBuffer): Promise<PdfRow[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(data), disableFontFace: true, useSystemFonts: true });
  const doc = await task.promise;
  try {
    const rows: PdfRow[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      rows.push(...groupRows(content.items as TextItemLike[], p));
    }
    return rows;
  } finally {
    await task.destroy();
  }
}
