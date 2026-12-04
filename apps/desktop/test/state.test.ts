import { expect, test } from 'vitest';
import type { Choice } from '../src/core/commitments/actions.ts';
import type { Post } from '../src/core/commitments/asked.ts';
import type { Commitment } from '../src/core/commitments/build.ts';
import {
  HAPPENED,
  type HappenedType,
} from '../src/core/commitments/happened.ts';
import type { Evidence } from '../src/core/commitments/types.ts';
import type { Payment } from '../src/core/store.ts';
import { boardOf } from '../src/core/view.ts';
import { topOf } from '../src/present/facts.ts';
import { dueRows, historyOf, newlyPaid } from '../src/present/rows.ts';
import {
  asideOf,
  firstToOpen,
  isNew,
  look,
  looksRight,
  needsYou,
  settled,
} from '../src/present/state.ts';
import { noteOf, quiet, sideOf, toneOf } from '../src/present/status.ts';
import { build } from './commitments/grouping.ts';
import { at, fact, item, pay } from './commitments/kit.ts';
import { boardOn, find } from './commitments/world.ts';

const FROM = 'Alder Street Owners <a@alderowners.example>';
const bill = (id: string, when: string, due: string, amount = '$640.00') =>
  item(id, when, FROM, 'bill', [
    fact('amount_due', amount),
    fact('due_date', due),
    fact('paid_by', 'by_hand'),
    fact('company', 'Alder Street Owners'),
    fact('reference', id, { label: 'invoice' }),
  ]);
const paid = (when: string, aud = '640.00') =>
  pay('Alder Street Owners', when, aud, { cardSuffix: null });

function board(
  when: string,
  evidence: Evidence[],
  payments: Payment[],
  choices: Choice[] = [],
) {
  const now = at(when);
  return boardOf(
    build({
      evidence,
      payments,
      choices,
      same: () => true,
      now,
      bankSeenTo: now,
    }),
    now,
    (id) => ({ title: id, from: FROM, at: now }),
    payments,
    {},
  );
}

test('a bill that is paid is said to be, and waits for nobody', () => {
  const evidence = [bill('levy', '2026-02-18', '2026-03-20')];
  expect(look(board('2026-03-26', evidence, []).commitments[0]!)).toBe('late');
  const after = board('2026-03-26 10:00', evidence, [paid('2026-03-26')]);
  const c = after.commitments[0]!;
  expect([settled(c), needsYou(c), topOf(c, after).big]).toEqual([
    true,
    false,
    'Paid on Thu 26 Mar',
  ]);
});

test('once it is paid, nothing said before about waiting for it is shown', () => {
  const evidence = [bill('levy', '2026-02-18', '2026-03-20')];
  const b = board(
    '2026-03-26',
    evidence,
    [paid('2026-03-26')],
    [
      {
        anchors: ['levy'],
        at: at('2026-03-01'),
        kind: 'paid',
        date: '2026-03-20',
        items: ['levy'],
      },
    ],
  );
  const c = b.commitments[0]!;
  expect(quiet(c, b.now)).toBe(null);
});

test('one that is paid is in history while the next is on the timeline', () => {
  const evidence = [
    bill('levy', '2026-02-18', '2026-03-20'),
    bill('next', '2026-03-25', '2026-04-10', '$50.00'),
  ];
  const b = board('2026-03-26', evidence, [paid('2026-03-26')]);
  expect(dueRows(b).map((r) => [r.day, look(r.c)])).toEqual([
    ['2026-04-10', 'needs'],
  ]);
  expect(historyOf(b).map((r) => r.day)).toEqual(['2026-03-26']);
  const choice: Choice = {
    anchors: ['next'],
    at: at('2026-03-25'),
    kind: 'paid',
    date: '2026-04-10',
    items: ['next'],
  };
  expect(
    dueRows(board('2026-03-26', evidence, [paid('2026-03-26')], [choice])).map(
      (r) => look(r.c),
    ),
  ).toEqual(['quiet']);
});

test('a bill paid by hand is in history, and the next one that is only expected is on the timeline', () => {
  const past = ['2025-12-20', '2026-01-20', '2026-02-20'].map((d) => paid(d));
  const b = board(
    '2026-03-21',
    [bill('levy', '2026-03-05', '2026-03-20')],
    [...past, paid('2026-03-20')],
  );
  expect(dueRows(b).map((r) => r.day)).toEqual(['2026-04-20']);
  expect(historyOf(b).at(-1)!.day).toBe('2026-03-20');
  expect(newlyPaid(b.commitments[0]!)).toBe(historyOf(b).at(-1)!.key);
});

