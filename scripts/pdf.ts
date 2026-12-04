import { createCanvas } from '@napi-rs/canvas';
import { getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PDFDocument from 'pdfkit';

export type PdfPage = {
  heading: string;
  rows: [string, string][];
  body: string[];
};
export type PdfDef = {
  file: string;
  kind: 'text' | 'scan' | 'unreadable';
  title?: string;
  pages: PdfPage[];
};

const BUILT = new Date('2026-01-01T00:00:00Z');
const A4 = { width: 595, height: 842 };
const MARGIN = 56;

export async function buildPdf(def: PdfDef): Promise<Uint8Array> {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    autoFirstPage: false,
    info: {
      Title: def.title ?? def.pages[0]?.heading ?? '',
      Creator: 'Document Service',
      CreationDate: BUILT,
      ModDate: BUILT,
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  for (const page of def.pages) {
    doc.addPage();
    if (def.kind === 'text') drawText(doc, page);
    else
      doc.image(drawImage(page, def.kind === 'unreadable'), 0, 0, {
        width: A4.width,
        height: A4.height,
      });
  }
  doc.end();
  return done;
}

function drawText(doc: PDFKit.PDFDocument, page: PdfPage): void {
  doc.font('Helvetica-Bold').fontSize(18).text(page.heading).moveDown();
  for (const [label, value] of page.rows) {
    const y = doc.y;
    doc
      .font('Helvetica')
      .fontSize(10.5)
      .fillColor('#555')
      .text(label, MARGIN, y, { width: 220 });
    const left = doc.y;
    doc.fillColor('#111').text(value, MARGIN + 230, y, { width: 250 });
    doc.y = Math.max(left, doc.y) + 5;
    doc.x = MARGIN;
  }
  doc.moveDown();
  for (const p of page.body)
    doc
      .font('Helvetica')
      .fontSize(10.5)
      .fillColor('#222')
      .text(p, MARGIN)
      .moveDown(0.7);
}

function drawImage(page: PdfPage, unreadable: boolean): Buffer {
  const scale = 2;
  const w = A4.width * scale;
  const h = A4.height * scale;
  const canvas = createCanvas(w, h);
  const g = canvas.getContext('2d');
  g.fillStyle = '#f1efe9';
  g.fillRect(0, 0, w, h);
  if (unreadable) {
    g.filter = 'blur(9px)';
    g.translate(w * 0.4, h * 0.1);
  }
  g.rotate(0.012);
  g.fillStyle = '#333';
  g.font = 'bold 44px Helvetica, Arial, sans-serif';
  let y = 160;
  g.fillText(page.heading, 110, y);
  g.font = '28px Helvetica, Arial, sans-serif';
  for (const [label, value] of page.rows) {
    y += 56;
    g.fillText(label, 110, y);
    g.fillText(value, 600, y);
  }
  y += 40;
  for (const line of page.body) {
    y += 48;
    g.fillText(line, 110, y);
  }
  return canvas.toBuffer('image/jpeg', 60);
}

export async function readPdf(
  bytes: Uint8Array,
): Promise<{ text: string; metadata: string }> {
  const loading = getDocument({
    data: bytes.slice(),
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const doc = await loading.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    }
    const { info } = await doc.getMetadata();
    return { text: pages.join('\n'), metadata: JSON.stringify(info) };
  } finally {
    await loading.destroy();
  }
}

export async function pdfText(bytes: Uint8Array): Promise<string> {
  return (await readPdf(bytes)).text;
}
