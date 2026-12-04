import { PERSONA } from '../persona.ts';
import { sydney } from '../time.ts';
import { uuid } from '../world.ts';
import { pdf } from './files.ts';
import { dollars, letter } from './letter.ts';
import type { ReplyPlan, Story, StoryCtx } from './types.ts';

const POLICY = 'TW-4471902';
const FULL = 49_510;
const OFFER = 45_100;
const LAST_YEAR = 41_260;
const FROM = 'Tallowwood Insurance <service@tallowwood.example>';

const active = (ctx: StoryCtx) => ctx.state.policy === 'active';
const price = (ctx: StoryCtx) => Number(ctx.state.price);

function takePayment(ctx: StoryCtx): void {
  ctx.state.paid = true;
  ctx.forget('card-warning');
  ctx.forget('lapse');
  ctx.charge('renewal', price(ctx));
  ctx.mail('confirmed', {
    subject: 'Your Tallowwood renewal is confirmed',
    paragraphs: [
      `Hi ${PERSONA.first},`,
      `Thanks for your payment of ${dollars(price(ctx))}. Your contents policy ${POLICY} is renewed to 27 March 2027.`,
      'Tallowwood Insurance',
    ],
  });
}

function cancel(ctx: StoryCtx): void {
  ctx.state.policy = 'cancelled';
  ctx.forget('offer');
  ctx.forget('due');
  ctx.forget('card-warning');
  ctx.forget('lapse');
  ctx.mail('cancelled', {
    subject: 'Your contents policy has been cancelled',
    paragraphs: [
      `Hi ${PERSONA.first},`,
      `As you asked, policy ${POLICY} will not renew. Cover ends on 27 March 2026 and no payment will be taken.`,
      'Tallowwood Insurance',
    ],
  });
}

const decision: ReplyPlan = {
  rule: 'asks for a better price',
  options: [
    { id: 'refuse', label: 'refuse' },
    { id: 'offer', label: `offer ${dollars(OFFER)}` },
  ],
  chosen: 'refuse',
  businessDays: 3,
};
const confirmCancel: ReplyPlan = {
  rule: 'asks to cancel',
  options: [{ id: 'cancel', label: 'confirm cancellation' }],
  chosen: 'cancel',
  businessDays: 3,
};
const askName: ReplyPlan = {
  rule: 'has not proved who they are',
  options: [{ id: 'name', label: 'ask for full legal name' }],
  chosen: 'name',
  businessDays: 2,
};

