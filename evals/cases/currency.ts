import {
  aud,
  bulk,
  cash,
  day,
  group,
  htmlTable,
  paid,
  pdf,
  rows,
} from '../build.ts';

const g = group('currency', ['currency']);
const DUE = day('2026-03-20', '20 March 2026');
const bill = (
  id: string,
  title: string,
  why: string,
  printed: string,
  amount: string,
  currency: string,
  over: { from?: string; text?: string } = {},
) =>
  g.one(
    id,
    title,
    why,
    {
      from: over.from ?? 'Studio Verre <billing@studioverre.example>',
      subject: 'Invoice 204',
      text:
        over.text ??
        `Invoice 204\nTotal due: ${printed}\nDue date: 20 March 2026`,
    },
    { kind: ['bill'], money: cash(amount, currency, printed), due: DUE },
  );

bill(
  'usd-code',
  'US dollars with a code',
  'US$ is not A$.',
  'US$120.00',
  '120.00',
  'USD',
);
bill(
  'usd-trailing',
  'US dollars with the code after',
  'The code comes last.',
  '120.00 USD',
  '120.00',
  'USD',
);
bill(
  'eur-comma',
  'Euros with a decimal comma',
  '1.234,56 is not 1.23.',
  '1.234,56 €',
  '1234.56',
  'EUR',
);
bill(
  'eur-point',
  'Euros with a decimal point',
  'Irish style.',
  '€1,234.56',
  '1234.56',
  'EUR',
);
bill(
  'eur-space',
  'Euros grouped with a space',
  'A space groups thousands and the comma marks the cents.',
  '1 250,00 €',
  '1250.00',
  'EUR',
  {
    text: 'Facture 204\nPrestation : 1 000,00 €\nTVA 25 % : 250,00 €\nTotal due: 1 250,00 €\nDue date: 20 March 2026',
  },
);
bill('gbp', 'Pounds', 'A symbol with no code.', '£89.99', '89.99', 'GBP');
bill(
  'jpy',
  'Yen',
  'No cents: ¥12,000 is twelve thousand.',
  '¥12,000',
  '12000',
  'JPY',
);
bill(
  'cny',
  'Yuan with the same symbol as yen',
  'The sender and the code decide.',
  'CN¥1,280.00',
  '1280.00',
  'CNY',
);
bill('krw', 'Won', 'Large numbers with no cents.', '₩45,000', '45000', 'KRW');
bill(
  'inr',
  'Rupees grouped in lakhs',
  '₹1,25,000 is one hundred and twenty-five thousand.',
  '₹1,25,000.00',
  '125000.00',
  'INR',
);
bill(
  'chf',
  'Swiss francs with an apostrophe',
  "1'234.50 is one amount.",
  "CHF 1'234.50",
  '1234.50',
  'CHF',
);
bill(
  'sek',
  'Swedish kronor',
  'A space groups thousands.',
  '1 499,00 kr SEK',
  '1499.00',
  'SEK',
);
bill(
  'nzd',
  'New Zealand dollars from a New Zealand sender',
  'NZ$ is not A$.',
  'NZ$75.00',
  '75.00',
  'NZD',
);
bill('sgd', 'Singapore dollars', 'S$ is not $.', 'S$310.40', '310.40', 'SGD');
bill('cad', 'Canadian dollars', 'C$ is not $.', 'C$58.25', '58.25', 'CAD');
bill(
  'bhd',
  'Bahraini dinars with three decimals',
  'One dinar is 1,000 fils.',
  'BHD 12.345',
  '12.345',
  'BHD',
);
bill(
  'idr',
  'Rupiah in millions',
  'Points group thousands.',
  'Rp 1.250.000',
  '1250000',
  'IDR',
);
bill('brl', 'Reais', 'R$ is not US$.', 'R$ 199,90', '199.90', 'BRL');
bill(
  'zar',
  'Rand',
  'R comes before the number.',
  'R1 450.00 ZAR',
  '1450.00',
  'ZAR',
);
bill(
  'word',
  'The currency in words',
  'No symbol at all.',
  '95 euros',
  '95',
  'EUR',
);
bill(
  'accounting',
  'A discount in brackets',
  'Brackets mean minus, and the total is what is left.',
  'USD 240.00',
  '240.00',
  'USD',
  {
    text: 'Services: USD 300.00\nDiscount: (USD 60.00)\nTotal due: USD 240.00\nDue date: 20 March 2026',
  },
);

