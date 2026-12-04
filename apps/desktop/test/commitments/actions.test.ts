import { expect, test } from 'vitest';
import {
  type Action,
  actionsOf,
  type Choice,
  type ChoiceInput,
  choicesFor,
  dealOf,
} from '../../src/core/commitments/actions.ts';
import { findingsOf } from '../../src/core/commitments/findings.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import { happenedOf } from '../../src/core/commitments/happened.ts';
import { KINDS, type Kind } from '../../src/core/commitments/kinds.ts';
import {
  type MarkedPaid,
  recordOf,
} from '../../src/core/commitments/record.ts';
import { build } from './grouping.ts';
import { at, fact, item, monthly, pay } from './kit.ts';
import {
  brightgrid,
  fernlink,
  groupOf,
  marlo,
  quillon,
  rates,
  tallowwood,
  trailping,
} from './stories.ts';

const actions = (
  g: Group,
  kind: Kind | null,
  when: string,
  marks: MarkedPaid[] = [],
): Action[] => {
  const r = recordOf(g, null, at(when), at(when), 0, marks);
  return actionsOf(
    g,
    r,
    kind,
    happenedOf(g, r, findingsOf(g, r, at(when), at(when)), at(when)),
    at(when),
  );
};
const kinds = (g: Group, kind: Kind | null, when: string) =>
  actions(g, kind, when).map((a) => a.kind);
const one = <K extends Action['kind']>(
  g: Group,
  kind: Kind | null,
  when: string,
  of: K,
) =>
  actions(g, kind, when).find(
    (a): a is Extract<Action, { kind: K }> => a.kind === of,
  );
const bill = (
  from: string | null,
  facts: ReturnType<typeof fact>[],
  kind = 'bill',
) => groupOf('X', [item('b', '2026-03-01', from, kind, facts)], []);
const HELP = 'X <help@x.example>';

test.each<[Kind | null, string[]]>([
  ['locked_in', ['snooze']],
  [null, ['snooze']],
  ['one_off', ['snooze']],
  ['free_to_change', ['snooze', 'cancel']],
  ['optional', ['snooze', 'cancel']],
])('nothing new, %s', (kind, want) =>
  expect(
    kinds(music(['2025-12', '2026-01', '2026-02']), kind, '2026-02-20'),
  ).toEqual(want),
);

test('a one-off can be challenged where someone reads replies', () => {
  const facts = [
    fact('amount_due', '$640.00'),
    fact('due_date', '2026-06-20'),
    fact('reference', 'INV-7', { label: 'invoice' }),
  ];
  expect(one(bill(HELP, facts), 'one_off', '2026-03-05', 'challenge')).toEqual({
    kind: 'challenge',
    to: 'help@x.example',
    reference: null,
    about: 'b',
    subject: 'Re: b',
    why: 'invoice',
    amount: { cents: 64000, currency: 'AUD' },
  });
  expect(kinds(bill(HELP, facts), 'one_off', '2026-03-05')).toEqual([
    'challenge',
    'snooze',
  ]);
  expect(kinds(bill(null, facts), 'one_off', '2026-03-05')).toEqual(['snooze']);
});

test('rates: due or overdue they can be marked paid, and never cancelled or challenged', () => {
  for (const when of ['2026-02-20', '2026-03-05'])
    expect(kinds(rates.group(), 'locked_in', when)).toEqual(['paid', 'snooze']);
  expect(one(rates.group(), 'locked_in', '2026-02-20', 'paid')).toEqual({
    kind: 'paid',
    date: '2026-02-28',
    items: ['notice'],
    amount: { cents: 32840, currency: 'AUD' },
  });
  expect(
    kinds(
      rates.group([rates.notice], [rates.paid('2026-02-26')]),
      'locked_in',
      '2026-02-27',
    ),
  ).toEqual(['snooze']);
  expect(kinds(rates.group([]), 'locked_in', '2026-01-02')).toEqual(['snooze']);
});

test('expected by now with no bill, by hand, can be marked paid', () => {
  const past = ['2025-11-04', '2025-12-04', '2026-01-04'].map((d) =>
    pay('H', d, '13.99', { cardSuffix: null }),
  );
  expect(
    one(groupOf('H', [], past), 'locked_in', '2026-02-12', 'paid'),
  ).toEqual({
    kind: 'paid',
    date: '2026-02-04',
    items: [],
    amount: { cents: 1399, currency: 'AUD' },
  });
});

