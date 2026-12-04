import type { PdfDef } from '../../scripts/pdf.ts';

export const messPdfs: PdfDef[] = [
  {
    file: 'scan0031.pdf',
    kind: 'scan',
    title: 'Scan',
    pages: [
      {
        heading: 'Alder Street Owners levy notice',
        rows: [
          ['Lot', '9'],
          ['Amount due', '$640.00'],
          ['Due date', '20 March 2026'],
        ],
        body: ['Pay by bank transfer, as for past levies.'],
      },
    ],
  },
  {
    file: 'scan0032.pdf',
    kind: 'unreadable',
    title: 'Scan',
    pages: [
      {
        heading: 'Ridge Plumbing invoice',
        rows: [
          ['Amount', '$214.50'],
          ['Due', '6 March 2026'],
        ],
        body: ['Thank you.'],
      },
    ],
  },
];
