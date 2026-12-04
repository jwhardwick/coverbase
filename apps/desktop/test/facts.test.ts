import { expect, test } from 'vitest';
import type { Choice } from '../src/core/commitments/actions.ts';
import type { Group } from '../src/core/commitments/group.ts';
import type { Kind } from '../src/core/commitments/kinds.ts';
import type { Evidence } from '../src/core/commitments/types.ts';
import { type Board, boardOf } from '../src/core/view.ts';
import { foundOf, rowsOf, sourceOf, topOf } from '../src/present/facts.ts';
import { dueRows } from '../src/present/rows.ts';
import { outcomeOf } from '../src/present/status.ts';
import { build } from './commitments/grouping.ts';
import { at, fact, item, monthly, pay } from './commitments/kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  marlo,
  rates,
  tallowwood,
} from './commitments/stories.ts';
import { boardOn, find } from './commitments/world.ts';

const board = boardOn('2026-03-05 09:00');
const renewal = boardOn('2026-03-05 23:00');
const on = (company: string) =>
  company === 'Tallowwood Insurance' ? renewal : board;
const top = (company: string) => topOf(find(on(company), company), on(company));
const rows = (company: string) =>
  rowsOf(find(on(company), company), on(company)).map((r) => [
    r.label,
    r.value,
  ]);

const made = (
  g: Group,
  when: string,
  kind: Kind | null = 'free_to_change',
  choices: Choice[] = [],
): Board => {
  const now = at(when);
  return boardOf(
    build({
      evidence: g.items,
      payments: g.payments,
      choices,
      same: () => true,
      kind: () => kind,
      now,
      bankSeenTo: now,
    }),
    now,
    (id) => ({
      title: id,
      from: 'X <help@x.example>',
      at: g.items.find((i) => i.itemId === id)!.at,
    }),
    g.payments,
    {},
  );
};
const topIn = (b: Board) => topOf(b.commitments[0]!, b);
const rowsIn = (b: Board) =>
  Object.fromEntries(
    rowsOf(b.commitments[0]!, b).map((r) => [r.label, r.value]),
  );

test.each([
  [
    'Northbank Home Loan',
    'Sat 14 Mar · in 9 days',
    'Same price since at least Feb 2024',
    false,
  ],
  ['Northbank City Council', '5 days overdue', 'Was due Sat 28 Feb', true],
  [
    'Tallowwood Insurance',
    'Up $82.50 this year',
    'From $412.60 last year to $495.10, up 20.0%.',
    false,
  ],
  [
    'Waveform Music',
    '$167.88 a year',
    'Same price since at least Feb 2024',
    false,
  ],
  [
    'Marlo Office',
    'Free trial ends Sun 22 Mar',
    'Then $169.00 a year. Cancel by Fri 20 Mar, 11:00 am',
    false,
  ],
  ['Alder Street Owners', 'Due Fri 20 Mar · in 15 days', null, false],
  [
    'Brightgrid Energy',
    'Watching that no charge lands',
    'Cancelled. One would land Tue 24 Mar',
    false,
  ],
  [
    'Pebble Mobile',
    'Same price as a year ago',
    'Same price since at least Feb 2024',
    false,
  ],
])('%s', (company, big, line, late) => {
  const t = top(company);
  expect({
    ...t,
    line:
      t.line?.replace(/,? (\d+ Mar),? /, ' $1, ').replace(/\s+am/, ' am') ??
      null,
  }).toEqual({ big, line, late, also: [] });
});

test('rows: optional', () =>
  expect(rows('Waveform Music')).toEqual([
    ['Next payment', 'Mon 9 Mar · in 4 days'],
    ['Paid so far', '$349.75 over 25 payments'],
  ]));

test('rows: overdue by hand', () =>
  expect(rows('Northbank City Council')).toEqual([
    ['A year ago', '$312.80, so up 5.0%'],
    ['Last 4 bills', '2 paid late'],
    ['Amount', '$328.40'],
    ['BPAY biller code', '9900118842'],
    ['BPAY reference', '4100 7731 08'],
    ['They warn', expect.stringContaining('9.0% a year')],
  ]));

