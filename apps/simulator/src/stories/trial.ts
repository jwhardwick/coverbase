import { PERSONA } from '../persona.ts';
import { sydney } from '../time.ts';
import type { Story } from './types.ts';

const PRICE = 16_900;
const CHARGE_AT = Date.UTC(2026, 2, 22, 14, 30);
const CUT_OFF = CHARGE_AT - 2 * 24 * 3600_000;

export const trial: Story = {
  id: 'trial',
  company: 'Marlo Office',
  slug: 'marlo',
  addresses: ['support@marlo.example'],
  noReply: false,
  initial: {
    started: false,
    cancelled: false,
    charge: true,
    charged: false,
    outcome: 'cancelled',
  },
  history: () => [],

  setup(ctx) {
    ctx.later(
      'start',
      sydney('2026-02-23', '11:27'),
      'Marlo free trial starts',
      true,
    );
    ctx.later('charge', CHARGE_AT, 'Marlo trial ends', true);
  },

  onStep(ctx, step) {
    if (step === 'start') {
      ctx.state.started = true;
      ctx.mail('welcome', {
        subject: 'Your free trial of Marlo Office Family is active',
        paragraphs: [
          `Thanks for subscribing, ${PERSONA.first}. You can share Marlo Office Family with up to five people.`,
          'Starting Sunday, March 22, 2026, your payment of AUD 169.00 including taxes will be charged to Visa **8820 automatically every 1 year.',
          'Stop future charges by visiting your account and turning off recurring billing. Cancel at least 2 days before the next billing date: https://account.marlo.example/subscriptions',
          'Order number: MO-5520187\nPlan price: AUD 169.00/1 year\nRenewal date: March 22, 2026',
          'Dates are displayed in Coordinated Universal Time and may vary based on your location.',
        ],
      });
    } else if (ctx.state.charge) {
      ctx.state.charged = true;
      ctx.charge('year', PRICE);
      ctx.mail('receipt', {
        subject: 'Your Marlo Office receipt',
        paragraphs: [
          'Thank you for your payment of AUD 169.00 for Marlo Office Family.',
          'Order number: MO-5520187',
        ],
      });
    }
  },

  onMail(_ctx, _mail, intent) {
    return intent === 'other'
      ? null
      : {
          rule: 'asks about the trial',
          options: [{ id: 'page', label: 'send to the account page' }],
          chosen: 'page',
          businessDays: 1,
        };
  },

  onReply(ctx, _option, to) {
    ctx.reply(
      to,
      `Hi ${PERSONA.first},\n\nWe cannot change subscriptions by email. You can manage yours at https://account.marlo.example/subscriptions\n\nMarlo Support`,
    );
  },

  page(ctx) {
    const s = ctx.state;
    if (!s.started) return null;
    const status = s.cancelled
      ? 'Cancelled'
      : s.charged
        ? 'Subscribed'
        : 'Free trial';
    return {
      title: 'Marlo Office Family',
      rows: [
        ['Status', status],
        ['Price', 'AUD 169.00 a year'],
        [
          'Next charge',
          s.cancelled || s.charged ? 'None this year' : 'March 22, 2026 (UTC)',
        ],
        ['Card on file', 'Visa ending 8820'],
      ],
      buttons:
        s.cancelled || s.charged
          ? []
          : [{ id: 'cancel', label: 'Cancel subscription' }],
    };
  },

  onPage(ctx) {
    const s = ctx.state;
    if (ctx.now >= CUT_OFF)
      return {
        message:
          'It is too late to stop this payment. Cancel at least 2 days before your billing date.',
      };
    s.cancelled = true;
    s.charge = s.outcome === 'charged';
    if (s.outcome !== 'silent') {
      ctx.mail('cancelled', {
        subject: 'Your Marlo Office subscription has been cancelled',
        paragraphs: [
          `Hi ${PERSONA.first},`,
          'You will not be charged. You can keep using Marlo Office Family until March 22, 2026.',
        ],
      });
    }
    return { message: 'Your subscription has been cancelled.' };
  },

  choices: (ctx) => [
    {
      id: 'outcome',
      label: 'When cancelled on the page',
      chosen: String(ctx.state.outcome),
      options: [
        { id: 'cancelled', label: 'cancels and confirms' },
        { id: 'charged', label: 'confirms but charges anyway' },
        { id: 'silent', label: 'cancels with no email' },
      ],
    },
  ],
  onChoose(ctx, _id, option) {
    ctx.state.outcome = option;
  },
};
