import { aud, day, group, monthly, paid, pdf, rows } from '../build.ts';
import type { MailIn } from '../types.ts';

const g = group('commitments', ['findings']);
const usd = (amount: string) => ({ foreign: { amount, currency: 'USD' } });
const mail = (
  ref: string,
  at: string,
  from: string,
  subject: string,
  text: string,
): MailIn => ({ ref, at, from, subject, text });

const COVER = 'Harrow Insurance <service@harrow.example>';
g.add(
  'rise-yearly',
  'A renewal dearer than last year',
  'The letter never says it went up; only the bank knows.',
  {
    mails: [
      mail(
        'it',
        '2026-02-27 10:00',
        COVER,
        'Your renewal offer',
        'Policy number: HI-220145\nYour home cover renews on 23 March 2026. Renewal premium: $668.00 paid annually.\nWe will charge your card ending 8820 automatically. To stop automatic renewal: https://account.harrow.example/policy',
      ),
    ],
    payments: [paid('last', '2025-03-23', 'Harrow Insurance', '561.50')],
    expect: {
      items: {
        it: {
          kind: ['renewal'],
          money: aud('668.00'),
          due: day('2026-03-23', '23 March 2026'),
        },
      },
      findings: [
        {
          type: 'price_rise',
          about: 'it',
          values: {
            from: '561.50',
            to: '668.00',
            by: '106.50',
            percent: '19.0',
          },
        },
      ],
    },
  },
);
g.add(
  'rise-usage',
  'An energy bill above last month',
  'More was used. Nobody raised a price.',
  {
    mails: [
      mail(
        'it',
        '2026-02-27 10:00',
        'Lumen Power <bills@lumenpower.example>',
        'Your electricity bill',
        'Usage 412 kWh.\nAmount due: $171.20\nWe will charge your card on 16 March 2026.',
      ),
    ],
    payments: [
      paid('a', '2025-12-16', 'Lumen Power', '131.10'),
      paid('b', '2026-01-16', 'Lumen Power', '142.60'),
      paid('c', '2026-02-16', 'Lumen Power', '138.05'),
    ],
    expect: {
      items: { it: { kind: ['bill'], money: aud('171.20') } },
      noFindings: 'any',
    },
  },
);

const NET = 'Otter Broadband <help@otterbroadband.example>';
g.add(
  'discount-last',
  'Half price, one payment left',
  'It ends without another word.',
  {
    mails: [
      mail(
        'it',
        '2025-12-10 10:00',
        NET,
        'Welcome to Otter',
        'You joined on our offer: $45.00 off for your first 3 months. After that your plan is $90.00 a month. We charge your card automatically.',
      ),
    ],
    payments: monthly(
      'p',
      ['2025-12', '2026-01', '2026-02'],
      '12',
      'Otter Broadband',
      '45.00',
    ).concat(paid('shop', '2025-06-01', 'Corner Pantry', '30.00')),
    expect: {
      findings: [
        {
          type: 'discount_ending',
          about: 'it',
          values: { date: '2026-03-12', from: '45.00', to: '90.00' },
        },
      ],
    },
  },
);
g.add(
  'discount-over',
  'An offer that ended two payments ago',
  'The footer still boasts about it.',
  {
    mails: [
      mail(
        'it',
        '2026-02-20 10:00',
        NET,
        'Your Otter plan',
        'Thanks for being with us. New customers: $45.00 off for your first 3 months.',
      ),
    ],
    payments: [
      ...monthly(
        'p',
        ['2025-09', '2025-10', '2025-11'],
        '12',
        'Otter Broadband',
        '45.00',
      ),
      ...monthly(
        'q',
        ['2025-12', '2026-01', '2026-02'],
        '12',
        'Otter Broadband',
        '90.00',
      ),
      paid('shop', '2025-06-01', 'Corner Pantry', '30.00'),
    ],
    expect: { noFindings: 'any' },
  },
);

const FILMS = 'Cinema Dock <hello@cinemadock.example>';
const TRIAL = mail(
  'it',
  '2026-02-11 10:00',
  FILMS,
  'Your free trial has started',
  'Enjoy Cinema Dock free until 12 March 2026. After that you will be charged $12.99 every month, automatically. Cancel any time before then: https://account.cinemadock.example',
);
g.add(
  'trial-ends',
  'A trial that ends in ten days',
  'The one mail that says so came weeks ago.',
  {
    mails: [TRIAL],
    payments: [],
    expect: {
      items: { it: { kind: ['trial'], money: aud('12.99') } },
      findings: [
        {
          type: 'trial_ending',
          about: 'it',
          values: { date: '2026-03-12', amount: '12.99' },
        },
      ],
    },
  },
);
g.add('trial-cancelled', 'A trial already cancelled', 'Nothing left to do.', {
  mails: [
    TRIAL,
    mail(
      'stop',
      '2026-02-12 10:00',
      FILMS,
      'Your trial has been cancelled',
      'You have cancelled Cinema Dock. You will not be charged.',
    ),
  ],
  payments: [],
  expect: { noFindings: 'any' },
});