test('one nobody has put an amount on can be looked at and marked paid', () => {
  const g = bill(null, [
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'by_hand'),
  ]);
  expect(
    actions(g, 'locked_in', '2026-03-05').map((a) =>
      a.kind === 'paid' ? ['paid', a.amount] : a.kind,
    ),
  ).toEqual(['open', ['paid', null], 'snooze']);
});

test('a trial is cancelled first, unless it is locked in', () => {
  for (const kind of ['optional', 'free_to_change', null] as const)
    expect(kinds(marlo.group(), kind, '2026-03-06')).toEqual([
      'cancel',
      'snooze',
    ]);
  expect(kinds(marlo.group(), 'locked_in', '2026-03-06')).toEqual(['snooze']);
  expect(one(marlo.group(), 'optional', '2026-03-06', 'cancel')).toMatchObject({
    how: 'https://account.marlo.example/subscriptions',
    lastDay: { now: 'open' },
    warning: null,
  });
});

test('a trial that does not say how it is paid is not something to mark paid', () => {
  const unsaid = {
    ...marlo.welcome,
    facts: marlo.welcome.facts.filter((f) => f.kind !== 'paid_by'),
  };
  expect(kinds(marlo.group([unsaid]), 'optional', '2026-03-19')).toEqual([
    'cancel',
    'snooze',
  ]);
});

test('a price rise can be challenged, unless it is locked in', () => {
  expect(kinds(tallowwood.group(), 'free_to_change', '2026-03-06')).toEqual([
    'challenge',
    'snooze',
    'cancel',
  ]);
  expect(kinds(tallowwood.group(), null, '2026-03-06')).toEqual([
    'challenge',
    'snooze',
  ]);
  expect(kinds(tallowwood.group(), 'locked_in', '2026-03-06')).toEqual([
    'snooze',
  ]);
  expect(
    one(tallowwood.group(), 'free_to_change', '2026-03-06', 'challenge'),
  ).toEqual({
    kind: 'challenge',
    to: 'service@tallowwood.example',
    reference: 'TW-4471902',
    about: 'offer',
    subject: 'Re: offer',
    why: 'price',
    from: { cents: 41260, currency: 'AUD' },
    price: { cents: 49510, currency: 'AUD' },
  });
});

test('a failed payment can be fixed where there is a link, and looked at where there is not', () => {
  const failed = tallowwood.group(tallowwood.offer, tallowwood.problem);
  expect(kinds(failed, 'free_to_change', '2026-03-30')).toEqual([
    'fix',
    'challenge',
    'snooze',
    'cancel',
  ]);
  expect(one(failed, 'free_to_change', '2026-03-30', 'fix')).toEqual({
    kind: 'fix',
    link: 'https://account.tallowwood.example/policy',
    by: '2026-04-11',
  });
  expect(
    kinds(music(['2025-11', '2025-12', '2026-01']), 'optional', '2026-02-20'),
  ).toEqual(['open', 'snooze', 'cancel']);
});

test('what is cancelled and watched has nothing to do, but a last bill by hand is still paid', () => {
  expect([
    kinds(quillon.group(), 'optional', '2026-03-03 10:00'),
    kinds(
      marlo.group([marlo.welcome, marlo.cancelled]),
      'optional',
      '2026-03-20',
    ),
    kinds(brightgrid.group(true, false), 'free_to_change', '2026-02-10'),
  ]).toEqual([[], [], []]);
  const last = groupOf(
    'E',
    [
      item('e', '2026-03-01', HELP, 'bill', [
        fact('amount_due', '$60.00'),
        fact('due_date', '2026-03-20'),
        fact('paid_by', 'by_hand'),
      ]),
      item('left', '2026-03-05', HELP, 'cancellation', [fact('cancelled')]),
    ],
    [],
  );
  expect(kinds(last, 'free_to_change', '2026-03-10')).toEqual(['paid']);
});