test('rows: a price rise', () =>
  expect(rows('Tallowwood Insurance').map(([l]) => l)).toEqual([
    'Renews',
    'Last safe moment to act',
    'They warn',
  ]));

test('rows: a one-off, or the first bill from someone', () =>
  expect(rows('Alder Street Owners')).toEqual([
    ['Paid before', 'No earlier payment to them seen'],
    ['To pay with', 'Not found in the bill'],
  ]));

test('rows: locked in says nothing of what it came to', () =>
  expect(rows('Northbank Home Loan')).toEqual([]));

test('what can be copied is exact', () => {
  const copies = rowsOf(find(board, 'Northbank City Council'), board)
    .filter((r) => r.copy)
    .map((r) => r.copy);
  expect(copies).toEqual(['328.40', '9900118842', '4100 7731 08']);
});

test('where it is from opens the mail, or the bank', () => {
  const waveform = find(board, 'Waveform Music');
  expect(sourceOf(waveform, board).itemId).toBeNull();
  const t = find(renewal, 'Tallowwood Insurance');
  expect(renewal.items[sourceOf(t, renewal).itemId!]!.title).toBe(
    'Your Tallowwood contents insurance renewal offer',
  );
});

test('charged after cancelling', () => {
  const b = made(
    marlo.group(
      [marlo.welcome, marlo.cancelled, marlo.receipt],
      [marlo.charge],
    ),
    '2026-03-24',
  );
  expect(topIn(b)).toEqual({
    big: 'Charged $169.00 after cancelling',
    line: 'On Mon 23 Mar. Cancelled on Thu 19 Mar',
    also: [],
    late: true,
  });
});

test('a failed payment, and what else happened under it', () => {
  const b = made(
    tallowwood.group(tallowwood.offer, tallowwood.problem),
    '2026-03-30',
  );
  expect(topIn(b)).toEqual({
    big: 'Payment failed',
    line: 'They want it fixed by Sat 11 Apr · in 12 days',
    also: ['Goes up $82.50 (20.0%), from $412.60 to $495.10'],
    late: true,
  });
});

test('late, with no bill', () =>
  expect(
    topIn(
      made(
        groupOf(
          'W',
          [],
          monthly('W', ['2025-11', '2025-12', '2026-01'], '04', '13.99'),
        ),
        '2026-02-12',
      ),
    ),
  ).toEqual({
    big: 'Not seen in the bank yet',
    line: 'Expected Wed 4 Feb · 8 days ago',
    also: [],
    late: true,
  }));

test('two amounts, and two of something else', () => {
  const two = (facts: ReturnType<typeof fact>[]) =>
    made(
      groupOf(
        'X',
        [
          item('b', '2026-03-01', 'X <help@x.example>', 'bill', [
            fact('paid_by', 'automatic'),
            ...facts,
          ]),
        ],
        [],
      ),
      '2026-03-05',
    );
  expect(
    topIn(
      two([
        fact('amount_due', '$20.00', { part: 'a.pdf' }),
        fact('amount_due', '$25.00', { part: 'b.pdf' }),
        fact('due_date', '2026-03-20'),
      ]),
    ),
  ).toMatchObject({ big: 'Two different amounts', line: '$20.00 and $25.00' });
  expect(
    topIn(
      two([
        fact('amount_due', '$20.00'),
        fact('due_date', '2026-03-20'),
        fact('payment_details', '111', { label: 'Biller' }),
        fact('payment_details', '222', { label: 'Biller code' }),
      ]),
    ),
  ).toMatchObject({ big: 'Two sets of payment details', line: '111 and 222' });
  expect(
    topIn(
      two([
        fact('amount_due', '$20.00'),
        fact('due_date', '2026-03-20', { part: 'a.pdf' }),
        fact('due_date', '2026-03-21', { part: 'b.pdf' }),
      ]),
    ),
  ).toMatchObject({
    big: 'Two different dates',
    line: 'Fri 20 Mar and Sat 21 Mar',
  });
});

