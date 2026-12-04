import { addBusinessDays, sydney, sydneyDate } from '../time.ts';
import { type Effect, uuid } from '../world.ts';
import { pdf } from './files.ts';
import { dollars, letter } from './letter.ts';
import type { Story, StoryCtx } from './types.ts';

export const BILLER = '9900118842';
export const REFERENCE = '4100 7731 08';
const FROM = 'Northbank City Council <no-reply@notices.northbank.example>';
const ADDRESS = 'Unit 9, 14 Alder Street, Northbank';

export type Quarter = {
  id: string;
  name: string;
  cents: number;
  sent: string;
  due: string;
  reminder?: string;
  paid: string | null;
};

export const QUARTERS: Quarter[] = [
  {
    id: '2023-q4',
    name: '2023-2024 Q4',
    cents: 30_120,
    sent: '2024-04-22',
    due: '31 May 2024',
    paid: '2024-05-27',
  },
  {
    id: '2024-q1',
    name: '2024-2025 Q1',
    cents: 31_280,
    sent: '2024-07-22',
    due: '31 August 2024',
    paid: '2024-08-29',
  },
  {
    id: '2024-q2',
    name: '2024-2025 Q2',
    cents: 31_280,
    sent: '2024-10-22',
    due: '30 November 2024',
    paid: '2024-11-20',
  },
  {
    id: '2024-q3',
    name: '2024-2025 Q3',
    cents: 31_280,
    sent: '2025-01-22',
    due: '28 February 2025',
    reminder: '2025-03-11',
    paid: '2025-03-14',
  },
  {
    id: '2024-q4',
    name: '2024-2025 Q4',
    cents: 31_280,
    sent: '2025-04-22',
    due: '31 May 2025',
    paid: '2025-05-30',
  },
  {
    id: '2025-q1',
    name: '2025-2026 Q1',
    cents: 32_840,
    sent: '2025-07-22',
    due: '31 August 2025',
    paid: '2025-08-26',
  },
  {
    id: '2025-q2',
    name: '2025-2026 Q2',
    cents: 32_840,
    sent: '2025-10-22',
    due: '30 November 2025',
    reminder: '2025-12-11',
    paid: '2025-12-15',
  },
  {
    id: '2025-q3',
    name: '2025-2026 Q3',
    cents: 32_840,
    sent: '2026-01-22',
    due: '28 February 2026',
    paid: null,
  },
];
const CURRENT = QUARTERS.at(-1)!;
export const INTEREST = Math.round((CURRENT.cents * 0.09 * 11) / 365);

const notice = (q: Quarter, extra = 0, reminder = false) => ({
  subject: `Northbank Rates ${q.name.slice(-2)}${reminder ? ' Reminder' : ''} ${q.name.slice(0, 4)}/${q.name.slice(7, 9)} (410077-3)`,
  paragraphs: [
    `${q.name} ${reminder ? 'Reminder ' : ''}Instalment Notice`,
    `Property: ${ADDRESS}\nTotal: ${dollars(q.cents + extra)}${reminder ? '' : `\nDue: ${q.due}`}`,
    'The interest rate on overdue rates and charges is 9.0% a year, worked out daily.',
    'Your notice is attached, with ways to pay. Replies to this email will not be read.',
  ],
  attachments: [
    pdf(`rates-${q.id}${reminder ? '-reminder' : ''}.pdf`, {
      filename: `4100773${reminder ? '9' : '1'}`,
      mimeType: 'application/octet-stream',
    }),
  ],
});

const due = (ctx: StoryCtx) =>
  CURRENT.cents + (ctx.state.reminded ? INTEREST : 0);

export const rates: Story = {
  id: 'rates',
  company: 'Northbank City Council',
  slug: 'northbank',
  addresses: ['no-reply@notices.northbank.example'],
  noReply: true,
  initial: { paid: false, reminded: false, amount: 0 },

  history() {
    const effects: Effect[] = [];
    for (const q of QUARTERS) {
      effects.push({
        kind: 'mail',
        mail: letter(`rates:${q.id}`, sydney(q.sent, '16:30'), FROM, notice(q)),
      });
      if (q.reminder)
        effects.push({
          kind: 'mail',
          mail: letter(
            `rates:${q.id}:reminder`,
            sydney(q.reminder, '17:30'),
            FROM,
            notice(q, 0, true),
          ),
        });
      if (!q.paid) continue;
      const at = sydney(q.paid, '06:00');
      effects.push({
        kind: 'txn',
        txn: {
          id: uuid(`rates:${q.id}`),
          status: 'SETTLED',
          createdAt: at,
          settledAt: at,
          description: 'Northbank City Council',
          cents: -q.cents,
          foreign: null,
          hold: null,
          cardSuffix: null,
        },
      });
    }
    return effects;
  },

  setup(ctx) {
    ctx.later(
      'reminder',
      sydney('2026-03-11', '09:00'),
      'Northbank rates reminder',
      true,
    );
  },

  onStep(ctx, step) {
    if (step === 'reminder') {
      ctx.state.reminded = true;
      ctx.mail('reminder', notice(CURRENT, INTEREST, true));
    } else if (step === 'payment') {
      ctx.paid('payment', Number(ctx.state.amount));
    }
  },

  onMail: () => null,
  onReply() {},
  page: () => null,
  onPage: () => ({ message: '' }),

  bills(ctx) {
    return ctx.state.paid
      ? []
      : [
          {
            id: 'rates-q3',
            label: 'Northbank City Council rates',
            cents: due(ctx),
          },
        ];
  },

  onPay(ctx) {
    ctx.state.paid = true;
    ctx.state.amount = due(ctx);
    ctx.forget('reminder');
    ctx.later(
      'payment',
      sydney(sydneyDate(addBusinessDays(ctx.now, 1)), '06:00'),
      'Rates payment clears',
    );
  },
};