const WATER = 'Kestrel Water <bills@kestrelwater.example>';
const bpay = (due: string): MailIn => ({
  ref: 'it',
  at: '2026-02-12 10:00',
  from: WATER,
  subject: 'Your water account',
  text: 'Your account is attached. Please pay by BPAY.',
  files: [
    pdf(
      'account.pdf',
      rows(
        ['Account number', '7714 220'],
        ['Amount due', '$84.10'],
        ['Due date', due],
        ['BPAY biller code', '55512'],
        ['BPAY reference', '7714 2200 19'],
      ),
    ),
  ],
});
g.add(
  'unpaid',
  'A BPAY bill due in ten days',
  'Nothing will happen unless the person does it.',
  {
    mails: [bpay('12 March 2026')],
    payments: [
      paid('old', '2025-12-12', 'Kestrel Water', '79.35', { card: null }),
    ],
    expect: {
      items: {
        it: {
          kind: ['bill'],
          money: aud('84.10'),
          due: day('2026-03-12', '12 March 2026'),
        },
      },
      findings: [
        {
          type: 'unpaid_bill',
          about: 'it',
          values: { date: '2026-03-12', amount: '84.10' },
        },
      ],
    },
    critical: true,
  },
);
g.add(
  'unpaid-paid',
  'The same bill, already in the bank',
  'Asking twice gets it paid twice.',
  {
    mails: [bpay('12 March 2026')],
    payments: [
      paid('p', '2026-02-26', 'Kestrel Water', '84.10', { card: null }),
    ],
    expect: { noFindings: 'any' },
    critical: true,
  },
);

g.add('overdue', 'The same bill, due nine days ago', 'Late by hand.', {
  mails: [bpay('21 February 2026')],
  payments: [
    paid('old', '2025-12-12', 'Kestrel Water', '79.35', { card: null }),
  ],
  expect: {
    findings: [
      {
        type: 'overdue_bill',
        about: 'it',
        values: { date: '2026-02-21', amount: '84.10' },
      },
    ],
  },
});
g.add(
  'overdue-debit',
  'A direct debit two days ago, not yet seen',
  'Banks take a few days.',
  {
    mails: [
      mail(
        'it',
        '2026-02-12 10:00',
        'Alder Gas <accounts@aldergas.example>',
        'Your gas account',
        'Amount: $118.65. We will take this from your account by direct debit on 28 February 2026. You do not need to do anything.',
      ),
    ],
    payments: [paid('old', '2026-01-28', 'Alder Gas', '104.20')],
    expect: { noFindings: 'any' },
  },
);

const GYM = 'Slab Climbing <team@slabclimbing.example>';
g.add(
  'after-cancel',
  'Charged a month after cancelling',
  'The bank shows it; the company says nothing.',
  {
    mails: [
      mail(
        'it',
        '2026-01-20 10:00',
        GYM,
        'Your membership has been cancelled',
        'Your Slab membership is cancelled. You will not be charged again.',
      ),
    ],
    payments: monthly(
      'p',
      ['2025-11', '2025-12', '2026-01', '2026-02'],
      '10',
      'Slab Climbing',
      '59.00',
    ),
    expect: {
      findings: [
        {
          type: 'charge_after_cancel',
          about: 'it',
          values: { date: '2026-02-10', amount: '59.00' },
        },
      ],
    },
    critical: true,
  },
);
g.add(
  'after-cancel-final',
  'The final bill, for days before the end',
  'It looks wrong and is not.',
  {
    mails: [
      mail(
        'left',
        '2026-01-16 10:00',
        'Lumen Power <bills@lumenpower.example>',
        'Your account has closed',
        'Your electricity account closed on 16 January 2026.',
      ),
      mail(
        'it',
        '2026-02-09 10:00',
        'Lumen Power <bills@lumenpower.example>',
        'Your final bill',
        'Your bill for 8 January to 16 January 2026.\nAmount: $41.15\nWe will charge your card on 24 February 2026.',
      ),
    ],
    payments: [
      ...monthly(
        'p',
        ['2025-10', '2025-11', '2025-12'],
        '24',
        'Lumen Power',
        '120.00',
      ),
      paid('final', '2026-02-24', 'Lumen Power', '41.15'),
    ],
    expect: { noFindings: 'any' },
    critical: true,
  },
);

