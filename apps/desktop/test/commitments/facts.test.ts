import { expect, test } from 'vitest';
import { sydney } from '../../../simulator/src/time.ts';
import { check } from '../../src/core/commitments/facts.ts';

const SENT = sydney('2026-02-26', '15:12');
const part = (text: string, name = '') => [{ name, text }];
const raw = (
  kind: string,
  value: string,
  quote: string,
  label: string | null = null,
) => ({ kind, value, label, quote });
const one = (
  kind: string,
  value: string,
  quote: string,
  text = quote,
  label: string | null = null,
) => check([raw(kind, value, quote, label)], part(text), false, SENT);

test('a quote may differ in case, spacing and punctuation', () => {
  expect(
    one(
      'amount_due',
      '$84.10',
      'Amount due $84.10',
      'AMOUNT   DUE ..... $84.10',
    ),
  ).toMatchObject({
    doubtful: false,
    facts: [
      {
        kind: 'amount_due',
        money: { cents: 8410, currency: 'AUD' },
        part: '',
        fromImage: false,
      },
    ],
  });
});

test('words that are not in the item are dropped, and an amount dropped is doubtful', () => {
  expect(
    one('amount_due', '$84.10', 'Amount due $84.10', 'Nothing owed'),
  ).toEqual({ facts: [], doubtful: true });
  expect(one('warning', 'fees apply', 'a fee applies', 'Nothing owed')).toEqual(
    { facts: [], doubtful: false },
  );
});

test('words too short to mean anything are not a quote', () => {
  expect(one('warning', 'x', '...', 'Anything ...').facts).toEqual([]);
});

