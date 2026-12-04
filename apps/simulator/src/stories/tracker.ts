import { PERSONA } from '../persona.ts';
import { sydney } from '../time.ts';
import { type Effect, type Mail, uuid } from '../world.ts';
import { dollars, letter } from './letter.ts';
import type { Letter, Story } from './types.ts';

const ACTIVE = 3_400;
const PAUSED = 500;
const FROM = 'TrailPing <noreply@trailping.example>';
const DEVICE = 'TP-204411';
const invoiceAt = (year: number, month: number) =>
  Date.UTC(year, month - 1, 14, 14, 0);
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SPELLS: [string, string | null][] = [
  ['2024-11-28', '2024-12-17'],
  ['2025-09-20', '2025-10-16'],
  ['2025-12-20', null],
];

const invoice = (year: number, month: number, cents: number): Letter => ({
  subject: 'Your TrailPing invoice is ready',
  paragraphs: [
    `Your TrailPing ${MONTHS[month - 1]} invoice is ready.`,
    `Your payment will be processed on or after: ${MONTHS[month - 1]} 14, ${year} (UTC)\nYour current account balance is: ${dollars(cents)}`,
    'A late payment charge of 1.5% per month applies to unpaid balances.',
    'All dates are in UTC, so they may not match your time zone, or even the same date.',
  ],
});
const activeMail: Letter = {
  subject: 'Your TrailPing device is now active',
  paragraphs: [
    `You're good to go. Your device ${DEVICE} is active and can send messages, check-ins and SOS.`,
    'Prepare a week before you travel.',
  ],
};
const pausedMail: Letter = {
  subject:
    "Your TrailPing service is paused (a reminder that you won't be able to use SOS)",
  paragraphs: [
    `You've paused your device ${DEVICE}.`,
    'It will not send messages, check-ins, SOS or your location until you resume.',
    'You can only pause once per monthly billing cycle. To resume: https://account.trailping.example/devices',
  ],
};
const paidMail = (cents: number): Letter => ({
  subject: 'Payment confirmation TrailPing account TP17',
  paragraphs: [
    `Dear ${PERSONA.full},`,
    `Thank you for your payment of ${dollars(cents)} (AUD).`,
  ],
});

const isActive = (t: number) =>
  SPELLS.some(
    ([on, off]) => t >= sydney(on) && (off === null || t < sydney(off)),
  );

export const tracker: Story = {
  id: 'tracker',
  company: 'TrailPing',
  slug: 'trailping',
  addresses: ['noreply@trailping.example'],
  noReply: true,
  initial: { active: true, pausedThisCycle: false, changes: 0 },

  history() {
    const effects: Effect[] = [];
    const mail = (
      key: string,
      at: number,
      l: Letter,
    ): { kind: 'mail'; mail: Mail } => ({
      kind: 'mail',
      mail: letter(`tracker:${key}`, at, FROM, l),
    });
    for (const [on, off] of SPELLS) {
      effects.push(mail(`on:${on}`, sydney(on), activeMail));
      if (off) effects.push(mail(`off:${off}`, sydney(off), pausedMail));
    }
    for (let n = 2024 * 12 + 1; n < 2026 * 12 + 1; n++) {
      const [year, month] = [Math.floor(n / 12), (n % 12) + 1];
      const at = invoiceAt(year, month);
      const cents = isActive(at) ? ACTIVE : PAUSED;
      effects.push(
        mail(`invoice:${year}-${month}`, at, invoice(year, month, cents)),
        mail(`paid:${year}-${month}`, at + 18 * 3600_000, paidMail(cents)),
      );
      effects.push({
        kind: 'txn',
        txn: {
          id: uuid(`tracker:${year}-${month}`),
          status: 'SETTLED',
          createdAt: at,
          settledAt: at + 2 * 24 * 3600_000,
          description: 'TrailPing',
          cents: -cents,
          foreign: null,
          hold: null,
          cardSuffix: at < sydney('2026-01-12') ? '4417' : '8820',
        },
      });
    }
    return effects;
  },

  setup(ctx) {
    ctx.later('invoice-2', invoiceAt(2026, 2), 'TrailPing invoice', true);
    ctx.later('invoice-3', invoiceAt(2026, 3), 'TrailPing invoice', true);
  },

  onStep(ctx, step) {
    const [what, n] = step.split('-');
    const month = Number(n);
    const cents = ctx.state.active ? ACTIVE : PAUSED;
    if (what === 'invoice') {
      ctx.state.pausedThisCycle = false;
      ctx.mail(step, invoice(2026, month, cents));
      ctx.charge(step, cents);
      ctx.later(
        `receipt-${month}`,
        ctx.now + 18 * 3600_000,
        'TrailPing payment confirmation',
      );
    } else {
      const paid = ctx.world
        .txns()
        .find((t) => t.id === uuid(`tracker:invoice-${month}`));
      ctx.mail(step, paidMail(Math.abs(paid?.cents ?? cents)));
    }
  },

  onMail: () => null,
  onReply() {},

  page(ctx) {
    const on = Boolean(ctx.state.active);
    return {
      title: 'Devices and plans',
      rows: [
        ['Device', DEVICE],
        ['Service', on ? 'Active' : 'Paused'],
        ['Monthly price', dollars(on ? ACTIVE : PAUSED)],
        ['Billed', 'On the 14th (UTC)'],
        ['Card on file', 'Ending 8820'],
      ],
      warning: on
        ? 'While paused, your device cannot send SOS, messages, check-ins or your location. You can only pause once per billing cycle.'
        : 'Your device cannot send SOS until you resume.',
      buttons: on
        ? [{ id: 'pause', label: 'Pause service' }]
        : [{ id: 'resume', label: 'Resume service' }],
    };
  },

  onPage(ctx, button) {
    const s = ctx.state;
    if (button === 'pause' && s.pausedThisCycle)
      return { message: 'You can only pause once per billing cycle.' };
    s.changes = Number(s.changes) + 1;
    s.active = button === 'resume';
    if (button === 'pause') s.pausedThisCycle = true;
    ctx.mail(`change-${s.changes}`, s.active ? activeMail : pausedMail);
    return {
      message: s.active
        ? 'Your device is active.'
        : 'Your service is paused. SOS is off.',
    };
  },
};
