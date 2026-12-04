import type { Group } from '../../src/core/commitments/group.ts';
import type { Evidence, Fact } from '../../src/core/commitments/types.ts';
import type { Payment } from '../../src/core/store.ts';
import { fact, item, monthly, pay } from './kit.ts';

export function groupOf(
  company: string,
  items: Evidence[],
  payments: Payment[],
  reference: Fact | null = null,
): Group {
  const byTime = [...items].sort((a, b) => a.at - b.at);
  const paid = [...payments].sort((a, b) => a.createdAt - b.createdAt);
  return {
    id: paid[0]?.id ?? byTime[0]!.itemId,
    company,
    items: byTime,
    payments: paid,
    reference,
  };
}

const TALLOWWOOD = 'Tallowwood Insurance <service@tallowwood.example>';
const POLICY = fact('reference', 'TW-4471902', { label: 'policy' });
export const tallowwood = {
  lastYear: pay('Tallowwood Insurance', '2025-03-27', '412.60', {
    cardSuffix: '4417',
  }),
  offer: item('offer', '2026-03-05 10:15', TALLOWWOOD, 'renewal', [
    POLICY,
    fact('amount_due', '$495.10', { printedIn: ['', 'offer.pdf'] }),
    fact('due_date', '2026-03-27'),
    fact('every', '1 year'),
    fact('paid_by', 'automatic'),
    fact('full_price', '$431.90'),
    fact('stop', 'https://account.tallowwood.example/policy'),
  ]),
  problem: item('problem', '2026-03-29', TALLOWWOOD, 'payment_problem', [
    POLICY,
    fact('payment_failed'),
    fact('amount_due', '$495.10'),
    fact('fix_by', '2026-04-11'),
    fact('stop', 'https://account.tallowwood.example/policy'),
  ]),
  cancelled: item('cancelled', '2026-03-12', TALLOWWOOD, 'cancellation', [
    POLICY,
    fact('cancelled'),
    fact('ends_on', '2026-03-27'),
  ]),
  lower: item(
    'reply',
    '2026-03-11 10:00',
    TALLOWWOOD,
    'renewal',
    [fact('price', '$451.00', { quote: 'reduced your renewal to $451.00' })],
    { title: 'Re: renewal' },
  ),
  refused: item('reply', '2026-03-11 10:00', TALLOWWOOD, 'renewal', [
    fact('amount_due', '$495.10'),
  ]),
  group: (...items: Evidence[]): Group =>
    groupOf(
      'Tallowwood Insurance',
      items.length ? items : [tallowwood.offer],
      [tallowwood.lastYear],
      POLICY,
    ),
};

const MARLO = 'Marlo Office <support@marlo.example>';
export const marlo = {
  welcome: item('welcome', '2026-02-23 11:27', MARLO, 'trial', [
    fact('reference', 'MO-5520187', { label: 'order' }),
    fact('price', 'AUD 169.00'),
    fact('every', '1 year'),
    fact('trial_end', '2026-03-22'),
    fact('paid_by', 'automatic'),
    fact('notice', '2 days'),
    fact('time_zone', 'UTC'),
    fact('stop', 'https://account.marlo.example/subscriptions'),
  ]),
  cancelled: item('cancelled', '2026-03-19 12:00', MARLO, 'cancellation', [
    fact('cancelled'),
    fact('ends_on', '2026-03-22'),
  ]),
  charge: pay('Marlo Office', '2026-03-23 01:30', '169.00'),
  receipt: item('receipt', '2026-03-23 01:30', MARLO, 'receipt', [
    fact('amount_due', 'AUD 169.00'),
  ]),
  group: (items?: Evidence[], payments: Payment[] = []): Group =>
    groupOf('Marlo Office', items ?? [marlo.welcome], payments),
};

const COUNCIL = 'Northbank City Council <no-reply@notices.northbank.example>';
const DETAILS = [
  fact('payment_details', '9900118842', { label: 'BPAY biller code' }),
  fact('payment_details', '4100 7731 08', { label: 'BPAY reference' }),
];
export const rates = {
  past: [
    '2024-05-27',
    '2024-08-29',
    '2024-11-20',
    '2025-03-14',
    '2025-05-30',
    '2025-08-26',
    '2025-12-15',
  ].map((d, i) =>
    pay(
      'Northbank City Council',
      d,
      i === 0 ? '301.20' : i < 5 ? '312.80' : '328.40',
      { cardSuffix: null },
    ),
  ),
  notice: item('notice', '2026-01-22 16:30', COUNCIL, 'bill', [
    fact('amount_due', '$328.40'),
    fact('due_date', '2026-02-28'),
    fact('paid_by', 'by_hand'),
    fact('no_replies'),
    ...DETAILS,
  ]),
  reminder: item('reminder', '2026-03-11', COUNCIL, 'bill', [
    fact('amount_due', '$329.29'),
    fact('paid_by', 'by_hand'),
    fact('no_replies'),
    ...DETAILS,
  ]),
  paid: (when: string, amount = '328.40') =>
    pay('Northbank City Council', when, amount, { cardSuffix: null }),
  group: (items?: Evidence[], more: Payment[] = []): Group =>
    groupOf('Northbank City Council', items ?? [rates.notice], [
      ...rates.past,
      ...more,
    ]),
};