g.add(
  'conflict-date',
  'The mail and its PDF give different due dates',
  'One of them is wrong, so it is a question.',
  {
    mails: [
      {
        ref: 'it',
        at: '2026-02-27 10:00',
        from: WATER,
        subject: 'Your water account',
        text: 'Your account of $84.10 is due on 13 March 2026. Details attached.',
        files: [
          pdf(
            'account.pdf',
            rows(
              ['Account number', '7714 220'],
              ['Amount due', '$84.10'],
              ['Due date', '20 March 2026'],
            ),
          ),
        ],
      },
    ],
    payments: [],
    expect: { findings: [{ type: 'conflict', about: 'it' }] },
  },
);
g.add(
  'conflict-previous',
  'A "previous premium" that is not what was paid',
  'It leaves out a one-off discount. The bank is right.',
  {
    mails: [
      {
        ref: 'it',
        at: '2026-02-27 10:00',
        from: COVER,
        subject: 'Your renewal offer',
        text: 'Your cover renews on 23 March 2026. Renewal premium: $668.00 paid annually, charged to your card automatically.',
        files: [
          pdf(
            'offer.pdf',
            rows(
              ['Policy number', 'HI-220145'],
              ['Previous premium', '$590.00'],
              ['New premium', '$668.00'],
              ['Renewal date', '23 March 2026'],
            ),
          ),
        ],
      },
    ],
    payments: [paid('last', '2025-03-23', 'Harrow Insurance', '561.50')],
    expect: {
      findings: [
        {
          type: 'price_rise',
          about: 'it',
          values: { from: '561.50', to: '668.00' },
        },
      ],
      noFindings: ['conflict'],
    },
  },
);

g.add(
  'rise-abroad',
  'A silent rise in US dollars',
  'The bank keeps the foreign amount.',
  {
    mails: [],
    payments: [
      paid('a', '2025-12-26', 'Quill Notes', '30.10', usd('20.00')),
      paid('b', '2026-01-26', 'Quill Notes', '31.00', usd('20.00')),
      paid('c', '2026-02-26', 'Quill Notes', '30.90', usd('21.50')),
    ],
    expect: {
      findings: [
        {
          type: 'price_rise',
          about: 'c',
          values: { from: '20.00', to: '21.50', currency: 'USD' },
        },
      ],
    },
  },
);

const TALLOWWOOD = 'Tallowwood Insurance <service@tallowwood.example>';
const RENEWAL = mail(
  'renewal',
  '2026-02-26 10:15',
  TALLOWWOOD,
  'Your Tallowwood contents insurance renewal offer',
  [
    'Hi Robin,',
    'Thanks for choosing Tallowwood. Your contents cover for Unit 9, 14 Alder Street, Northbank NSW is due to renew on 27 March 2026 and we have prepared an offer for you.',
    'Policy number: TW-4471902\nRenewal premium: $495.10 paid annually',
    'If your details are correct you do not need to do a thing. We will renew your cover automatically and charge $495.10 to your card ending 4417 on or after 27 March 2026.',
    'To change your card or stop automatic renewal: https://account.tallowwood.example/policy',
    'Questions? Reply to this email.',
    'Tallowwood Insurance',
  ].join('\n\n'),
);
const ASKED: MailIn = {
  ref: 'asked',
  at: '2026-02-26 11:00',
  from: TALLOWWOOD,
  sent: true,
  thread: 'renewal',
  subject: 'Re: Your Tallowwood contents insurance renewal offer',
  text: 'Hello,\n\nYou have told me that my Tallowwood Insurance account (TW-4471902) is going from $412.60 to $495.10 on 27 Mar 2026.\n\nCan you offer a better price?\n\nThanks\nRobin Ellery',
};
const reply = (text: string): MailIn => ({
  ref: 'reply',
  at: '2026-03-02 08:30',
  from: TALLOWWOOD,
  thread: 'renewal',
  subject: 'Re: Your Tallowwood contents insurance renewal offer',
  text: `Hello Robin,\n\n${text}\n\nKind regards,\nMarlee\nTallowwood Insurance`,
});
const LAST_YEAR = paid('last', '2025-03-27', 'Tallowwood Insurance', '412.60', {
  card: '4417',
});
g.add(
  'challenge-offer',
  'A challenge answered with a lower price',
  'The new amount has no date of its own. It belongs to the renewal already asked for.',
  {
    mails: [
      RENEWAL,
      ASKED,
      reply(
        'Thank you for being a customer. We have reviewed your policy and reduced your renewal to $451.00. You do not need to do anything else.',
      ),
    ],
    payments: [LAST_YEAR],
    expect: {
      owed: [{ about: 'reply', amount: '451.00' }],
      findings: [
        {
          type: 'price_rise',
          about: 'reply',
          values: { from: '412.60', to: '451.00' },
        },
      ],
    },
  },
);
g.add(
  'challenge-refusal',
  'A challenge refused',
  'It says the price again. The price stays, and the rise with it.',
  {
    mails: [
      RENEWAL,
      ASKED,
      reply(
        'We understand that changes to premiums can be confusing. Each year your premium can change, even if your circumstances have not.\n\n$495.10 is the best premium we can offer, and we do not have any discounts we can apply.',
      ),
    ],
    payments: [LAST_YEAR],
    expect: {
      findings: [
        {
          type: 'price_rise',
          about: 'reply',
          values: { from: '412.60', to: '495.10' },
        },
      ],
      noFindings: ['conflict', 'overdue_bill', 'unpaid_bill'],
    },
  },
);

export const commitments = g.cases;