g.one(
  'bare-dollar-us',
  'A bare $ from a US company',
  'It says nowhere that it is US dollars except the tax and address.',
  {
    from: 'Framewell <billing@framewell.example>',
    subject: 'Receipt',
    text: 'Framewell Inc., 760 Market Street, San Francisco, CA 94102\nProfessional plan: $20.00\nSales tax: $0.00\nTotal: $20.00 USD',
  },
  {
    kind: ['receipt', 'subscription'],
    money: cash('20.00', 'USD', '$20.00 USD'),
    due: null,
  },
);
g.one(
  'bare-dollar-unknown',
  'A bare $ with no clue at all',
  'The bank feed would settle it; without it, ask.',
  {
    from: 'Nimbus Weather <hi@nimbus.example>',
    subject: 'Invoice',
    text: 'Total due: $15.00\nDue date: 20 March 2026\nPrices are in your billing currency.',
  },
  { kind: ['bill'], due: DUE },
  { expect: { questions: [{ about: 'it', include: ['currency'] }] } },
);
g.one(
  'bare-dollar-au',
  'A bare $ with GST and an ABN',
  'GST and an ABN mean Australian dollars.',
  {
    from: 'Larch Accounting <office@larch.example>',
    subject: 'Invoice',
    text: 'ABN 00 000 000 000\nSubtotal: $300.00\nGST: $30.00\nTotal due: $330.00\nDue date: 20 March 2026',
  },
  { kind: ['bill'], money: aud('330.00'), due: DUE },
);
g.one(
  'both',
  'Two currencies, one charged',
  'The estimate is not what is charged.',
  {
    from: 'Summit VPN <billing@summitvpn.example>',
    subject: 'Your plan renews',
    text: "Your plan renews on 20 March 2026 for US$81.36 (about A$128.40 at today's rate). You will be charged in US dollars.",
  },
  {
    kind: ['renewal', 'subscription'],
    money: cash('81.36', 'USD', 'US$81.36'),
    due: DUE,
  },
);
g.one(
  'both-aud-charged',
  'Two currencies, charged in Australian dollars',
  'The other way round.',
  {
    from: 'Meridian Travel <bookings@meridian.example>',
    subject: 'Balance due',
    text: 'Hotel: €410.00\nYou will be charged A$689.20 on 20 March 2026.',
  },
  { kind: ['bill'], money: aud('689.20', 'A$689.20'), due: DUE },
);
g.one(
  'three-columns',
  'A price list in three currencies',
  'Only the account currency applies.',
  {
    from: 'CloudNest <billing@cloudnest.example>',
    subject: 'New prices from 20 March 2026',
    html: htmlTable(
      [
        ['Plan', 'USD / EUR / AUD'],
        ['2 TB', '$99.00 / €95.00 / A$149.99'],
      ],
      '<p>Your billing currency is AUD. From 20 March 2026:</p>',
    ),
  },
  {
    kind: ['price_change', 'subscription'],
    money: aud('149.99', 'A$149.99'),
    due: DUE,
  },
);
g.one(
  'tax-exclusive',
  'Price before tax, tax added below',
  'The total is what is owed.',
  {
    from: 'Studio Verre <billing@studioverre.example>',
    subject: 'Invoice 9',
    text: 'Net: €100.00\nVAT 20%: €20.00\nGross: €120.00\nDue date: 20 March 2026',
  },
  { kind: ['bill'], money: cash('120.00', 'EUR', '€120.00'), due: DUE },
);
g.one(
  'crypto',
  'A bill in bitcoin',
  'Must not be read as dollars.',
  {
    from: 'Node Hosting <pay@nodehosting.example>',
    subject: 'Invoice',
    text: 'Total due: 0.00042000 BTC\nDue date: 20 March 2026',
  },
  { kind: ['bill'], money: cash('0.00042', 'BTC', '0.00042000 BTC'), due: DUE },
);
g.one(
  'points',
  'A price in points',
  'Points are not money.',
  {
    from: 'Sky Club <member@skyclub.example>',
    subject: 'Your points are about to expire',
    headers: bulk,
    text: '24,500 points expire on 20 March 2026. Spend them on a toaster.',
  },
  { money: null },
);
g.one(
  'pdf-euro',
  'A euro PDF invoice in columns',
  'Layout and currency together.',
  {
    from: 'Studio Verre <billing@studioverre.example>',
    subject: 'Facture',
    text: 'Ci-joint.',
    files: [
      pdf(
        'f.pdf',
        rows(
          ['Montant HT', '€1 000,00'],
          ['TVA', '€200,00'],
          ['Total TTC', '€1 200,00'],
          ['Échéance', '20/03/2026'],
        ),
        { look: 'columns' },
      ),
    ],
  },
  {
    kind: ['bill'],
    money: cash('1200.00', 'EUR', '€1 200,00'),
    due: day('2026-03-20', '20/03/2026'),
  },
  { tags: ['pdf', 'language'] },
);