test('an amount not known says what it usually is', () => {
  const unknown = (company: string, usual: object | null) => {
    const c = find(board, company);
    return topOf(
      {
        ...c,
        happened: [
          {
            type: 'unknown',
            key: 'unknown',
            at: null,
            finding: null,
            jump: null,
          },
        ],
        about: { ...c.about, usual: usual as never },
      },
      board,
    );
  };
  expect(unknown('Alder Street Owners', null)).toMatchObject({
    big: 'Amount not known yet',
    line: 'Due Fri 20 Mar · in 15 days',
  });
  const aud = (cents: number) => ({ cents, currency: 'AUD' });
  expect(
    unknown('Waveform Music', {
      last: aud(9900),
      low: aud(8415),
      high: aud(14260),
    }).line,
  ).toBe('Last $99.00, usually $84.15 to $142.60');
  expect(
    unknown('Waveform Music', {
      last: aud(9900),
      low: aud(9900),
      high: aud(9900),
    }).line,
  ).toBe('Last $99.00');
});

test('a discount ending, and a jump', () => {
  const old = pay('Corner Shop', '2025-01-02', '4.00');
  expect(
    topIn(made(fernlink.group(undefined, [old]), '2026-02-10')),
  ).toMatchObject({
    big: 'Discount ends Sat 28 Feb',
    line: '$69.00 becomes $79.00',
  });
  const grid = groupOf(
    'Brightgrid Energy',
    [
      item(
        'b',
        '2026-02-10',
        'Brightgrid Energy <help@brightgrid.example>',
        'bill',
        [
          fact('company', 'Brightgrid Energy'),
          fact('amount_due', '$190.00'),
          fact('due_date', '2026-02-24'),
          fact('paid_by', 'automatic'),
        ],
      ),
    ],
    brightgrid.past,
  );
  expect(topIn(made(grid, '2026-02-12'))).toMatchObject({
    big: 'Higher than usual',
    line: '$190.00. The most in the year before was $142.60',
  });
});

test('marked paid, and disputed', () => {
  const mark: Choice = {
    anchors: ['notice'],
    at: at('2026-03-01'),
    kind: 'paid',
    date: '2026-02-28',
    items: ['notice'],
  };
  expect(topIn(made(rates.group(), '2026-03-02', 'locked_in', [mark]))).toEqual(
    {
      big: 'You marked this paid',
      line: 'The bank has not shown it yet',
      also: [],
      late: false,
    },
  );
  expect(
    topIn(
      made(
        rates.group([rates.notice, rates.reminder]),
        '2026-03-12',
        'locked_in',
        [mark],
      ),
    ),
  ).toMatchObject({
    big: '12 days overdue',
    line: 'They say this is not paid. Was due Sat 28 Feb',
    late: true,
  });
});

test('free to change: up, down and unknown on a year ago', () => {
  const year = [
    '2025-02',
    '2025-03',
    '2025-04',
    '2025-05',
    '2025-06',
    '2025-07',
    '2025-08',
    '2025-09',
    '2025-10',
    '2025-11',
    '2025-12',
  ];
  const g = (last: string) =>
    groupOf(
      'Pebble',
      [],
      [
        ...monthly('Pebble', year, '09', '30.00'),
        ...monthly('Pebble', ['2026-01', '2026-02'], '09', last),
      ],
    );
  expect(topIn(made(g('33.00'), '2026-02-20'))).toMatchObject({
    big: 'Up $3.00 on a year ago',
    line: 'A 10.0% rise, from $30.00 to $33.00',
  });
  expect(topIn(made(g('27.00'), '2026-02-20'))).toMatchObject({
    big: 'Down $3.00 on a year ago',
    line: 'A 10.0% drop, from $30.00 to $27.00',
  });
  const young = made(
    groupOf(
      'Pebble',
      [],
      monthly('Pebble', ['2025-12', '2026-01', '2026-02'], '09', '30.00'),
    ),
    '2026-02-20',
  );
  expect(topIn(young).big).toBe('Mon 9 Mar · in 17 days');
  expect(rowsIn(young)['Cost per year']).toBe('$360.00');
});