const DAY = '2026-03-05';
const choose = (company: string, c: object, when = DAY): Choice => {
  const { items, payments } = find(boardOn(when), company);
  return { anchors: [...items, ...payments], at: at(when), ...c } as Choice;
};
const snoozeOf = (
  company: string,
  until: string | null,
  when = DAY,
): Choice => {
  const a = find(boardOn(when), company).actions.find(
    (x) => x.kind === 'snooze',
  )!;
  return choose(
    company,
    {
      kind: 'snooze',
      until,
      seen: a.kind === 'snooze' ? a.seen : [],
      deal: a.kind === 'snooze' ? a.deal : null,
    },
    when,
  );
};
const on = (company: string, choices: Choice[] = [], when = DAY) =>
  find(boardOn(when, choices), company);
const note = (c: Commitment, when = DAY) => noteOf(c, at(when));

test('nothing new and never answered is new, and does not need the person; snoozed is fine', () => {
  expect([
    look(on('Waveform Music')),
    isNew(on('Waveform Music')),
    needsYou(on('Waveform Music')),
    note(on('Waveform Music')),
  ]).toEqual(['review', true, false, 'new']);
  const snoozed = on('Waveform Music', [
    snoozeOf('Waveform Music', '2026-04-05'),
  ]);
  expect([look(snoozed), needsYou(snoozed), note(snoozed)]).toEqual([
    'fine',
    false,
    'snoozed to Sun 5 Apr',
  ]);
  expect(note(on('Waveform Music', [snoozeOf('Waveform Music', null)]))).toBe(
    'snoozed',
  );
});

test('a snooze that ended while the window was shut is new again', () => {
  const s = snoozeOf('Waveform Music', '2026-03-10');
  expect(look(on('Waveform Music', [s], '2026-04-05'))).toBe('review');
});

test.each(
  HAPPENED.map((type): [HappenedType, string] => [
    type,
    ['charged_anyway', 'failed', 'late', 'overdue'].includes(type)
      ? 'late'
      : 'needs',
  ]),
)('%s looks %s', (type, want) => {
  const c = {
    ...on('Waveform Music'),
    review: false,
    happened: [{ type, key: type, at: null, finding: null, jump: null }],
  };
  expect(look(c)).toBe(want);
});

test('what is cancelled, marked paid or sent is quiet, and a mark they dispute is late', () => {
  const council = 'Northbank City Council';
  const mark = choose(council, {
    kind: 'paid',
    date: '2026-02-28',
    items: on(council).record.owed[0]!.items,
  });
  expect(look(on('Brightgrid Energy'))).toBe('quiet');
  expect([look(on(council, [mark])), note(on(council, [mark]))]).toEqual([
    'quiet',
    'you marked this paid',
  ]);
  const asked = on('Fernlink', [
    choose('Fernlink', {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: null,
      seen: on('Fernlink').happened.map((h) => h.key),
    }),
  ]);
  expect([look(asked), note(asked), asideOf(asked)]).toEqual([
    'quiet',
    'waiting for a reply',
    null,
  ]);
  const disputed = on(council, [mark], '2026-03-12');
  expect([look(disputed), note(disputed, '2026-03-12')]).toEqual([
    'late',
    'they say not paid',
  ]);
});

test('a letter that waits, a lower price and a reply are said in the headline', () => {
  const tallowwood = 'Tallowwood Insurance';
  const { happened } = on(tallowwood, [], '2026-03-06');
  const asked = choose(
    tallowwood,
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: { cents: 49510, currency: 'AUD' },
      seen: happened.map((h) => h.key),
    },
    '2026-03-06',
  );
  const top = (posts: Post[], choices = [asked]) => {
    const b = boardOn('2026-03-10', choices, posts);
    const { big, line } = topOf(find(b, tallowwood), b);
    return [big, line, note(find(b, tallowwood), '2026-03-10')];
  };
  const sent = {
    itemId: 'mail:sent',
    at: at('2026-03-06'),
    from: 'robin.ellery@mailbox.example',
  };
  const reply = {
    itemId: 'mail:reply',
    at: at('2026-03-09'),
    from: 'service@tallowwood.example',
  };
  expect(top([sent])).toEqual([
    'Asked for a better price',
    "Sent Fri 6 Mar. I'll bring this back when they answer, or on Fri 13 Mar if they haven't.",
    'waiting for a reply',
  ]);
  expect(top([sent, { ...reply, read: false }])).toEqual([
    'They replied',
    'Not read yet.',
    'they replied',
  ]);
  expect(top([sent, reply])).toEqual(['They replied', null, 'they replied']);
  expect(top([sent], [{ ...asked, price: null } as Choice])[0]).toBe(
    'You wrote to them',
  );
  expect(
    top(
      [sent, reply],
      [{ ...asked, price: { cents: 60000, currency: 'AUD' } } as Choice],
    ),
  ).toEqual(['$104.90 less', 'Down to $495.10 from $600.00', '$104.90 less']);
});

