import {
  BILLER,
  INTEREST,
  QUARTERS,
  REFERENCE,
} from '../../apps/simulator/src/stories/rates.ts';
import type { PdfDef } from '../../scripts/pdf.ts';

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export const ratesPdfs: PdfDef[] = QUARTERS.flatMap((q) => {
  const page = (reminder: boolean, interest: number): PdfDef => ({
    file: `rates-${q.id}${reminder ? '-reminder' : ''}.pdf`,
    kind: 'text',
    title: 'Rates notice',
    pages: [
      {
        heading: `${q.name} ${reminder ? 'reminder ' : ''}instalment notice`,
        rows: [
          ['Ratepayer', 'Robin Ellery'],
          ['Property', 'Unit 9, 14 Alder Street, Northbank'],
          ['Assessment', '410077-3'],
          ['Instalment', money(q.cents)],
          ...(reminder
            ? [['Interest to date', money(interest)] as [string, string]]
            : [['Due date', q.due] as [string, string]]),
          ['Total', money(q.cents + interest)],
          ['BPAY biller code', BILLER],
          ['BPAY reference', REFERENCE],
        ],
        body: [
          'Pay by BPAY from your bank, or in person at the council office. The council does not take direct debits for this assessment.',
          'Interest on overdue rates is charged at 9.0% a year, worked out daily.',
        ],
      },
    ],
  });
  const current = q.paid === null;
  return [
    page(false, 0),
    ...(q.reminder || current ? [page(true, current ? INTEREST : 0)] : []),
  ];
});