test('charged after cancelling: it can be challenged, or looked at where nobody reads replies', () => {
  const g = (from: string) =>
    groupOf(
      'M',
      [
        item('t', '2026-03-01', from, 'trial', [
          fact('amount_due', '$29.00'),
          fact('trial_end', '2026-03-20'),
          fact('stop', 'https://m.example/stop'),
        ]),
        item('c', '2026-03-10', from, 'cancellation', [fact('cancelled')]),
      ],
      [pay('M', '2026-03-21', '29.00')],
    );
  expect(actions(g('M <help@m.example>'), 'optional', '2026-03-22')).toEqual([
    {
      kind: 'challenge',
      to: 'help@m.example',
      reference: null,
      about: expect.any(String),
      subject: expect.stringMatching(/^Re: /),
      why: 'charged',
      amount: { cents: 2900, currency: 'AUD' },
      on: '2026-03-21',
      cancelledOn: '2026-03-10',
    },
  ]);
  expect(kinds(g('M <no-reply@m.example>'), 'optional', '2026-03-22')).toEqual([
    'open',
  ]);
});

test('two amounts can be looked at and asked about; two sets of numbers to pay with only looked at', () => {
  const two = bill(HELP, [
    fact('amount_due', '$20.00', { part: 'a.pdf' }),
    fact('amount_due', '$25.00', { part: 'b.pdf' }),
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'automatic'),
  ]);
  expect(kinds(two, 'free_to_change', '2026-03-05')).toEqual([
    'open',
    'challenge',
    'snooze',
    'cancel',
  ]);
  expect(one(two, 'free_to_change', '2026-03-05', 'challenge')).toMatchObject({
    why: 'conflict',
    a: { cents: 2000, currency: 'AUD' },
    b: { cents: 2500, currency: 'AUD' },
  });
  const details = bill(HELP, [
    fact('amount_due', '$20.00'),
    fact('due_date', '2026-03-20'),
    fact('paid_by', 'automatic'),
    fact('payment_details', '111', { label: 'Biller' }),
    fact('payment_details', '222', { label: 'Biller code' }),
  ]);
  expect(kinds(details, 'free_to_change', '2026-03-05')).toEqual([
    'open',
    'snooze',
    'cancel',
  ]);
});

test('cancel is there with no link, and after the last safe day', () => {
  expect(
    one(
      music(['2025-12', '2026-01', '2026-02']),
      'optional',
      '2026-02-20',
      'cancel',
    ),
  ).toMatchObject({ how: null, warning: null });
  expect(
    one(marlo.group(), 'optional', '2026-03-21 12:00', 'cancel'),
  ).toMatchObject({ lastDay: { now: 'too_late' } });
  expect(
    one(trailping.group(), 'optional', '2026-02-01', 'cancel'),
  ).toMatchObject({
    how: 'https://account.trailping.example/devices',
    warning: 'It will not send SOS until you resume',
  });
});

test('each unpaid bill can be marked paid, the first due first', () => {
  const q = (id: string, when: string, due: string) =>
    item(id, when, null, 'bill', [
      fact('amount_due', '$328.40'),
      fact('due_date', due),
      fact('paid_by', 'by_hand'),
    ]);
  const g = groupOf(
    'C',
    [q('q3', '2025-10-22', '2025-11-30'), q('q4', '2026-01-22', '2026-02-28')],
    [],
  );
  expect(
    actions(g, 'locked_in', '2026-02-20').map(
      (a) => a.kind === 'paid' && [a.date, a.items],
    ),
  ).toEqual([['2025-11-30', ['q3']], ['2026-02-28', ['q4']], false]);
  expect(
    actions(g, 'locked_in', '2026-02-20', [
      { date: '2025-11-30', items: ['q3'], at: at('2026-02-19') },
    ]).map((a) => a.kind === 'paid' && a.date),
  ).toEqual(['2026-02-28', false]);
});

test('what is closed has nothing to do', () =>
  expect(
    kinds(brightgrid.group(true, true), 'free_to_change', '2026-09-01'),
  ).toEqual([]));

test('cancel is never offered on what is locked in, one-off or not known, on any day', () => {
  const groups = [
    tallowwood.group(),
    tallowwood.group(tallowwood.offer, tallowwood.problem),
    marlo.group(),
    rates.group(),
    rates.group([rates.notice, rates.reminder]),
    fernlink.group(),
    brightgrid.group(true, true),
    quillon.group(),
    trailping.group(),
    music(['2025-12', '2026-01', '2026-02']),
  ];
  for (const g of groups) {
    for (let d = 1; d <= 31; d++) {
      const when = `2026-03-${String(d).padStart(2, '0')}`;
      expect(kinds(g, 'locked_in', when)).not.toContain('cancel');
      if (g.company !== 'Marlo Office')
        for (const kind of ['one_off', null] as const)
          expect([g.company, kinds(g, kind, when)]).not.toEqual([
            g.company,
            expect.arrayContaining(['cancel']),
          ]);
    }
  }
});