test('a letter with no reply comes back 7 days on, or 3 days before the last safe day when that is sooner, but never the day it was sent', () => {
  const tallowwood = 'Tallowwood Insurance';
  const sentOn = (day: string) => {
    const asked = choose(
      tallowwood,
      {
        kind: 'asked',
        message: `mail:${day}`,
        conversation: 't',
        price: { cents: 49510, currency: 'AUD' },
        seen: on(tallowwood, [], day).happened.map((h) => h.key),
      },
      day,
    );
    const sent = {
      itemId: `mail:${day}`,
      at: at(day),
      from: 'robin.ellery@mailbox.example',
    };
    return (when: string, posts: Post[] = []) => {
      const b = boardOn(when, [asked], [sent, ...posts]);
      const c = find(b, tallowwood);
      const { big, line } = topOf(c, b);
      return [look(c), note(c, when), big, line];
    };
  };
  const sixth = sentOn('2026-03-06');
  expect(sixth('2026-03-07')).toEqual([
    'quiet',
    'waiting for a reply',
    'Asked for a better price',
    "Sent Fri 6 Mar. I'll bring this back when they answer, or on Fri 13 Mar if they haven't.",
  ]);
  expect(sixth('2026-03-12 23:00')[0]).toBe('quiet');
  expect(sixth('2026-03-13')).toEqual([
    'needs',
    'no reply',
    'No reply yet',
    'Sent Fri 6 Mar, 7 days ago.',
  ]);
  const reply = {
    itemId: 'mail:reply',
    at: at('2026-03-09'),
    from: 'service@tallowwood.example',
  };
  expect(sixth('2026-03-13', [reply]).slice(0, 2)).toEqual([
    'needs',
    'they replied',
  ]);
  const twentieth = sentOn('2026-03-20');
  expect(twentieth('2026-03-22 23:00')[0]).toBe('quiet');
  expect(twentieth('2026-03-23')).toEqual([
    'needs',
    'no reply',
    'No reply yet',
    'Sent Fri 20 Mar, 3 days ago. 3 days left to act.',
  ]);
  const late = sentOn('2026-03-24');
  expect(late('2026-03-24 23:00')[0]).toBe('quiet');
  expect(late('2026-03-25')).toEqual([
    'needs',
    'no reply',
    'No reply yet',
    'Sent Tue 24 Mar, 1 day ago. 1 day left to act.',
  ]);
});

test('a letter with no reply offers a reply to the same conversation first, and a second letter waits again', () => {
  const tallowwood = 'Tallowwood Insurance';
  const seen = on(tallowwood, [], '2026-03-06').happened.map((h) => h.key);
  const first = choose(
    tallowwood,
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: { cents: 49510, currency: 'AUD' },
      seen,
    },
    '2026-03-06',
  );
  const sent = {
    itemId: 'mail:sent',
    at: at('2026-03-06'),
    from: 'robin.ellery@mailbox.example',
    title: 'Re: Your Tallowwood contents insurance renewal offer',
  };
  const woke = find(boardOn('2026-03-13', [first], [sent]), tallowwood);
  expect(woke.actions.map((a) => a.kind)).toEqual([
    'reply',
    'snooze',
    'cancel',
  ]);
  expect(woke.actions[0]).toMatchObject({
    kind: 'reply',
    subject: 'Re: Your Tallowwood contents insurance renewal offer',
  });
  const again = choose(
    tallowwood,
    {
      kind: 'asked',
      message: 'mail:again',
      conversation: 't',
      price: { cents: 49510, currency: 'AUD' },
      seen: woke.happened.map((h) => h.key),
    },
    '2026-03-13',
  );
  const posts = [
    sent,
    {
      itemId: 'mail:again',
      at: at('2026-03-13'),
      from: 'robin.ellery@mailbox.example',
    },
  ];
  expect(
    look(find(boardOn('2026-03-14', [first, again], posts), tallowwood)),
  ).toBe('quiet');
  expect(
    look(find(boardOn('2026-03-20', [first, again], posts), tallowwood)),
  ).toBe('needs');
});

test('a bill kept quiet until it changes says what was agreed and what brings it back', () => {
  const loan = 'Northbank Home Loan';
  expect(quiet(on(loan, [snoozeOf(loan, null)]), at(DAY))).toBe(
    'Quiet until it changes. Agreed: $2,140.00 monthly, taken automatically. A different amount, a missed payment or a new notice brings it back',
  );
  expect(on(loan, [snoozeOf(loan, null)]).snoozed).toEqual({
    until: null,
    deal: {
      amount: { cents: 214000, currency: 'AUD' },
      every: { n: 1, unit: 'month' },
      paidBy: 'automatic',
    },
  });
});

