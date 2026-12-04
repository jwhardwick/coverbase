import { PERSONA } from '../persona.ts';
import { sydney } from '../time.ts';
import { type Effect, uuid } from '../world.ts';
import { dollars, letter } from './letter.ts';
import type { Letter, Story } from './types.ts';

const NEW_CARD = sydney('2026-01-12', '00:00');
const cardAt = (t: number) => (t < NEW_CARD ? '4417' : '8820');

const quiet = {
  noReply: true,
  initial: {},
  history: () => [] as Effect[],
  onMail: () => null,
  onReply() {},
  page: () => null,
  onPage: () => ({ message: '' }),
} satisfies Partial<Story>;

export const quillon: Story = {
  ...quiet,
  id: 'quillon',
  company: 'Quillon AI',
  slug: 'quillon',
  addresses: ['noreply@quillon.example'],

  setup(ctx) {
    const start = sydney('2026-03-03', '09:51:29');
    ctx.later('start', start, 'Quillon trial starts');
    ctx.later('stop', start + 53_000, 'Quillon trial cancelled');
  },

  onStep(ctx, step) {
    if (step === 'start') {
      ctx.mail('start', {
        subject: 'Quillon: your new plan',
        paragraphs: [
          "You've subscribed to Quillon Plus. Enjoy your first month free. After that, your subscription renews monthly until you cancel.",
          'Quillon Plus subscription: A$29.00\nDiscount: -A$29.00\nTotal: A$0.00\nPayment method: Visa-8820',
        ],
      });
    } else {
      ctx.mail('stop', {
        subject: 'Quillon: your plan will not renew',
        paragraphs: [
          'Your Quillon Plus subscription will not renew. It is still available until 3 April 2026.',
        ],
      });
    }
  },
};

const receipt = (from: string, to: string): Letter => ({
  subject: `Framewell receipt for subscription payment ${from}`,
  paragraphs: [
    'Thank you for your payment!',
    `We have processed payment for your recurring Professional (monthly) subscription.\nStart: ${from}\nEnd: ${to}\nTotal: $20.00 USD`,
    'You can cancel at any time from your account: https://account.framewell.example/plan',
  ],
});

export const framewell: Story = {
  ...quiet,
  id: 'framewell',
  company: 'Framewell',
  slug: 'framewell',
  addresses: ['support@framewell.example'],
  initial: { active: true },

  history() {
    const at = sydney('2026-01-26', '07:40');
    return [
      {
        kind: 'mail',
        mail: letter(
          'framewell:first',
          at,
          'Framewell <support@framewell.example>',
          receipt('26 January 2026', '26 February 2026'),
        ),
      },
      {
        kind: 'txn',
        txn: {
          id: uuid('framewell:first'),
          status: 'SETTLED',
          createdAt: at,
          settledAt: at + 2 * 24 * 3600_000,
          description: 'Framewell',
          cents: -3_087,
          foreign: { currency: 'USD', cents: -2_000 },
          hold: { cents: -3_061 },
          cardSuffix: cardAt(at),
        },
      },
    ];
  },

  setup(ctx) {
    ctx.later(
      'pay-2',
      sydney('2026-02-26', '07:46'),
      'Framewell payment',
      true,
    );
    ctx.later('pay-3', sydney('2026-03-26', '07:46'), 'Framewell payment');
  },

  onStep(ctx, step) {
    if (!ctx.state.active) return;
    const foreign = { currency: 'USD', cents: -2_000 };
    if (step === 'pay-2') {
      ctx.charge(step, 3_110, { settledCents: 3_142, foreign });
      ctx.mail(step, receipt('26 February 2026', '26 March 2026'));
    } else {
      ctx.charge(step, 3_124, {
        settledCents: 3_131,
        foreign,
        settledAs: 'pay-3-settled',
      });
      ctx.mail(step, receipt('26 March 2026', '26 April 2026'));
    }
  },

  page(ctx) {
    return {
      title: 'Professional plan',
      rows: [
        [
          'Status',
          ctx.state.active ? 'Active, renews on the 26th' : 'Cancelled',
        ],
        ['Price', 'US$20.00 a month'],
        ['Card on file', 'Ending 8820'],
      ],
      buttons: ctx.state.active ? [{ id: 'cancel', label: 'Cancel plan' }] : [],
    };
  },

  onPage(ctx) {
    ctx.state.active = false;
    ctx.mail('cancelled', {
      subject: 'Your Framewell plan has been cancelled',
      paragraphs: [
        'Your team will move to the free plan at the end of this billing period. You will not be charged again.',
      ],
    });
    return { message: 'Your plan has been cancelled.' };
  },
};