test('a bill with no next date says so and throws nothing', () => {
  const b = made(brightgrid.group(true, true), '2026-09-01');
  expect(topIn(b)).toMatchObject({ big: 'Finished', late: false });
  expect(() => rowsIn(b)).not.toThrow();
});

test('higher than usual names the most in the year before, and it is always less', () => {
  const past = [
    pay('Elm Water', '2024-11-20', '600.00'),
    ...['2025-02-20', '2025-05-20', '2025-08-20', '2025-11-20'].map((d, i) =>
      pay('Elm Water', d, `${300 + i}.00`),
    ),
  ];
  const bill = item(
    'b',
    '2026-02-10',
    'Elm Water <help@elmwater.example>',
    'bill',
    [
      fact('company', 'Elm Water'),
      fact('amount_due', '$400.00'),
      fact('due_date', '2026-02-24'),
      fact('paid_by', 'automatic'),
    ],
  );
  expect(
    topIn(made(groupOf('Elm Water', [bill], past), '2026-02-12')),
  ).toMatchObject({
    big: 'Higher than usual',
    line: '$400.00. The most in the year before was $303.00',
  });
});

test('a bill by hand with no amount says when it is due', () => {
  const c = find(board, 'Alder Street Owners');
  expect(
    topOf(
      {
        ...c,
        happened: [
          { type: 'due', key: 'due', at: null, finding: null, jump: null },
        ],
      },
      board,
    ).big,
  ).toBe('Due Fri 20 Mar · in 15 days');
});

test('cancelled too late for one charge says so', () => {
  const choice: Choice = {
    anchors: [find(board, 'Waveform Music').payments[0]!],
    at: at('2026-03-05'),
    kind: 'stopped',
    after: '2026-03-09',
  };
  const b = boardOn('2026-03-05 10:00', [choice]);
  expect(topOf(find(b, 'Waveform Music'), b)).toMatchObject({
    big: 'Watching that no charge lands',
    line: 'You cancelled it, they have not confirmed. It was too late to stop Mon 9 Mar’s charge',
  });
});

const ME = 'robin.ellery@mailbox.example';
const asking = (items: Evidence[], replied: boolean, over: object = {}) => {
  const now = at('2026-03-12');
  const g = tallowwood.group(...items);
  const asked: Choice = {
    anchors: ['offer'],
    at: at('2026-03-06'),
    kind: 'asked',
    message: 'mail:sent',
    conversation: 't',
    price: { cents: 49510, currency: 'AUD' },
    seen: ['rise 412.60 495.10 AUD'],
    ...over,
  };
  const posts = [
    { itemId: 'mail:sent', at: at('2026-03-06'), from: ME },
    ...(replied
      ? [
          {
            itemId: 'reply',
            at: at('2026-03-11 10:00'),
            from: 'T <service@tallowwood.example>',
          },
        ]
      : []),
  ];
  const built = build({
    evidence: g.items,
    payments: g.payments,
    choices: [asked],
    same: () => true,
    kind: () => 'free_to_change',
    conversation: () => posts,
    now,
    bankSeenTo: now,
  });
  const b = boardOf(
    built,
    now,
    (id) => ({
      title: `about ${id}`,
      from: id === 'mail:sent' ? ME : 'T <service@tallowwood.example>',
      at: at('2026-03-06'),
    }),
    g.payments,
    {},
  );
  return { b, c: b.commitments[0]! };
};