test('nothing but paid is offered twice', () => {
  for (const g of [
    tallowwood.group(tallowwood.offer, tallowwood.problem),
    fernlink.group(),
    rates.group([rates.notice, rates.reminder]),
  ]) {
    for (const kind of [...KINDS, null]) {
      const got = kinds(g, kind, '2026-03-30').filter((k) => k !== 'paid');
      expect(new Set(got).size).toBe(got.length);
    }
  }
});

test.each([
  ['X <no-reply@x.example>', false],
  ['X <noreply@x.example>', false],
  ['X <do-not-reply@x.example>', false],
  ['X <donotreply@x.example>', false],
  ['X <help@x.example>', true],
  ['X <anna.oreply@x.example>', true],
])('whether %s can be written to: %s', (from, can) => {
  const facts = [
    fact('amount_due', '$20.00'),
    fact('due_date', '2026-03-20'),
    fact('every', '1 year'),
    fact('paid_by', 'automatic'),
  ];
  const g = groupOf(
    'X',
    [item('a', '2026-03-01', from, 'renewal', facts)],
    [pay('X', '2025-03-20', '10.00')],
  );
  expect(kinds(g, 'free_to_change', '2026-03-05').includes('challenge')).toBe(
    can,
  );
  const said = groupOf(
    'X',
    [item('a', '2026-03-01', from, 'renewal', [...facts, fact('no_replies')])],
    [pay('X', '2025-03-20', '10.00')],
  );
  expect(kinds(said, 'free_to_change', '2026-03-05')).not.toContain(
    'challenge',
  );
});

test('snooze says what was showing, and the deal', () => {
  expect(
    one(tallowwood.group(), 'free_to_change', '2026-03-06', 'snooze'),
  ).toMatchObject({
    seen: ['rise 412.60 495.10 AUD'],
    deal: { every: { n: 1, unit: 'year' }, paidBy: 'automatic' },
    lengths: [{ label: 'This payment' }, {}, {}],
  });
});

const built = (
  g: Group,
  when: string,
  choices: Choice[] = [],
  kind: Kind | null = 'free_to_change',
) => {
  const now = at(when);
  return build({
    evidence: g.items,
    payments: g.payments,
    choices,
    same: () => true,
    kind: () => kind,
    now,
    bankSeenTo: now,
  }).commitments[0]!;
};

test('a bill is to review until it is snoozed, and something that happened is not only to review', () => {
  const g = music(['2025-12', '2026-01', '2026-02']);
  const c = built(g, '2026-02-20');
  expect([c.kind, c.review, c.snoozed]).toEqual(['free_to_change', true, null]);
  const snooze = c.actions.find((a) => a.kind === 'snooze')!;
  const done: Choice = {
    anchors: [g.payments[0]!.id],
    at: at('2026-02-20'),
    kind: 'snooze',
    until: '2026-04-05',
    seen: snooze.kind === 'snooze' ? snooze.seen : [],
    deal: dealOf(g, c.record),
  };
  expect([
    built(g, '2026-02-21', [done]).review,
    built(g, '2026-02-21', [done]).snoozed,
  ]).toEqual([false, { until: '2026-04-05', deal: dealOf(g, c.record) }]);
  const later = music(['2025-12', '2026-01', '2026-02', '2026-03']);
  expect([
    built(later, '2026-04-05', [done]).review,
    built(later, '2026-06-01', [done]).snoozed,
  ]).toEqual([true, null]);
  expect(built(tallowwood.group(), '2026-03-06')).toMatchObject({
    review: false,
    snoozed: null,
  });
});

test('what is cancelled, marked paid or off the timeline is not to review', () => {
  expect(built(brightgrid.group(true, false), '2026-02-10').review).toBe(false);
  expect(built(rates.group([]), '2026-01-02').review).toBe(false);
  const paid: Choice = {
    anchors: ['notice'],
    at: at('2026-03-01'),
    kind: 'paid',
    date: '2026-02-28',
    items: ['notice'],
  };
  expect(built(rates.group(), '2026-03-02', [paid], 'locked_in').review).toBe(
    false,
  );
});