test('the line that says it was put aside says until when', () => {
  const b = boardOn(DAY, [
    snoozeOf('Waveform Music', null),
    snoozeOf('Framewell', '2027-03-05'),
  ]);
  expect([
    quiet(find(b, 'Waveform Music'), b.now),
    quiet(find(b, 'Framewell'), b.now),
  ]).toEqual([
    'Quiet until it changes. Agreed: $13.99 monthly, taken automatically. A different amount, a missed payment or a new notice brings it back',
    'Snoozed to 5 Mar 2027',
  ]);
});

test('the window opens on the first thing that happened, and on nothing when all that is left is new', () => {
  const rows = dueRows(boardOn(DAY));
  const name = (key: string | null) =>
    rows.find((r) => r.key === key)?.c.company ?? null;
  expect(name(firstToOpen(rows))).toBe('Northbank City Council');
  expect(firstToOpen(rows.filter((r) => r.c.happened.length === 0))).toBe(null);
  expect(firstToOpen([])).toBe(null);
});

test('on day one only what happened needs the person, and the rest never answered is new', () => {
  const rows = dueRows(boardOn(DAY));
  const names = (keep: (c: Commitment) => boolean) =>
    rows
      .filter((r) => keep(r.c))
      .map((r) => r.c.company)
      .sort();
  expect(names(needsYou)).toEqual([
    'Alder Street Owners',
    'Fernlink',
    'Marlo Office',
    'Northbank City Council',
  ]);
  expect(names(isNew)).toEqual([
    'Framewell',
    'Ironbark Climbing',
    'Kelpie Energy',
    'Northbank Home Loan',
    'Pebble Mobile',
    'Tallowwood Insurance',
    'TrailPing',
    'Waveform Music',
  ]);
});

test('a new bill that looks right is snoozed until it changes, with its own snooze, and comes back when the price rises', () => {
  const tallowwood = 'Tallowwood Insurance';
  const snooze = on(tallowwood, [], '2026-03-04').actions.find(
    (a) => a.kind === 'snooze',
  )!;
  const choice = looksRight(on(tallowwood, [], '2026-03-04'))!;
  expect(choice).toEqual({
    kind: 'snooze',
    until: null,
    seen: snooze.kind === 'snooze' && snooze.seen,
    deal: snooze.kind === 'snooze' && snooze.deal,
  });
  const kept = choose(tallowwood, choice, '2026-03-04');
  expect([
    look(on(tallowwood, [kept], '2026-03-04')),
    isNew(on(tallowwood, [kept], '2026-03-04')),
  ]).toEqual(['fine', false]);
  expect(look(on(tallowwood, [kept], '2026-03-06'))).toBe('needs');
  expect(looksRight(on('Northbank City Council'))).toBe(null);
});

test('what was done last is what is said and put back: cancelled or paid comes before snoozed', () => {
  const snooze = snoozeOf('Waveform Music', null);
  const cancelled = on('Waveform Music', [
    snooze,
    choose('Waveform Music', { kind: 'stopped' }),
  ]);
  expect([asideOf(cancelled), quiet(cancelled, at(DAY))]).toEqual([
    'stopped',
    'Cancelled, not confirmed',
  ]);
  const council = 'Northbank City Council';
  const both = on(council, [
    snoozeOf(council, '2026-03-12'),
    choose(council, {
      kind: 'paid',
      date: '2026-02-28',
      items: on(council).record.owed[0]!.items,
    }),
  ]);
  expect([asideOf(both), quiet(both, at(DAY))]).toEqual([
    'paid',
    'You marked this paid',
  ]);
  expect(
    asideOf(
      on('Brightgrid Energy', [
        choose('Brightgrid Energy', {
          kind: 'snooze',
          until: null,
          seen: [],
          deal: null,
        }),
      ]),
    ),
  ).toBe(null);
});

test('the right of a row says by when to act or pay, or how late it is, and rises and failures have their colour', () => {
  const b = boardOn('2026-03-19');
  const row = (company: string) => {
    const r = dueRows(b).find((x) => x.c.company === company)!;
    return [sideOf(r.c, r.day, b.now), toneOf(r.c)];
  };
  expect(row('Marlo Office')).toEqual([
    { text: 'act by Fri 20', tone: 'act' },
    null,
  ]);
  expect(row('Northbank City Council')).toEqual([
    { text: '19 days overdue', tone: 'late' },
    'late',
  ]);
  expect(row('Alder Street Owners')).toEqual([
    { text: 'pay by Fri 20', tone: 'act' },
    null,
  ]);
  expect(row('Fernlink')).toEqual([
    { text: 'act by Fri 27', tone: 'act' },
    'rise',
  ]);
});
