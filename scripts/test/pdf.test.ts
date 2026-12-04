import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { buildPdf, type PdfDef, pdfText } from '../pdf.ts';

const def: PdfDef = {
  file: 'x.pdf',
  kind: 'text',
  pages: [
    {
      heading: 'Bill',
      rows: [['Amount due', '$12.00']],
      body: ['Pay by Friday.'],
    },
  ],
};

test('building twice gives identical bytes', async () => {
  for (const kind of ['text', 'scan', 'unreadable'] as const) {
    expect(
      Buffer.from(await buildPdf({ ...def, kind })).equals(
        Buffer.from(await buildPdf({ ...def, kind })),
      ),
    ).toBe(true);
  }
});

test('a text PDF has its words, a page at a time', async () => {
  const bytes = await buildPdf({
    ...def,
    pages: [...def.pages, { heading: 'Two', rows: [], body: ['Second page.'] }],
  });
  const text = await pdfText(bytes);
  for (const want of [
    'Bill',
    'Amount due',
    '$12.00',
    'Pay by Friday.',
    'Second page.',
  ])
    expect(text).toContain(want);
});

test.each(['scan', 'unreadable'] as const)(
  'a %s PDF has no text layer but is not empty',
  async (kind) => {
    const bytes = await buildPdf({ ...def, kind });
    expect((await pdfText(bytes)).trim()).toBe('');
    expect(bytes.byteLength).toBeGreaterThan(5_000);
  },
);

const built = (file: string) =>
  pdfText(
    new Uint8Array(
      readFileSync(new URL(`../../seed/pdf/${file}`, import.meta.url)),
    ),
  );

test('the renewal offer holds both prices and the card, and not what was really paid', async () => {
  const text = await built('tallowwood-2026-renewal-offer.pdf');
  for (const want of ['$495.10', '$431.90', '4417', '27 March 2026'])
    expect(text).toContain(want);
  expect(text).not.toContain('$412.60');
});

test("last year's offer shows how $431.90 became $412.60", async () => {
  const text = await built('tallowwood-2025-renewal-offer.pdf');
  for (const want of ['$431.90', '$19.30', '$412.60'])
    expect(text).toContain(want);
});