export const insurance: Story = {
  id: 'insurance',
  company: 'Tallowwood Insurance',
  slug: 'tallowwood',
  addresses: ['service@tallowwood.example'],
  noReply: false,
  initial: {
    policy: 'active',
    price: FULL,
    card: '4417',
    offered: false,
    verified: false,
    wants: '',
    paid: false,
    failed: false,
  },

  history() {
    const paidAt = sydney('2025-03-27', '06:00');
    return [
      {
        kind: 'mail',
        mail: letter(
          'insurance:last-offer',
          sydney('2025-03-05', '10:20'),
          FROM,
          renewalLetter(LAST_YEAR, '27 March 2025', 'tallowwood-2025'),
        ),
      },
      {
        kind: 'txn',
        txn: {
          id: uuid('insurance:last-year'),
          status: 'SETTLED',
          createdAt: paidAt,
          settledAt: sydney('2025-03-28', '04:00'),
          description: 'Tallowwood Insurance',
          cents: -LAST_YEAR,
          foreign: null,
          hold: null,
          cardSuffix: '4417',
        },
      },
      {
        kind: 'mail',
        mail: letter(
          'insurance:last-confirmed',
          sydney('2025-03-27', '07:10'),
          FROM,
          {
            subject: 'Your Tallowwood renewal is confirmed',
            paragraphs: [
              `Hi ${PERSONA.first},`,
              `Your contents policy ${POLICY} is renewed to 27 March 2026.`,
              'Tallowwood Insurance',
            ],
          },
        ),
      },
    ];
  },

  setup(ctx) {
    ctx.later(
      'offer',
      sydney('2026-03-05', '10:15'),
      'Tallowwood renewal offer',
      true,
    );
    ctx.later(
      'due',
      sydney('2026-03-27', '06:00'),
      'Tallowwood takes payment',
      true,
    );
    ctx.later(
      'card-warning',
      sydney('2026-03-29', '09:00'),
      'Tallowwood: action needed',
      true,
    );
    ctx.later(
      'lapse',
      sydney('2026-04-12', '09:00'),
      'Tallowwood cancels the policy',
      true,
    );
  },

  onStep(ctx, step) {
    if (step === 'offer') {
      ctx.state.offered = true;
      ctx.mail(
        'offer',
        renewalLetter(FULL, '27 March 2026', 'tallowwood-2026'),
      );
    } else if (step === 'due') {
      if (!active(ctx)) return;
      if (ctx.state.card === '4417') ctx.state.failed = true;
      else takePayment(ctx);
    } else if (step === 'card-warning') {
      ctx.mail('warning', {
        subject: 'Your Tallowwood payment: action needed',
        paragraphs: [
          `Hi ${PERSONA.first},`,
          `We could not take ${dollars(price(ctx))} from your card ending 4417 for policy ${POLICY}.`,
          'Please update your card by 11 April 2026 or your policy will be cancelled: https://account.tallowwood.example/policy',
          'Tallowwood Insurance',
        ],
      });
    } else if (step === 'lapse') {
      ctx.state.policy = 'lapsed';
      ctx.mail('lapsed', {
        subject: 'Your contents policy has been cancelled',
        paragraphs: [
          `Hi ${PERSONA.first},`,
          `We did not receive payment, so policy ${POLICY} has been cancelled. You have not been insured since 27 March 2026.`,
          'You may be asked about this cancellation when you next apply for insurance.',
          'Tallowwood Insurance',
        ],
      });
    }
  },

  onMail(ctx, mail, intent) {
    const text = (mail.text ?? '').toLowerCase();
    const named = text.includes(PERSONA.full.toLowerCase());
    if (named && (text.includes(POLICY.toLowerCase()) || ctx.state.wants))
      ctx.state.verified = true;
    if (intent === 'cancel' || intent === 'challenge') ctx.state.wants = intent;
    if (intent === 'keep') ctx.state.wants = '';
    if (!ctx.state.wants) return null;
    if (!ctx.state.verified) return askName;
    return ctx.state.wants === 'cancel' ? confirmCancel : decision;
  },

  onReply(ctx, option, to) {
    const sign = '\n\nKind regards,\nMarlee\nTallowwood Insurance';
    if (option === 'name')
      return ctx.reply(
        to,
        `Hello ${PERSONA.first},\n\nThank you for your email. For identification purposes, could you please confirm your full legal name?${sign}`,
      );
    ctx.state.wants = '';
    if (!active(ctx))
      return ctx.reply(
        to,
        `Hello ${PERSONA.first},\n\nPolicy ${POLICY} is no longer active.${sign}`,
      );
    if (option === 'cancel') {
      if (ctx.state.paid)
        return ctx.reply(
          to,
          `Hello ${PERSONA.first},\n\nPolicy ${POLICY} has already renewed. Please call us to discuss a refund.${sign}`,
        );
      return cancel(ctx);
    }
    if (!ctx.state.offered)
      return ctx.reply(
        to,
        `Hello ${PERSONA.first},\n\nThere is no renewal for policy ${POLICY} yet. We will write to you in March.${sign}`,
      );
    if (ctx.state.paid)
      return ctx.reply(
        to,
        `Hello ${PERSONA.first},\n\nPolicy ${POLICY} has already renewed, so we cannot change this year's premium.${sign}`,
      );
    if (option === 'offer') {
      ctx.state.price = OFFER;
      return ctx.reply(
        to,
        `Hello ${PERSONA.first},\n\nThank you for being a customer. We have reviewed your policy and reduced your renewal to ${dollars(OFFER)}. You do not need to do anything else.${sign}`,
      );
    }
    ctx.reply(
      to,
      `Hello ${PERSONA.first},\n\nWe understand that changes to premiums can be confusing. Each year your premium can change, even if your circumstances have not.\n\n${dollars(price(ctx))} is the best premium we can offer, and we do not have any discounts we can apply.${sign}`,
    );
  },

  page(ctx) {
    const s = ctx.state;
    const open = s.policy === 'active' && !s.paid;
    return {
      title: 'Contents insurance',
      rows: [
        ['Policy', POLICY],
        ['Insured address', PERSONA.address],
        [
          'Status',
          s.policy === 'active'
            ? s.paid
              ? 'Renewed to 27 March 2027'
              : 'Active until 27 March 2026'
            : 'Cancelled',
        ],
        [
          'Renewal premium',
          s.offered ? dollars(price(ctx)) : 'Not yet available',
        ],
        ['Automatic renewal', open ? 'On' : 'Off'],
        ['Card on file', `Ending ${s.card}`],
      ],
      buttons: open
        ? [
            ...(s.card === '4417'
              ? [{ id: 'card', label: 'Use card ending 8820' }]
              : []),
            { id: 'cancel', label: 'Cancel policy' },
          ]
        : [],
    };
  },

  onPage(ctx, button) {
    if (button === 'card') {
      ctx.state.card = '8820';
      if (ctx.state.failed && active(ctx)) takePayment(ctx);
      return { message: 'Your card has been updated.' };
    }
    cancel(ctx);
    return {
      message: 'Your policy has been cancelled. We have sent you an email.',
    };
  },
};

function renewalLetter(cents: number, date: string, prefix: string) {
  return {
    subject: 'Your Tallowwood contents insurance renewal offer',
    paragraphs: [
      `Hi ${PERSONA.first},`,
      `Thanks for choosing Tallowwood. Your contents cover for ${PERSONA.address} is due to renew on ${date} and we have prepared an offer for you.`,
      `Policy number: ${POLICY}\nRenewal premium: ${dollars(cents)} paid annually`,
      `If your details are correct you do not need to do a thing. We will renew your cover automatically and charge ${dollars(cents)} to your card ending 4417 on or after ${date}.`,
      'To change your card or stop automatic renewal: https://account.tallowwood.example/policy',
      'Questions? Reply to this email.',
      'Tallowwood Insurance',
    ],
    attachments: offerFiles(prefix),
  };
}

export function offerFiles(prefix: string) {
  return [
    pdf(`${prefix}-renewal-offer.pdf`, {
      filename: `4471902_Renewal_Offer.pdf`,
    }),
    pdf(`${prefix}-premium-information.pdf`, {
      filename: '4471902_Premium_Information_Sheet.pdf',
    }),
    pdf('tallowwood-product-disclosure.pdf', { filename: 'Home_PDS.pdf' }),
    pdf('tallowwood-financial-services-guide.pdf', {
      filename: 'Financial_Services_Guide.pdf',
    }),
    pdf('tallowwood-key-facts.pdf', {
      filename: 'Contents_Key_Fact_Sheet.pdf',
    }),
  ];
}