const music = (months: string[], amount = '13.99') =>
  groupOf('Waveform', [], monthly('Waveform', months, '04', amount));
const choice = (
  anchor: string,
  c: ChoiceInput,
  when = '2026-02-01',
): Choice => ({ anchors: [anchor], at: at(when), ...c });
const recordAt = (g: Group, when: string) =>
  recordOf(g, null, at(when), at(when));

test('a wobble in an exchange rate is the same deal', () => {
  const abroad = (last: string) =>
    groupOf(
      'F',
      [],
      ['29.80', '30.87', last].map((a, i) =>
        pay('F', `2026-0${i + 1}-02`, a, {
          foreign: { cents: -2000, currency: 'USD' },
        }),
      ),
    );
  const deal = (g: Group) => dealOf(g, recordAt(g, '2026-03-10'));
  expect(deal(abroad('31.00'))).toEqual(deal(abroad('32.91')));
});

const NONE = {
  snooze: null,
  stopped: null,
  stoppedAfter: null,
  paid: [],
  asked: [],
  archived: false,
};
const SNOOZE: ChoiceInput = {
  kind: 'snooze',
  until: '2026-04-01',
  seen: [],
  deal: { amount: null, every: null, paidBy: null },
};

test('choices belong to what holds their anchor, and the latest counts', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const anchor = g.payments[0]!.id;
  expect(choicesFor(g, [choice('elsewhere', { kind: 'stopped' })])).toEqual(
    NONE,
  );
  const deal = dealOf(g, recordAt(g, '2026-02-01'));
  const all = [
    choice(anchor, {
      kind: 'snooze',
      until: '2026-03-01',
      seen: ['rise'],
      deal,
    }),
    choice(anchor, { kind: 'stopped' }, '2026-02-02'),
    choice(
      anchor,
      { kind: 'snooze', until: null, seen: [], deal },
      '2026-02-03',
    ),
    choice(
      anchor,
      { kind: 'paid', date: '2026-02-28', items: ['n'] },
      '2026-02-05',
    ),
  ];
  expect(choicesFor(g, all)).toEqual({
    snooze: { until: null, at: at('2026-02-03'), seen: [], deal },
    stopped: at('2026-02-02'),
    stoppedAfter: null,
    paid: [{ date: '2026-02-28', items: ['n'], at: at('2026-02-05') }],
    asked: [],
    archived: false,
  });
});

test('a kind of choice that there used to be is passed over', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  expect(
    choicesFor(g, [
      choice(a, { kind: 'stopped' }),
      choice(a, { kind: 'remind', on: '2026-04-01' } as never),
    ]),
  ).toEqual({ ...NONE, stopped: at('2026-02-01') });
});

test('undo takes back only the last choice', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  const [stopped, snooze] = [
    choice(a, { kind: 'stopped' }),
    choice(a, SNOOZE, '2026-02-02'),
  ];
  const undo = choice(a, { kind: 'undo' }, '2026-02-03');
  expect(choicesFor(g, [stopped, snooze, undo])).toEqual({
    ...NONE,
    stopped: at('2026-02-01'),
  });
  expect(choicesFor(g, [stopped, snooze, undo, undo])).toEqual(NONE);
  expect(choicesFor(g, [undo, stopped]).stopped).toBe(at('2026-02-01'));
  expect(
    choicesFor(g, [
      stopped,
      choice('elsewhere', { kind: 'undo' }, '2026-02-03'),
    ]).stopped,
  ).toBe(at('2026-02-01'));
});

test('a letter that was sent cannot be taken back', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  const sent = {
    message: 'mail:m1',
    conversation: 't1',
    price: { cents: 1399, currency: 'AUD' },
    seen: ['rise'],
  };
  const asked = choice(a, { kind: 'asked', ...sent }, '2026-02-02');
  const want = [{ ...sent, at: at('2026-02-02'), known: [a] }];
  expect(choicesFor(g, [asked]).asked).toEqual(want);
  expect(
    choicesFor(g, [
      choice(a, { kind: 'stopped' }),
      asked,
      choice(a, { kind: 'undo' }, '2026-02-03'),
    ]),
  ).toEqual({ ...NONE, asked: want });
  expect(
    choicesFor(g, [asked, choice(a, { kind: 'undo' }, '2026-02-03')]).asked,
  ).toEqual(want);
  expect(
    choicesFor(g, [choice('elsewhere', { kind: 'asked', ...sent })]).asked,
  ).toEqual([]);
});