const FERNLINK = 'Fernlink <help@fernlink.example>';
const FOOTER = [fact('joining_offer', '6 months'), fact('discount', '$10')];
export const fernlink = {
  past: monthly(
    'Fernlink',
    ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01'],
    '28',
    '69.00',
  ),
  soon: (when: string, due: string) =>
    item(`soon ${when}`, when, FERNLINK, 'bill', [
      fact('due_date', due),
      ...FOOTER,
    ]),
  renewed: (when: string, amount: string) =>
    item(`renewed ${when}`, `${when} 10:00`, FERNLINK, 'bill', [
      fact('amount_due', amount),
      fact('paid_by', 'automatic'),
      ...FOOTER,
    ]),
  kept: item('kept', '2026-03-05', FERNLINK, 'price_change', [
    fact('later_offer', '6 months'),
    fact('discount', '$5.00'),
    fact('amount_due', '$74.00'),
  ]),
  items: () => [
    fernlink.soon('2026-01-26', '2026-01-28'),
    fernlink.renewed('2026-01-28', '$69.00'),
  ],
  group: (items?: Evidence[], more: Payment[] = []): Group =>
    groupOf('Fernlink', items ?? fernlink.items(), [...fernlink.past, ...more]),
};

const GRID = 'Brightgrid Energy <help@brightgrid.example>';
const gridBill = (when: string, amount: string, due: string, end: string) =>
  item(`grid ${when}`, when, GRID, 'bill', [
    fact('amount_due', amount),
    fact('due_date', due),
    fact('period_end', end),
    fact('paid_by', 'automatic'),
  ]);
export const brightgrid = {
  past: [
    pay('Brightgrid Energy', '2025-10-24', '123.40'),
    pay('Brightgrid Energy', '2025-11-24', '118.75'),
    pay('Brightgrid Energy', '2025-12-24', '131.10'),
    pay('Brightgrid Energy', '2026-01-24', '142.60'),
  ],
  bills: [
    gridBill('2025-12-09', '$131.10', '2025-12-24', '2025-12-07'),
    gridBill('2026-01-09', '$142.60', '2026-01-24', '2026-01-07'),
  ],
  left: item('left', '2026-01-16', GRID, 'cancellation', [fact('cancelled')]),
  final: gridBill('2026-02-09', '$84.15', '2026-02-24', '2026-01-16'),
  charge: pay('Brightgrid Energy', '2026-02-24', '84.15'),
  group: (final: boolean, charged: boolean): Group =>
    groupOf(
      'Brightgrid Energy',
      [
        ...brightgrid.bills,
        brightgrid.left,
        ...(final ? [brightgrid.final] : []),
      ],
      [...brightgrid.past, ...(charged ? [brightgrid.charge] : [])],
    ),
};

export const quillon = {
  start: item(
    'start',
    '2026-03-03 09:51',
    'Quillon AI <noreply@quillon.example>',
    'trial',
    [
      fact('joining_offer', '1 month'),
      fact('price', 'A$29.00'),
      fact('every', 'monthly'),
      fact('discount', 'A$29.00'),
    ],
  ),
  stop: item(
    'stop',
    '2026-03-03 09:52',
    'Quillon AI <noreply@quillon.example>',
    'cancellation',
    [fact('cancelled'), fact('ends_on', '2026-04-03')],
  ),
  group: (): Group => groupOf('Quillon AI', [quillon.start, quillon.stop], []),
};

const TRAIL = 'TrailPing <noreply@trailping.example>';
const invoice = (month: string, amount: string) =>
  item(`invoice ${month}`, `${month}-15 01:00`, TRAIL, 'bill', [
    fact('amount_due', amount),
    fact('due_date', `${month}-14`),
    fact('time_zone', 'UTC'),
  ]);
export const trailping = {
  paused: item('paused', '2025-10-16', TRAIL, 'cancellation', [
    fact('paused'),
    fact('stop', 'https://account.trailping.example/devices'),
    fact('warning', 'It will not send SOS until you resume'),
  ]),
  resumed: item('resumed', '2025-12-20', TRAIL, 'subscription', [
    fact('resumed'),
  ]),
  group: (): Group =>
    groupOf(
      'TrailPing',
      [
        invoice('2025-10', '$34.00'),
        trailping.paused,
        invoice('2025-11', '$5.00'),
        invoice('2025-12', '$5.00'),
        trailping.resumed,
        invoice('2026-01', '$34.00'),
      ],
      [
        pay('TrailPing', '2025-09-15', '5.00'),
        pay('TrailPing', '2025-10-15', '34.00'),
        pay('TrailPing', '2025-11-15', '5.00'),
        pay('TrailPing', '2025-12-15', '5.00'),
        pay('TrailPing', '2026-01-15', '34.00'),
      ],
    ),
};