test('the case keeps what was found as it was found, also when the price comes down', () => {
  const want = {
    at: tallowwood.offer.at,
    line: 'Found a rise of $82.50',
    sources: [
      { itemId: 'offer', quote: 'amount_due $495.10' },
      { paymentId: tallowwood.lastYear.id },
    ],
  };
  for (const items of [
    [tallowwood.offer],
    [tallowwood.offer, tallowwood.refused],
    [tallowwood.offer, tallowwood.lower],
  ])
    expect(foundOf(asking(items, items.length > 1).c)).toEqual(want);
});

test('the case of something other than a price is what was found about it', () => {
  const { c } = asking([tallowwood.offer], false, { price: null });
  expect(foundOf(c)).toMatchObject({
    line: 'Goes up $82.50 (20.0%), from $412.60 to $495.10',
    sources: [{ itemId: 'offer' }, {}],
  });
});

test('the case of a bill that gives two answers is the two answers', () => {
  const two = {
    ...tallowwood.offer,
    facts: [
      ...tallowwood.offer.facts.filter((f) => f.kind !== 'paid_by'),
      fact('paid_by', 'by_hand'),
      fact('due_date', '2026-03-30', { part: 'offer.pdf' }),
    ],
  };
  const key = asking([two], false).c.happened.find(
    (h) => h.type === 'two_answers',
  )!.key;
  expect(
    foundOf(asking([two], false, { price: null, seen: [key] }).c)!.line,
  ).toBe('Two answers for the date: 2026-03-27 and 2026-03-30');
});

test('a reply heads a bill that was paid before anybody read it', () => {
  const now = at('2026-03-29');
  const g = groupOf(
    'Tallowwood Insurance',
    [tallowwood.offer, tallowwood.refused],
    [tallowwood.lastYear, pay('Tallowwood Insurance', '2026-03-27', '495.10')],
    tallowwood.group().reference,
  );
  const asked: Choice = {
    anchors: ['offer'],
    at: at('2026-03-06'),
    kind: 'asked',
    message: 'mail:sent',
    conversation: 't',
    price: { cents: 49510, currency: 'AUD' },
    seen: [],
  };
  const posts = [
    { itemId: 'mail:sent', at: at('2026-03-06'), from: ME },
    {
      itemId: 'reply',
      at: at('2026-03-11 10:00'),
      from: 'T <service@tallowwood.example>',
    },
  ];
  const b = boardOf(
    build({
      evidence: g.items,
      payments: g.payments,
      choices: [asked],
      same: () => true,
      conversation: () => posts,
      now,
      bankSeenTo: now,
    }),
    now,
    (id) => ({ title: id, from: 'T <t@t.example>', at: now }),
    g.payments,
    {},
  );
  expect([topIn(b).big, dueRows(b).map((r) => r.day)]).toEqual([
    'No change: still $495.10',
    ['2027-03-27'],
  ]);
});

test('how a case stands, in one line', () => {
  const line = (items: Evidence[], replied: boolean, over: object = {}) =>
    outcomeOf(asking(items, replied, over).c);
  expect(line([tallowwood.offer], false)).toEqual({
    text: 'No reply yet',
    how: null,
    good: false,
  });
  expect(line([tallowwood.offer, tallowwood.refused], true)).toEqual({
    text: 'No change: still $495.10',
    how: 'worked out from their reply',
    good: false,
  });
  expect(line([tallowwood.offer, tallowwood.lower], true)).toEqual({
    text: 'Down to $451.00',
    how: 'worked out from their reply',
    good: true,
  });
  expect(
    line([tallowwood.offer, tallowwood.refused], true, { price: null }),
  ).toEqual({ text: 'They replied', how: null, good: false });
});

test('letters are on the board, and what a card is from is the reply once there is one', () => {
  const { b, c } = asking([tallowwood.offer], true);
  expect([b.items['mail:sent']?.from, b.items.reply?.title]).toEqual([
    ME,
    'about reply',
  ]);
  expect(sourceOf(c, b).itemId).toBe('reply');
  const waiting = asking([tallowwood.offer], false);
  expect(sourceOf(waiting.c, waiting.b).itemId).toBe('offer');
});