test('putting back takes away one kind of choice and leaves the rest', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  const all = [
    choice(a, { kind: 'stopped' }),
    choice(a, SNOOZE, '2026-02-02'),
    choice(a, { kind: 'paid', date: '2026-02-28', items: [] }, '2026-02-03'),
  ];
  const back = (what: 'snooze' | 'paid' | 'stopped') =>
    choicesFor(g, [...all, choice(a, { kind: 'back', what }, '2026-02-04')]);
  expect(back('stopped')).toMatchObject({
    stopped: null,
    snooze: { until: '2026-04-01' },
    paid: [{}],
  });
  expect(back('snooze')).toMatchObject({
    stopped: at('2026-02-01'),
    snooze: null,
    paid: [{}],
  });
  expect(back('paid')).toMatchObject({
    stopped: at('2026-02-01'),
    snooze: { until: '2026-04-01' },
    paid: [],
  });
});

test('the items of a mark follow what took their place', () => {
  const g = groupOf('X', [item('copy', '2026-02-01', null, 'bill', [])], []);
  const now = (id: string) => (id === 'gone' ? 'copy' : id);
  expect(
    choicesFor(
      g,
      [
        {
          anchors: ['gone'],
          at: 1,
          kind: 'paid',
          date: '2026-02-28',
          items: ['gone'],
        },
      ],
      now,
    ).paid,
  ).toEqual([{ date: '2026-02-28', items: ['copy'], at: 1 }]);
});

test('a choice follows what it was made about when that turns out to be a copy, or is replaced', () => {
  const g = music(['2025-12', '2026-01', '2026-02']);
  const now = (id: string) => (id === 'gone' ? g.payments[0]!.id : id);
  expect(
    choicesFor(g, [{ anchors: ['gone'], at: 1, kind: 'stopped' }]).stopped,
  ).toBeNull();
  expect(
    choicesFor(g, [{ anchors: ['gone'], at: 1, kind: 'stopped' }], now).stopped,
  ).toBe(1);
  expect(
    choicesFor(g, [
      { anchors: ['elsewhere', g.payments[1]!.id], at: 1, kind: 'stopped' },
    ]).stopped,
  ).toBe(1);
});

test('putting back a mark takes away only that one', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  const marks = ['2026-02-04', '2026-03-04'].map((date) =>
    choice(a, { kind: 'paid', date, items: [] }),
  );
  expect(
    choicesFor(g, [
      ...marks,
      choice(a, { kind: 'back', what: 'paid', date: '2026-03-04' }),
    ]).paid.map((m) => m.date),
  ).toEqual(['2026-02-04']);
});

test('cancelling too late keeps which charge it was too late for', () => {
  const g = music(['2025-11', '2025-12', '2026-01']);
  const a = g.payments[0]!.id;
  expect(
    choicesFor(g, [choice(a, { kind: 'stopped', after: '2026-02-04' })]),
  ).toMatchObject({ stopped: at('2026-02-01'), stoppedAfter: '2026-02-04' });
  expect(
    choicesFor(g, [
      choice(a, { kind: 'stopped', after: '2026-02-04' }),
      choice(a, { kind: 'stopped' }, '2026-03-01'),
    ]),
  ).toMatchObject({ stoppedAfter: null });
});

test('a challenge with no mail that states it begins a conversation about the account', () => {
  const paid = monthly(
    'Waveform',
    ['2025-11', '2025-12', '2026-01'],
    '04',
    '13.99',
  ).concat(pay('Waveform', '2026-02-04', '15.99'));
  const g = groupOf(
    'Waveform',
    [
      item(
        'hello',
        '2025-10-01',
        'Waveform <help@waveform.example>',
        'subscription',
        [fact('reference', 'WF-1', { label: 'account' })],
      ),
    ],
    paid,
    fact('reference', 'WF-1', { label: 'account' }),
  );
  expect(one(g, 'optional', '2026-02-20', 'challenge')).toMatchObject({
    about: null,
    subject: 'About my Waveform account (WF-1)',
  });
});
