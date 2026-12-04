import { PERSONA } from '../persona.ts';
import { sydney } from '../time.ts';
import { type Effect, uuid } from '../world.ts';
import { pdf } from './files.ts';
import { dollars, letter } from './letter.ts';
import type { Letter, Story, StoryCtx } from './types.ts';

const INTRO = 6_900;
const FULL = 7_900;
const KEPT = 7_400;
const FROM = 'Fernlink <help@fernlink.example>';
const PAST = [
  '2025-08-28',
  '2025-09-28',
  '2025-10-28',
  '2025-11-28',
  '2025-12-28',
  '2026-01-28',
];

const FILLER =
  'Hey Beatrice,\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit. Donec semper luctus metus sit amet maximus.\n\nCall to action   >';
const FOOTER =
  'Standard intro offer: $10 off for your first 6 months, then reverts to the standard month-to-month plan fee. Discount forfeited if you cancel. Fernlink Pty Ltd.';

function branded(
  subject: string,
  body: string[],
  attachments: Letter['attachments'] = [],
): Letter {
  const html = `<html><body>${body.map((p) => `<p>${p}</p>`).join('')}<footer style="font-size:9px;color:#999">${FOOTER}</footer></body></html>`;
  return { subject, paragraphs: [], text: FILLER, html, attachments };
}

const dueSoon = branded('Your Fernlink bill is due soon', [
  `Hi ${PERSONA.first},`,
  'Payment for your Home Fast plan is due in 2 days. Please make sure you have enough in your account. If you are on a promotion, it will apply automatically.',
]);
const renewed = (cents: number) =>
  branded(
    'Your Fernlink plan has been renewed',
    [
      `Hi ${PERSONA.first},`,
      'Your Home Fast plan has been renewed for another month. Your bill is attached.',
    ],
    [
      pdf(`fernlink-${cents / 100}.pdf`, {
        filename: 'Fernlink_Tax_Invoice.pdf',
      }),
    ],
  );

const price = (ctx: StoryCtx) => Number(ctx.state.price);

export const internet: Story = {
  id: 'internet',
  company: 'Fernlink',
  slug: 'fernlink',
  addresses: ['help@fernlink.example'],
  noReply: false,
  initial: { active: true, price: FULL },

  history() {
    const effects: Effect[] = [
      {
        kind: 'mail',
        mail: letter(
          'internet:order',
          sydney('2025-08-24', '14:11'),
          FROM,
          branded('Thank you for your Fernlink order', [
            `Hi ${PERSONA.first},`,
            'Your Home Fast service will be connected on 28 August.',
          ]),
        ),
      },
    ];
    for (const day of PAST) {
      const at = sydney(day, '06:00');
      if (day !== PAST[0])
        effects.push({
          kind: 'mail',
          mail: letter(
            `internet:soon:${day}`,
            at - 2 * 24 * 3600_000 + 9 * 3600_000,
            FROM,
            dueSoon,
          ),
        });
      effects.push({
        kind: 'mail',
        mail: letter(
          `internet:renewed:${day}`,
          at + 4 * 3600_000,
          FROM,
          renewed(INTRO),
        ),
      });
      effects.push({
        kind: 'txn',
        txn: {
          id: uuid(`internet:${day}`),
          status: 'SETTLED',
          createdAt: at,
          settledAt: at + 2 * 24 * 3600_000,
          description: 'Fernlink',
          cents: -INTRO,
          foreign: null,
          hold: null,
          cardSuffix: at < sydney('2026-01-12') ? '4417' : '8820',
        },
      });
    }
    return effects;
  },

  setup(ctx) {
    for (const month of ['02', '03']) {
      ctx.later(
        `soon-${month}`,
        sydney(`2026-${month}-26`, '15:12'),
        'Fernlink bill due soon',
        month === '02',
      );
      ctx.later(
        `bill-${month}`,
        sydney(`2026-${month}-28`, '06:00'),
        'Fernlink payment',
        month === '02',
      );
    }
  },

  onStep(ctx, step) {
    if (!ctx.state.active) return;
    if (step.startsWith('soon')) return ctx.mail(step, dueSoon);
    ctx.charge(step, price(ctx));
    ctx.mail(step, renewed(price(ctx)));
  },

  onMail(_ctx, _mail, intent) {
    if (intent === 'challenge') {
      return {
        rule: 'asks for a better price',
        options: [
          { id: 'refuse', label: 'refuse' },
          { id: 'discount', label: '$5.00 off for six months' },
        ],
        chosen: 'refuse',
        businessDays: 1,
      };
    }
    if (intent === 'cancel')
      return {
        rule: 'asks to cancel',
        options: [{ id: 'cancel', label: 'confirm cancellation' }],
        chosen: 'cancel',
        businessDays: 1,
      };
    return null;
  },

  onReply(ctx, option, to) {
    const sign = '\n\nThanks,\nFernlink';
    if (!ctx.state.active)
      return ctx.reply(
        to,
        `Hi ${PERSONA.first},\n\nYour plan has already been cancelled.${sign}`,
      );
    if (option === 'cancel') {
      ctx.state.active = false;
      return ctx.reply(
        to,
        `Hi ${PERSONA.first},\n\nYour plan has been cancelled and will not renew. It stays on until the end of the month you have paid for.${sign}`,
      );
    }
    if (option === 'discount') {
      ctx.state.price = KEPT;
      return ctx.reply(
        to,
        `Hi ${PERSONA.first},\n\nThanks for getting in touch. We have taken $5.00 off your plan for the next six months, so your next bill will be ${dollars(KEPT)}.${sign}`,
      );
    }
    ctx.reply(
      to,
      `Hi ${PERSONA.first},\n\nYour introductory offer lasted six months, as set out in your order. We are unable to extend it.${sign}`,
    );
  },

  page: () => null,
  onPage: () => ({ message: '' }),
};
