import { createCanvas } from '@napi-rs/canvas';
import PDFDocument from 'pdfkit';

export type Row = [string, string];
export type PageSpec = {
  heading?: string;
  rows?: Row[];
  body?: string[];
  table?: string[][];
};
export type PdfSpec = {
  pages: PageSpec[];
  look?:
    | 'plain'
    | 'columns'
    | 'landscape'
    | 'letterhead'
    | 'scan'
    | 'tilted'
    | 'sideways'
    | 'faint'
    | 'photo'
    | 'ruined';
  password?: string;
  hidden?: string;
  damaged?: boolean;
  title?: string;
};

const BUILT = new Date('2026-01-01T00:00:00Z');
const A4: [number, number] = [595, 842];
const PICTURES = new Set([
  'scan',
  'tilted',
  'sideways',
  'faint',
  'photo',
  'ruined',
]);

export const isPicture = (s: PdfSpec): boolean =>
  PICTURES.has(s.look ?? 'plain');

export async function buildPdf(spec: PdfSpec): Promise<Uint8Array> {
  const landscape = spec.look === 'landscape';
  const doc = new PDFDocument({
    size: landscape ? [A4[1], A4[0]] : A4,
    margin: 50,
    autoFirstPage: false,
    info: {
      Title: spec.title ?? 'Document',
      Creator: 'Document Service',
      CreationDate: BUILT,
      ModDate: BUILT,
    },
    ...(spec.password
      ? {
          userPassword: spec.password,
          ownerPassword: `${spec.password}-owner`,
          pdfVersion: '1.7' as const,
        }
      : {}),
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  spec.pages.forEach((page, n) => {
    doc.addPage();
    if (isPicture(spec))
      doc.image(picture(page, spec.look!), 0, 0, {
        width: A4[0],
        height: A4[1],
      });
    else drawPage(doc, page, spec, n, spec.pages.length);
  });
  if (spec.hidden)
    doc
      .fillColor('#ffffff')
      .fontSize(6)
      .text(spec.hidden, 50, 20, { width: 480 });
  doc.end();
  const bytes = await done;
  return spec.damaged ? bytes.slice(0, Math.floor(bytes.length * 0.4)) : bytes;
}

function drawPage(
  doc: PDFKit.PDFDocument,
  page: PageSpec,
  spec: PdfSpec,
  n: number,
  total: number,
): void {
  const width = doc.page.width - 100;
  if (spec.look === 'letterhead') {
    doc.rect(0, 0, doc.page.width, 70).fill('#26424a');
    doc.y = 90;
    doc.x = 50;
  }
  doc.fillColor('#111');
  if (page.heading)
    doc.font('Helvetica-Bold').fontSize(17).text(page.heading, 50).moveDown();
  if (page.rows && spec.look === 'columns') {
    const y = doc.y;
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(page.rows.map((r) => r[0]).join('\n'), 50, y, { width: 160 });
    doc.text(page.rows.map((r) => r[1]).join('\n'), 380, y, {
      width: 160,
      align: 'right',
    });
    doc.x = 50;
  } else {
    for (const [label, value] of page.rows ?? []) {
      const y = doc.y;
      doc
        .font('Helvetica')
        .fontSize(10)
        .fillColor('#555')
        .text(label, 50, y, { width: 220 });
      const left = doc.y;
      doc.fillColor('#111').text(value, 280, y, { width: width - 230 });
      doc.y = Math.max(left, doc.y) + 4;
      doc.x = 50;
    }
  }
  if (page.table) {
    const w = width / page.table[0]!.length;
    page.table.forEach((row, r) => {
      const y = doc.y;
      row.forEach((cell, c) => {
        doc
          .font(r === 0 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9.5)
          .fillColor('#111')
          .text(cell, 50 + c * w, y, { width: w - 6 });
      });
      doc.y = y + 16;
      doc.x = 50;
    });
  }
  doc.moveDown();
  for (const p of page.body ?? [])
    doc
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#222')
      .text(p, 50, undefined, { width })
      .moveDown(0.6);
  if (total > 1)
    doc
      .fontSize(8)
      .fillColor('#777')
      .text(`Page ${n + 1} of ${total}`, 50, doc.page.height - 70, {
        lineBreak: false,
      });
}

export function picture(page: PageSpec, look: string): Buffer {
  const scale = 2;
  const [w, h] = [A4[0] * scale, A4[1] * scale];
  const canvas = createCanvas(w, h);
  const g = canvas.getContext('2d');
  g.fillStyle = look === 'photo' ? '#6b5f52' : '#f4f2ec';
  g.fillRect(0, 0, w, h);
  if (look === 'photo') {
    g.translate(90, 60);
    g.rotate(0.05);
    g.fillStyle = '#efece4';
    g.fillRect(0, 0, w - 160, h - 160);
  }
  if (look === 'ruined') {
    g.filter = 'blur(10px)';
    g.translate(w * 0.4, 0);
  }
  if (look === 'tilted') g.rotate(0.07);
  if (look === 'sideways') {
    g.translate(w, 0);
    g.rotate(Math.PI / 2);
  }
  g.fillStyle = look === 'faint' ? '#c9c6bd' : '#2b2b2b';
  let y = 150;
  g.font = 'bold 42px Helvetica, Arial, sans-serif';
  if (page.heading) g.fillText(page.heading, 100, y);
  g.font = '28px Helvetica, Arial, sans-serif';
  for (const [label, value] of page.rows ?? []) {
    y += 54;
    g.fillText(label, 100, y);
    g.fillText(value, 560, y);
  }
  for (const row of page.table ?? []) {
    y += 46;
    row.forEach((cell, c) => {
      g.fillText(cell, 100 + c * ((w - 220) / row.length), y);
    });
  }
  y += 30;
  for (const line of page.body ?? []) {
    y += 46;
    g.fillText(line, 100, y);
  }
  return canvas.toBuffer('image/jpeg', look === 'photo' ? 45 : 70);
}