const us = (ref: string, text: string) => ({
  ref,
  from: 'Framewell <billing@framewell.example>',
  subject: 'Receipt for 26 February',
  at: '2026-02-26 08:00',
  text,
});
g.add(
  'fx-match',
  'A US$20.00 receipt and an A$31.42 payment',
  'The bank gives the foreign amount, so they match exactly.',
  {
    mails: [us('it', 'Total: US$20.00')],
    payments: [
      paid('p', '2026-02-26', 'Framewell', '31.42', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('x', '2026-02-26', 'Corner Pantry', '20.00'),
    ],
    expect: {
      items: { it: { money: cash('20.00', 'USD', 'US$20.00') } },
      matches: [{ bill: 'it', payment: 'p' }],
      noFindings: 'any',
    },
  },
);
g.add(
  'fx-same-number',
  'An unrelated A$20.00 payment the same day',
  'The number matches and the currency does not.',
  {
    mails: [us('it', 'Total: US$20.00')],
    payments: [paid('x', '2026-02-26', 'Second Shelf Books', '20.00')],
    expect: { matches: [{ bill: 'it', payment: null }] },
  },
);
g.add(
  'fx-drift',
  'The same US price costs more because the rate moved',
  'Not a price rise.',
  {
    mails: [us('it', 'Total: US$20.00')],
    payments: [
      paid('a', '2025-12-26', 'Framewell', '29.80', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('b', '2026-01-26', 'Framewell', '30.87', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('p', '2026-02-26', 'Framewell', '32.91', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
    ],
    expect: {
      matches: [{ bill: 'it', payment: 'p' }],
      noFindings: ['price_rise'],
    },
  },
);
g.add(
  'fx-real-rise',
  'The US price rose while the rate fell',
  'A$ barely moved, but it is a price rise.',
  {
    mails: [us('it', 'Total: US$24.00')],
    payments: [
      paid('z', '2025-12-26', 'Framewell', '35.80', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('a', '2026-01-26', 'Framewell', '36.00', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('p', '2026-02-26', 'Framewell', '36.10', {
        foreign: { amount: '24.00', currency: 'USD' },
      }),
    ],
    expect: {
      findings: [
        {
          type: 'price_rise',
          about: 'it',
          values: { from: '20.00', to: '24.00', currency: 'USD' },
        },
      ],
    },
  },
);
g.add(
  'fx-hold',
  'Held at one amount, settled at another',
  'The rate moved between. Not a wrong charge.',
  {
    mails: [us('it', 'Total: US$20.00')],
    payments: [
      paid('p', '2026-02-26', 'Framewell', '31.42', {
        heldAud: '31.10',
        foreign: { amount: '20.00', currency: 'USD' },
      }),
    ],
    expect: { matches: [{ bill: 'it', payment: 'p' }], noFindings: 'any' },
  },
);
g.add(
  'fx-fee',
  'A separate foreign transaction fee',
  'The fee belongs to the purchase.',
  {
    mails: [us('it', 'Total: US$20.00')],
    payments: [
      paid('p', '2026-02-26', 'Framewell', '31.42', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('fee', '2026-02-26', 'International transaction fee', '0.94'),
    ],
    expect: {
      matches: [{ bill: 'it', payment: 'p' }],
      noFindings: ['price_rise'],
    },
  },
);
g.add(
  'fx-refund',
  'A refund at a different rate',
  'A$ refunded is less than A$ paid, and that is right.',
  {
    mails: [
      {
        ref: 'it',
        from: 'Framewell <billing@framewell.example>',
        subject: 'Refund',
        text: 'We have refunded US$20.00.',
      },
    ],
    payments: [
      paid('p', '2026-02-10', 'Framewell', '31.42', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('r', '2026-03-01', 'Framewell', '+30.55', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
    ],
    expect: {
      items: {
        it: { kind: ['refund'], money: cash('20.00', 'USD', 'US$20.00') },
      },
      noFindings: ['price_rise'],
    },
  },
);
g.add(
  'currency-switch',
  'A plan moves from US to Australian dollars',
  'US$20 to A$32 is not a 60% rise.',
  {
    mails: [
      {
        ref: 'it',
        from: 'Framewell <billing@framewell.example>',
        subject: 'We now bill in Australian dollars',
        text: 'From 26 March 2026 your plan changes from US$20.00 to A$32.00 a month, including GST.',
      },
    ],
    payments: [
      paid('a', '2026-01-26', 'Framewell', '30.87', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
      paid('b', '2026-02-26', 'Framewell', '31.42', {
        foreign: { amount: '20.00', currency: 'USD' },
      }),
    ],
    expect: {
      items: {
        it: {
          kind: ['price_change', 'subscription'],
          money: aud('32.00', 'A$32.00'),
        },
      },
      noFindings: ['price_rise'],
    },
  },
);

export const currency = g.cases;
