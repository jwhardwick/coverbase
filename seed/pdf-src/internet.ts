import type { PdfDef } from '../../scripts/pdf.ts';

const bill = (price: string, lines: [string, string][]): PdfDef => ({
  file: `fernlink-${price}.pdf`,
  kind: 'text',
  title: 'Tax invoice',
  pages: [
    {
      heading: 'Fernlink tax invoice',
      rows: [
        ['Customer', 'Robin Ellery'],
        ['Plan', 'Home Fast'],
        ['Monthly fee', '$79.00'],
        ...lines,
        ['Total charged', `$${price}.00`],
      ],
      body: ['Charged to your card on file.'],
    },
  ],
});

export const internetPdfs: PdfDef[] = [
  bill('69', [['Intro offer', '-$10.00']]),
  bill('74', [['Loyalty discount', '-$5.00']]),
  bill('79', []),
];