test('an amount that is not in its own quote is dropped', () => {
  expect(one('amount_due', '$48.10', 'Amount due $84.10')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(one('amount_due', '$69.00', 'You pay $69').facts).toHaveLength(1);
  expect(
    one('price', 'AUD 169.00/1 year', 'Plan price: AUD 169.00/1 year').facts[0]
      ?.money,
  ).toEqual({ cents: 16900, currency: 'AUD' });
  expect(
    one('amount_due', '1 250,00 €', 'Total 1 250,00 €').facts,
  ).toHaveLength(1);
  expect(one('amount_due', '$84.10', 'Bill 16 84.10').facts).toHaveLength(1);
  expect(one('amount_due', 'a lot', 'You owe a lot')).toEqual({
    facts: [],
    doubtful: false,
  });
});

test.each([
  ['2026-03-16', 'due on 16 March 2026', true],
  ['2026-03-26', 'due on 16 March 2026', false],
  ['2026-04-16', 'due on 16 March 2026', false],
  ['2025-03-16', 'due on 16 March 2026', false],
  ['2026-03-16', '16 mars 2026', true],
  ['2026-03-20', '20/03/2026', true],
  ['2026-03-16', '2026年3月16日', true],
  ['2026-03-22', 'Starting Sunday, March 22, 2026', true],
  ['2026-02-31', '31 February 2026', false],
  ['16 March 2026', 'due on 16 March 2026', true],
  ['March 16, 2026', 'due on March 16, 2026', true],
  ['16th Mar 2026', 'due 16th Mar 2026', true],
])('%s from "%s": %s', (date, quote, ok) => {
  const got = one('due_date', date, quote);
  expect([got.facts.map((f) => f.date), got.doubtful]).toEqual(
    ok ? [[date.startsWith('20') ? date : '2026-03-16'], false] : [[], true],
  );
});

test('a day said in relation to the mail is worked out here, whatever the model said', () => {
  const on = (quote: string) =>
    one('due_date', '2030-01-02', quote).facts[0]?.date;
  expect([
    on('Payment is due in 2 days'),
    on('due tomorrow'),
    on('due today'),
  ]).toEqual(['2026-02-28', '2026-02-27', '2026-02-26']);
});

test('lengths of time, ways of paying and labels are read, or the fact is dropped', () => {
  expect(
    one('notice', '2 days', 'Cancel at least 2 days before').facts[0]?.span,
  ).toEqual({ n: 2, unit: 'day' });
  expect(one('every', 'now and then', 'paid now and then').facts).toEqual([]);
  expect(
    one('paid_by', 'automatic', 'We will charge your card').facts[0]?.text,
  ).toBe('automatic');
  expect(one('paid_by', 'maybe', 'We will charge your card').facts).toEqual([]);
  expect(
    one(
      'reference',
      'TW-4471902',
      'Policy number: TW-4471902',
      undefined,
      'policy number',
    ).facts[0]?.label,
  ).toBe('policy');
  expect(
    one('reference', 'TW-4471902', 'Ref: TW-4471902', undefined, 'whatever')
      .facts[0]?.label,
  ).toBe('other');
  expect(one('due_date', 'soon', 'due soon')).toEqual({
    facts: [],
    doubtful: false,
  });
  expect(one('party', 'x', 'anything at all').facts).toEqual([]);
});

test('a link, reference or payment detail must itself be in the item', () => {
  const text = 'To stop: https://account.tallowwood.example/policy';
  expect(
    one('stop', 'https://account.tallowwood.example/policy', 'To stop:', text)
      .facts,
  ).toHaveLength(1);
  expect(
    one('stop', 'https://account.other.example/policy', 'To stop:', text).facts,
  ).toEqual([]);
  expect(
    one(
      'payment_details',
      '4100 7731 08',
      'BPAY reference 4100 7731 08',
      undefined,
      'BPAY reference',
    ).facts[0],
  ).toMatchObject({ text: '4100 7731 08', label: 'BPAY reference' });
  expect(
    one(
      'payment_details',
      '4100 7731 09',
      'BPAY reference 4100 7731 08',
      undefined,
      'BPAY reference',
    ),
  ).toEqual({ facts: [], doubtful: true });
});

test('a fact that only says something happened needs no value', () => {
  expect(
    one('cancelled', '', 'Your plan has been cancelled').facts[0]?.kind,
  ).toBe('cancelled');
});

test('the same fact twice in one place is kept once; in two places, twice', () => {
  const parts = [
    { name: '', text: 'You owe $10.00' },
    { name: 'a.pdf', text: 'You owe $10.00. Total you owe $10.00' },
  ];
  const r = raw('amount_due', '$10.00', 'You owe $10.00');
  expect(check([r, r], parts, false, SENT).facts.map((f) => f.part)).toEqual([
    '',
  ]);
  expect(
    check(
      [r, raw('amount_due', '$10.00', 'Total you owe $10.00')],
      parts,
      false,
      SENT,
    ).facts.map((f) => f.part),
  ).toEqual(['', 'a.pdf']);
});

test('a quote from a picture is kept and marked', () => {
  const got = check(
    [raw('amount_due', '$640.00', 'Amount due $640.00')],
    part('Please see attached.'),
    true,
    SENT,
  );
  expect(got).toMatchObject({
    doubtful: false,
    facts: [{ fromImage: true, money: { cents: 64000 } }],
  });
});

test.each([['none'], [null], [{}], [[7]], [[{ kind: 'amount_due' }]]])(
  'a list that is not facts (%j) is doubtful, not a failure',
  (bad) => {
    expect(check(bad, part('x'), false, SENT)).toEqual({
      facts: [],
      doubtful: true,
    });
  },
);

test('one good amount is enough: another that had to be dropped is not doubtful', () => {
  const text = 'Total charged $69.00. Reverts to the standard plan fee';
  const got = check(
    [
      raw('amount_due', '$69.00', 'Total charged $69.00'),
      raw('price', '$79.00', 'Reverts to the standard plan fee'),
    ],
    part(text),
    false,
    SENT,
  );
  expect([got.facts.map((f) => f.kind), got.doubtful]).toEqual([
    ['amount_due'],
    false,
  ]);
});

test('a missing discount or end of period is not doubtful', () => {
  expect(one('discount', '$63.20', 'New premium $495.10').doubtful).toBe(false);
  expect(
    one('period_end', '2026-02-26', 'Start: 26 January 2026').doubtful,
  ).toBe(false);
});

test('a card, a plan name or a method is not a number to pay with or be known by', () => {
  expect(
    one(
      'payment_details',
      'Visa card ending 4417',
      'your Visa card ending 4417',
      undefined,
      'card',
    ).facts,
  ).toEqual([]);
  expect(
    one(
      'payment_details',
      'bank transfer',
      'Pay by bank transfer',
      undefined,
      'method',
    ).facts,
  ).toEqual([]);
  expect(
    one('payment_details', '$34.00', 'payment of $34.00', undefined, 'payment')
      .facts,
  ).toEqual([]);
  expect(one('reference', 'Home Fast', 'Home Fast plan').facts).toEqual([]);
  expect(
    one(
      'reference',
      'Visa-8820',
      'Payment method: Visa-8820',
      undefined,
      'device',
    ).facts,
  ).toEqual([]);
  expect(one('reference', '9', 'Lot 9').facts).toEqual([]);
  expect(
    one(
      'reference',
      '16 January to 15 February 2026',
      '16 January to 15 February 2026',
    ).facts,
  ).toEqual([]);
});

test('a number said to be for BPAY is for paying, whatever it was called', () => {
  expect(
    one(
      'reference',
      '4100 7731 08',
      'BPAY reference 4100 7731 08',
      undefined,
      'other',
    ).facts[0],
  ).toMatchObject({ kind: 'payment_details', label: 'BPAY reference' });
});

test('a company has a name', () => {
  for (const v of ['20.00', '2026-02-26', 'https://a.example/x', 'automatic'])
    expect(one('company', v, `words with ${v} in them`).facts).toEqual([]);
  expect(
    one('company', 'Framewell', 'Thanks from Framewell').facts,
  ).toHaveLength(1);
});

test('money off is a discount, and nothing owed is not an amount', () => {
  expect(
    one('price', '$10', '$10 off for your first 6 months').facts[0]?.kind,
  ).toBe('discount');
  expect(one('amount_due', 'A$0.00', 'Total: A$0.00')).toEqual({
    facts: [],
    doubtful: false,
  });
});

test('how often and how it is paid are taken from the words about the amount when they are there', () => {
  const kinds = (quote: string) =>
    one('amount_due', '$169.00', quote).facts.map((f) => [
      f.kind,
      f.span ?? f.text,
    ]);
  expect(
    kinds('$169.00 will be charged to your card automatically every 1 year'),
  ).toEqual([
    ['amount_due', '$169.00'],
    ['every', { n: 1, unit: 'year' }],
    ['paid_by', 'automatic'],
  ]);
  expect(kinds('Renewal premium: $169.00 paid annually')).toEqual([
    ['amount_due', '$169.00'],
    ['every', { n: 1, unit: 'year' }],
  ]);
  expect(kinds('$169.00 for your first year')).toEqual([
    ['amount_due', '$169.00'],
  ]);
});

test('a way to stop is a link, an address or a number to call', () => {
  expect(
    one(
      'stop',
      'tell us before that date',
      'If you do not want to renew, tell us before that date',
    ).facts,
  ).toEqual([]);
  for (const v of ['https://a.example/stop', 'help@a.example', '1300 555 010'])
    expect(one('stop', v, `To stop: ${v}`).facts).toHaveLength(1);
});

test('only words about replies say that replies are not read', () => {
  expect(one('no_replies', 'yes', 'You can only pause once').facts).toEqual([]);
  expect(
    one('no_replies', 'yes', 'Replies to this email will not be read').facts,
  ).toHaveLength(1);
  expect(
    one('no_replies', 'yes', 'This mailbox is not monitored').facts,
  ).toHaveLength(1);
});

test('a rate is not an amount that was lost', () => {
  expect(one('price', '1.5%', 'A late charge of 1.5% per month').doubtful).toBe(
    false,
  );
});

test('a quote that stops just short of the amount is carried on to it, in the words of the item', () => {
  const text =
    'Your payment will be processed on or after: March 14, 2026 (UTC)\nYour current account balance is: $34.00\nThank you';
  const [f] = one(
    'amount_due',
    '$34.00',
    'Your payment will be processed',
    text,
  ).facts;
  expect(f).toMatchObject({
    money: { cents: 3400 },
    quote:
      'Your payment will be processed on or after: March 14, 2026 (UTC)\nYour current account balance is: $34.00',
  });
  expect(
    one(
      'amount_due',
      '$34.00',
      'Your payment will be processed',
      `Your payment will be processed ${'and so on '.repeat(30)} $34.00`,
    ).facts,
  ).toEqual([]);
  expect(
    one('amount_due', '$34.00', 'Your payment', 'Balance $34.00. Your payment')
      .facts,
  ).toEqual([]);
  expect(
    one('amount_due', '$4.00', 'Balance is', 'Balance is: $34.00').facts,
  ).toEqual([]);
});

test('a price the model worked out is dropped, and is no reason to doubt the item', () => {
  expect(one('price', '$79.00', 'reverts to the standard plan fee')).toEqual({
    facts: [],
    doubtful: false,
  });
});

test('money off said with an offer is a discount', () => {
  const got = one(
    'joining_offer',
    '6 months',
    '$10 off for your first 6 months',
  ).facts;
  expect(got.map((f) => [f.kind, f.money?.cents ?? f.span?.n])).toEqual([
    ['joining_offer', 6],
    ['discount', 1000],
  ]);
});

test('the days a bill is for are found in its words when the model leaves them out', () => {
  const text =
    'Here is your bill for 8 December 2025 to 7 January 2026. Amount: $142.60';
  const got = check(
    [raw('amount_due', '$142.60', 'Amount: $142.60')],
    part(text),
    false,
    SENT,
  ).facts;
  expect(got[1]).toMatchObject({
    kind: 'period_end',
    date: '2026-01-07',
    quote: '8 December 2025 to 7 January 2026',
  });
  expect(
    check(
      [raw('company', 'Kestrel', 'Kestrel')],
      part('Kestrel is open 1 March 2026 to 3 March 2026'),
      false,
      SENT,
    ).facts,
  ).toHaveLength(1);
});

test('how often is found wherever it is said, but not in a rate or a warning', () => {
  expect(
    one(
      'company',
      'Framewell',
      'Framewell, for your recurring Professional (monthly) subscription',
    ).facts.map((f) => f.kind),
  ).toEqual(['company', 'every']);
  expect(
    one(
      'amount_due',
      '$34.00',
      'You owe $34.00. A charge of 1.5% per month applies',
    ).facts.map((f) => f.kind),
  ).toEqual(['amount_due']);
  expect(
    one(
      'warning',
      'pause once',
      'You can only pause once per monthly billing cycle',
    ).facts.map((f) => f.kind),
  ).toEqual(['warning']);
});

test('where else an amount is printed is known', () => {
  const parts = [
    { name: '', text: 'Total: $329.29' },
    { name: 'a.pdf', text: 'Instalment $328.40 Total $329.29' },
  ];
  const got = check(
    [
      raw('amount_due', '$329.29', 'Total: $329.29'),
      raw('amount_due', '$328.40', 'Instalment $328.40'),
    ],
    parts,
    false,
    SENT,
  ).facts;
  expect(got.map((f) => f.printedIn)).toEqual([['', 'a.pdf'], ['a.pdf']]);
});

test('how often is found just after a quote that stopped short of it', () => {
  const got = one(
    'amount_due',
    '$668.00',
    'Renewal premium: $668.00',
    'Renewal premium: $668.00 paid annually, charged to your card.',
  ).facts;
  expect(got[1]).toMatchObject({
    kind: 'every',
    quote: 'paid annually',
    span: { n: 1, unit: 'year' },
  });
  expect(
    one(
      'amount_due',
      '$668.00',
      'Renewal premium: $668.00',
      'Renewal premium: $668.00. Our interest rate is 9.0% a year',
    ).facts,
  ).toHaveLength(1);
});

test('a payment reference is for paying', () => {
  expect(
    one(
      'reference',
      '1187 5520 1189 3',
      'Payment reference 1187 5520 1189 3',
      undefined,
      'other',
    ).facts[0],
  ).toMatchObject({ kind: 'payment_details', label: 'Payment reference' });
});

test.each([
  ['2025-01-05', 'due 5 January', '2025-12-20', '2026-01-05'],
  ['2031-01-05', 'due 5 January', '2025-12-20', '2026-01-05'],
  ['2026-12-28', 'due 28 December', '2026-01-03', '2025-12-28'],
  ['2026-11-20', 'due 20/03/2026', '2026-02-26', '2026-03-20'],
  ['2026-03-04', 'due 03/04/2026', '2026-02-26', '2026-04-03'],
  ['2026-03-25', 'due 03/25/2026', '2026-02-26', '2026-03-25'],
  ['2026-03-16', 'fällig am 16.03.2026', '2026-02-26', '2026-03-16'],
  ['2026-04-16', '2026年3月16日', '2026-02-26', null],
])('%s from "%s" in a mail of %s is %s', (value, quote, sent, want) => {
  const got = check(
    [raw('due_date', value, quote)],
    part(quote),
    false,
    sydney(sent),
  );
  expect(got.facts[0]?.date ?? null).toBe(want);
});

test('a number to pay with is the whole number, not part of one', () => {
  const details = (value: string, quote: string, text: string) =>
    check(
      [raw('payment_details', value, quote, 'BPAY reference')],
      part(text),
      false,
      SENT,
    );
  expect(details('4100 7731', 'Ref: 4100 7731', 'Ref: 4100 7731 08')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(
    details('4100 7731', 'Ref: 4100 7731 08', 'Ref: 4100 7731 08'),
  ).toEqual({ facts: [], doubtful: true });
  expect(
    details('99001188', 'Biller code 9900118842', 'Biller code 9900118842')
      .facts,
  ).toEqual([]);
  expect(
    details('4100 7731 08', 'Ref: 4100 7731 08', 'Ref: 4100 7731 08').facts,
  ).toHaveLength(1);
  expect(
    details('4713', 'Biller Code: 4713', 'Biller Code: 4713 Ref: 22').facts,
  ).toHaveLength(1);
});

test('an amount is the whole amount, not the end of a larger one', () => {
  expect(
    one('amount_due', '$84.10', '$84.10', 'Total $1,184.10').facts,
  ).toEqual([]);
  expect(
    one(
      'amount_due',
      '$84.10',
      '$84.10',
      'Total $1,184.10, of which $84.10 is GST',
    ).facts,
  ).toHaveLength(1);
  expect(one('amount_due', '$84.10', '$84.1', 'Total $84.10').facts).toEqual(
    [],
  );
});

test('an account in credit owes nothing', () => {
  expect(one('amount_due', '-$84.10', 'Balance: -$84.10')).toEqual({
    facts: [],
    doubtful: false,
  });
});

test('amounts do not match across a 100x shift or a year in the quote', () => {
  expect(one('amount_due', '$8,410.00', 'Amount due $84.10')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(one('amount_due', '$1.00', 'Total $100')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(one('amount_due', '$20.26', 'Due on 15 March 2026')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(one('amount_due', '$1.05', 'Total $10.5')).toEqual({
    facts: [],
    doubtful: true,
  });
  expect(one('amount_due', '$10.50', 'Total $10.5').facts).toHaveLength(1);
  expect(one('amount_due', '$84.10', 'You owe $84.10.').facts).toHaveLength(1);
});

test('dates work alongside "may", multiple months, multiple numeric dates, or numbered references', () => {
  expect(
    one('due_date', '2026-03-20', 'You may cancel before 20 March 2026')
      .facts[0]?.date,
  ).toBe('2026-03-20');
  expect(
    one('due_date', '2030-01-02', 'You may pay in 2 days').facts[0]?.date,
  ).toBe('2026-02-28');
  expect(
    one('due_date', '2026-02-05', 'Your January bill is due on 5 February 2026')
      .facts[0]?.date,
  ).toBe('2026-02-05');
  expect(
    one('period_end', '2026-01-07', '8 December 2025 to 7 January 2026')
      .facts[0]?.date,
  ).toBe('2026-01-07');
  expect(
    one(
      'due_date',
      '2026-03-16',
      'Statement 01/02/2026 to 28/02/2026, due 16/03/2026',
    ).facts[0]?.date,
  ).toBe('2026-03-16');
  expect(
    one(
      'due_date',
      '2026-03-04',
      'Period 01/02/2026 to 28/02/2026, due 03/04/2026',
    ).facts[0]?.date,
  ).toBe('2026-04-03');
  expect(
    one('due_date', '2026-03-27', 'Ref 01-02-26 due 27 March 2026').facts[0]
      ?.date,
  ).toBe('2026-03-27');
  expect(
    one('due_date', '2026-03-27', 'Ref 12-34-56 due 27 March 2026').facts[0]
      ?.date,
  ).toBe('2026-03-27');
  expect(one('due_date', '2026-03-01', '01/02/2026 to 28/03/2026')).toEqual({
    facts: [],
    doubtful: true,
  });
});

test('a dropped payment detail mislabelled as a reference still marks the item doubtful', () => {
  expect(
    one(
      'reference',
      '4100 7731',
      'BPAY reference 4100 7731 08',
      undefined,
      'other',
    ),
  ).toEqual({ facts: [], doubtful: true });
  expect(
    one(
      'payment_details',
      '4100 7731 08',
      'BPAY reference 4100\u00a07731\u00a008',
      undefined,
      'BPAY reference',
    ).facts,
  ).toHaveLength(1);
});

test('a quote saying a payment will not be taken automatically does not add automatic paid_by', () => {
  expect(
    one(
      'amount_due',
      '$495.10',
      '$495.10 will not be charged automatically',
    ).facts.map((f) => f.kind),
  ).toEqual(['amount_due']);
  expect(
    one(
      'amount_due',
      '$495.10',
      '$495.10 does not renew automatically',
    ).facts.map((f) => f.kind),
  ).toEqual(['amount_due']);
});