const GRID = 'Brightgrid Energy <help@brightgrid.example>';
const KELPIE = 'Kelpie Energy <bills@kelpie.example>';
const gridBill = (cents: number, period: string, due: string): Letter => ({
  subject: `Your Brightgrid electricity bill ${period}`,
  paragraphs: [
    `Hi ${PERSONA.first},`,
    `Here is your bill for ${period}.\nAmount: ${dollars(cents)}\nWe will charge your card on ${due}.`,
  ],
});
const kelpieBill = (cents: number, period: string, due: string): Letter => ({
  from: KELPIE,
  subject: `Electricity bill ${period}`,
  paragraphs: [
    `Hi ${PERSONA.first},`,
    `Here's your bill for ${period}.\nYour account has ${dollars(cents)} owing, due ${due}. We will charge your card on that day.`,
  ],
});

export const brightgrid: Story = {
  ...quiet,
  id: 'brightgrid',
  company: 'Brightgrid Energy',
  slug: 'brightgrid',
  addresses: ['help@brightgrid.example'],
  noReply: false,

  history() {
    const months: [string, string, number, string][] = [
      ['2025-10-09', '8 September to 7 October 2025', 12_340, '2025-10-24'],
      ['2025-11-09', '8 October to 7 November 2025', 11_875, '2025-11-24'],
      ['2025-12-09', '8 November to 7 December 2025', 13_110, '2025-12-24'],
      ['2026-01-09', '8 December 2025 to 7 January 2026', 14_260, '2026-01-24'],
    ];
    const effects: Effect[] = months.flatMap(([sent, period, cents, paid]) => {
      const at = sydney(paid, '06:00');
      return [
        {
          kind: 'mail',
          mail: letter(
            `brightgrid:${sent}`,
            sydney(sent, '10:05'),
            GRID,
            gridBill(cents, period, paid),
          ),
        },
        {
          kind: 'txn',
          txn: {
            id: uuid(`brightgrid:${sent}`),
            status: 'SETTLED',
            createdAt: at,
            settledAt: at + 2 * 24 * 3600_000,
            description: 'Brightgrid Energy',
            cents: -cents,
            foreign: null,
            hold: null,
            cardSuffix: cardAt(at),
          },
        },
      ] satisfies Effect[];
    });
    return [
      ...effects,
      {
        kind: 'mail',
        mail: letter('brightgrid:left', sydney('2026-01-16', '09:20'), GRID, {
          subject: "We're sorry to see you go",
          paragraphs: [
            `Hi ${PERSONA.first},`,
            'Your electricity account closed today, as you have moved to another company.',
            'Brightgrid Energy',
          ],
        }),
      },
      {
        kind: 'mail',
        mail: letter(
          'brightgrid:kelpie',
          sydney('2026-01-16', '11:45'),
          KELPIE,
          {
            subject: 'Welcome to Kelpie Energy',
            paragraphs: [
              `Hi ${PERSONA.first},`,
              'Your electricity is now with Kelpie Energy, starting 16 January 2026.',
            ],
          },
        ),
      },
    ];
  },

  setup(ctx) {
    ctx.later(
      'final',
      sydney('2026-02-09', '10:05'),
      'Brightgrid final bill',
      true,
    );
    ctx.later('charge', sydney('2026-02-24', '06:00'), 'Brightgrid payment');
    ctx.later('kelpie-2', sydney('2026-02-17', '12:16'), 'Kelpie bill');
    ctx.later('kelpiepay-2', sydney('2026-03-10', '06:00'), 'Kelpie payment');
    ctx.later('kelpie-3', sydney('2026-03-17', '12:16'), 'Kelpie bill');
    ctx.later('kelpiepay-3', sydney('2026-04-07', '06:00'), 'Kelpie payment');
  },

  onStep(ctx, step) {
    if (step === 'final')
      return ctx.mail(
        step,
        gridBill(8_415, '8 January to 16 January 2026', '24 February 2026'),
      );
    if (step === 'charge') return ctx.charge(step, 8_415);
    const second = step.endsWith('2');
    const cents = second ? 9_630 : 10_215;
    if (step.startsWith('kelpiepay'))
      return ctx.paid(step, cents, 'Kelpie Energy');
    ctx.mail(
      step,
      second
        ? kelpieBill(cents, '16 January to 15 February 2026', '10 March 2026')
        : kelpieBill(cents, '16 February to 15 March 2026', '7 April 2026'),
    );
  },

  onMail(_ctx, _mail, intent) {
    return intent === 'other'
      ? null
      : {
          rule: 'asks about the bill',
          options: [{ id: 'explain', label: 'explain' }],
          chosen: 'explain',
          businessDays: 1,
        };
  },

  onReply(ctx, _option, to) {
    ctx.reply(
      to,
      `Hi ${PERSONA.first},\n\nThanks for getting in touch. I can confirm your account closed on 16 January 2026, and ${dollars(8_415)} is your final bill for the days before that. You will not be billed again.\n\nKind regards,\nTeal\nBrightgrid Energy`,
    );
  },
};
