import { expect, test } from 'vitest';
import type {
  Choice,
  ChoiceInput,
} from '../../src/core/commitments/actions.ts';
import type { Post } from '../../src/core/commitments/asked.ts';
import type { Group } from '../../src/core/commitments/group.ts';
import type { Kind } from '../../src/core/commitments/kinds.ts';
import { build } from './grouping.ts';
import { at, fact, item, monthly, pay } from './kit.ts';
import { groupOf, marlo, tallowwood } from './stories.ts';

const ME = 'robin.ellery@mailbox.example';
const THEM = 'Tallowwood Insurance <service@tallowwood.example>';
const post = (
  itemId: string,
  when: string,
  from = THEM,
  title = 'Re: Your renewal offer',
  read = true,
): Post => ({ itemId, at: at(when), from, title, read });
const OFFER = post('offer', '2026-03-05 10:15');
const SENT = post('mail:sent', '2026-03-06', ME);
const REPLY = post('reply', '2026-03-11 10:00');
const aud = (cents: number) => ({ cents, currency: 'AUD' });

const choice = (c: ChoiceInput, when: string, anchor = 'offer'): Choice => ({
  anchors: [anchor],
  at: at(when),
  ...c,
});
const ASKED = choice(
  {
    kind: 'asked',
    message: 'mail:sent',
    conversation: 't',
    price: aud(49510),
    seen: ['rise 412.60 495.10 AUD'],
  },
  '2026-03-06',
);
const built = (
  g: Group,
  when: string,
  choices: Choice[],
  posts: Post[],
  kind: Kind = 'free_to_change',
) => {
  const now = at(when);
  return build({
    evidence: g.items.filter((i) => i.at <= now),
    payments: g.payments.filter((p) => p.createdAt <= now),
    choices: choices.filter((c) => c.at <= now),
    same: () => true,
    kind: () => kind,
    conversation: (id) => (id === 't' ? posts.filter((p) => p.at <= now) : []),
    now,
    bankSeenTo: now,
  }).commitments[0]!;
};
const kinds = (c: ReturnType<typeof built>) => c.actions.map((a) => a.kind);
const types = (c: ReturnType<typeof built>) => c.happened.map((h) => h.type);

test('asked and not answered: the bill counts as answered and waits', () => {
  const c = built(tallowwood.group(), '2026-03-07', [ASKED], [OFFER, SENT]);
  expect(c.asked).toMatchObject({
    outcome: 'waiting',
    at: at('2026-03-06'),
    reply: null,
  });
  expect([c.waiting, c.review, types(c), kinds(c)]).toEqual([
    true,
    false,
    ['rise'],
    ['snooze', 'cancel'],
  ]);
  expect(c.letters).toEqual([
    {
      itemId: 'mail:sent',
      at: SENT.at,
      mine: true,
      title: 'Re: Your renewal offer',
      read: true,
    },
  ]);
});

test('it waits before its own letter has been seen in the mailbox', () => {
  const c = built(tallowwood.group(), '2026-03-06', [ASKED], [OFFER]);
  expect([c.waiting, c.letters]).toEqual([
    true,
    [
      {
        itemId: 'mail:sent',
        at: at('2026-03-06'),
        mine: true,
        title: '',
        read: true,
      },
    ],
  ]);
});

test('with nothing else to say, a bill that was asked about is not to review', () => {
  const g = groupOf(
    'Waveform',
    [],
    monthly('Waveform', ['2025-12', '2026-01', '2026-02'], '04', '13.99'),
  );
  const anchor = g.payments[0]!.id;
  const asked = choice(
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: null,
      seen: [],
    },
    '2026-02-20',
    anchor,
  );
  expect([
    built(g, '2026-02-21', [], []).review,
    built(g, '2026-02-21', [asked], []).review,
  ]).toEqual([true, false]);
});

test('what goes wrong while it waits is not hidden, and comes before a letter with no reply', () => {
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.problem),
    '2026-03-30',
    [ASKED],
    [OFFER, SENT],
  );
  expect([c.waiting, types(c).slice(0, 2), kinds(c)]).toEqual([
    false,
    ['failed', 'no_reply'],
    ['fix', 'reply', 'snooze', 'cancel'],
  ]);
});

test('a refusal: they replied and the price is not lower', () => {
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused),
    '2026-03-12',
    [ASKED],
    [OFFER, SENT, REPLY],
  );
  expect(c.asked).toMatchObject({
    outcome: 'replied',
    reply: { itemId: 'reply', mine: false },
  });
  expect([c.waiting, types(c), kinds(c)]).toEqual([
    false,
    ['replied', 'rise'],
    ['reply', 'snooze', 'cancel'],
  ]);
  expect(c.actions.find((a) => a.kind === 'reply')).toEqual({
    kind: 'reply',
    to: 'service@tallowwood.example',
    subject: 'Re: Your renewal offer',
  });
  const unread = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused),
    '2026-03-12',
    [ASKED],
    [
      OFFER,
      SENT,
      post('reply', '2026-03-11 10:00', THEM, 'Your renewal', false),
    ],
  );
  expect([
    unread.asked!.reply!.read,
    unread.actions.find((a) => a.kind === 'reply'),
  ]).toEqual([
    false,
    {
      kind: 'reply',
      to: 'service@tallowwood.example',
      subject: 'Re: Your renewal',
    },
  ]);
});

test('a reply is noticed by its conversation, whatever the reader makes of it', () => {
  const c = built(
    tallowwood.group(),
    '2026-03-12',
    [ASKED],
    [OFFER, SENT, REPLY],
  );
  expect([c.asked!.outcome, types(c)]).toEqual([
    'replied',
    ['replied', 'rise'],
  ]);
});

test('an offer: the next amount is below the price that was challenged', () => {
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.lower),
    '2026-03-12',
    [ASKED],
    [OFFER, SENT, REPLY],
  );
  expect(c.asked).toMatchObject({
    outcome: 'lower',
    price: aud(49510),
    to: aud(45100),
  });
  expect([c.waiting, types(c), kinds(c)]).toEqual([
    false,
    ['lower', 'rise'],
    ['snooze', 'reply', 'cancel'],
  ]);
  expect(c.record.next!.from).toEqual([
    { itemId: 'reply', quote: 'reduced your renewal to $451.00' },
  ]);
});

test('a lower price that comes in a mail of its own is an outcome too', () => {
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.lower),
    '2026-03-12',
    [ASKED],
    [OFFER, SENT],
  );
  expect([c.asked!.outcome, types(c)]).toEqual(['lower', ['lower', 'rise']]);
});

test('a reply wakes a bill that was snoozed, and answering it lets it sleep', () => {
  const g = tallowwood.group(tallowwood.offer, tallowwood.refused);
  const posts = [OFFER, SENT, REPLY];
  const snooze = (when: string) => {
    const a = built(g, when, [ASKED], posts).actions.find(
      (x) => x.kind === 'snooze',
    )!;
    return choice(
      {
        kind: 'snooze',
        until: null,
        seen: a.kind === 'snooze' ? a.seen : [],
        deal: a.kind === 'snooze' ? a.deal : null!,
      },
      when,
    );
  };
  const early = snooze('2026-03-07');
  const deal = (s: Choice) => (s.kind === 'snooze' ? s.deal : undefined);
  expect(built(g, '2026-03-08', [ASKED, early], posts).snoozed).toEqual({
    until: null,
    deal: deal(early),
  });
  expect(built(g, '2026-03-12', [ASKED, early], posts).snoozed).toBe(null);
  expect(
    built(g, '2026-03-13', [ASKED, early, snooze('2026-03-12')], posts).snoozed,
  ).toEqual({ until: null, deal: deal(snooze('2026-03-12')) });
  expect(
    built(
      g,
      '2026-03-13',
      [ASKED, snooze('2026-03-12')],
      [...posts, post('more', '2026-03-12 15:00')],
    ).snoozed,
  ).toBe(null);
});

test('only later mail from somebody else, in that conversation, is a reply', () => {
  const g = tallowwood.group();
  const outcome = (...posts: Post[]) =>
    built(g, '2026-03-12', [ASKED], [OFFER, SENT, ...posts]).asked!.outcome;
  expect(
    outcome(post('mine', '2026-03-08', `Robin Ellery <${ME.toUpperCase()}>`)),
  ).toBe('waiting');
  expect(outcome(post('offer', '2026-03-06'))).toBe('waiting');
  expect(
    outcome(
      post(
        'bounce',
        '2026-03-06',
        'Mail Delivery <postmaster@mailbox.example>',
      ),
    ),
  ).toBe('replied');
  expect(outcome(post('before', '2026-03-05 23:00'))).toBe('waiting');
  expect(outcome(REPLY)).toBe('replied');
  const elsewhere = { ...ASKED, conversation: 'other' } as Choice;
  expect(
    built(g, '2026-03-12', [elsewhere], [OFFER, SENT, REPLY]).asked!.outcome,
  ).toBe('waiting');
});

test('a second letter waits again, also when it is sent the moment the reply came', () => {
  const again = choice(
    {
      kind: 'asked',
      message: 'mail:again',
      conversation: 't',
      price: aud(49510),
      seen: ['replied reply', 'rise 412.60 495.10 AUD'],
    },
    '2026-03-11 10:00',
  );
  const posts = [
    OFFER,
    SENT,
    REPLY,
    post('mail:again', '2026-03-11 10:00', ME),
  ];
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused),
    '2026-03-12',
    [ASKED, again],
    posts,
  );
  expect([c.waiting, c.letters.map((l) => [l.itemId, l.mine])]).toEqual([
    true,
    [
      ['mail:sent', true],
      ['reply', false],
      ['mail:again', true],
    ],
  ]);
  const answered = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused),
    '2026-03-20',
    [ASKED, again],
    [...posts, post('second', '2026-03-16')],
  );
  expect([answered.asked!.outcome, answered.asked!.reply!.itemId]).toEqual([
    'replied',
    'second',
  ]);
});

test('what was asked about comes after the reply, and what went wrong since comes before it', () => {
  const g = marlo.group([marlo.welcome, marlo.cancelled], [marlo.charge]);
  const anchor = marlo.welcome.itemId;
  const key = built(g, '2026-03-24', [], [], 'optional').happened[0]!.key;
  const asked = choice(
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: null,
      seen: [key],
    },
    '2026-03-24',
    anchor,
  );
  const posts = [
    post('mail:sent', '2026-03-24', ME),
    post('refund', '2026-03-26'),
  ];
  expect([
    built(g, '2026-03-25', [asked], posts, 'optional').waiting,
    kinds(built(g, '2026-03-25', [asked], posts, 'optional')),
  ]).toEqual([true, ['open']]);
  const replied = built(g, '2026-03-26 10:00', [asked], posts, 'optional');
  expect([types(replied), kinds(replied)]).toEqual([
    ['replied', 'charged_anyway'],
    ['reply', 'open'],
  ]);
  const failed = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused, tallowwood.problem),
    '2026-03-30',
    [ASKED],
    [OFFER, SENT, REPLY],
  );
  expect(types(failed)).toEqual(['failed', 'replied', 'rise']);
});

test('it is over once the person has answered it', () => {
  const g = () => tallowwood.group(tallowwood.offer, tallowwood.refused);
  const posts = [OFFER, SENT, REPLY];
  const stopped = built(
    g(),
    '2026-03-13',
    [ASKED, choice({ kind: 'stopped' }, '2026-03-12')],
    posts,
  );
  expect([stopped.asked, types(stopped)]).toEqual([null, []]);
  const whileWaiting = built(
    tallowwood.group(),
    '2026-03-08',
    [ASKED, choice({ kind: 'stopped' }, '2026-03-07')],
    [OFFER, SENT],
  );
  expect([whileWaiting.asked, whileWaiting.waiting]).toEqual([null, false]);
});

test('a reply is not hidden by a payment or by the bill closing, and is let go a month later', () => {
  const g = groupOf(
    'Tallowwood Insurance',
    [tallowwood.offer, tallowwood.refused],
    [tallowwood.lastYear, pay('Tallowwood Insurance', '2026-03-27', '495.10')],
    tallowwood.group().reference,
  );
  const posts = [OFFER, SENT, REPLY];
  const c = built(g, '2026-03-28', [ASKED], posts);
  expect([c.asked!.outcome, types(c), kinds(c)]).toEqual([
    'replied',
    ['replied'],
    ['reply', 'snooze', 'cancel'],
  ]);
  const over = built(g, '2026-04-20', [ASKED], posts);
  expect([over.asked, types(over), over.letters.length]).toEqual([null, [], 2]);

  const invoice = groupOf(
    'Ridge',
    [
      item('offer', '2026-03-01', THEM, 'bill', [
        fact('amount_due', '$200.00'),
        fact('due_date', '2026-03-08'),
        fact('paid_by', 'by_hand'),
      ]),
    ],
    [pay('Ridge', '2026-03-09', '200.00', { cardSuffix: null })],
  );
  const asked = choice(
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: null,
      seen: [],
    },
    '2026-03-06',
  );
  const closed = built(invoice, '2026-03-12', [asked], posts, 'one_off');
  expect([closed.record.state, closed.asked!.outcome, kinds(closed)]).toEqual([
    'closed',
    'replied',
    ['reply', 'snooze'],
  ]);
  const snooze = closed.actions.find((a) => a.kind === 'snooze')!;
  const answered = choice(
    {
      kind: 'snooze',
      until: null,
      seen: snooze.kind === 'snooze' ? snooze.seen : [],
      deal: snooze.kind === 'snooze' ? snooze.deal : null!,
    },
    '2026-03-12',
  );
  expect(
    built(invoice, '2026-03-13', [asked, answered], posts, 'one_off').snoozed,
  ).toEqual({
    until: null,
    deal: answered.kind === 'snooze' ? answered.deal : undefined,
  });
});

test('a reply after it was cancelled can be answered or put aside', () => {
  const stopped = choice({ kind: 'stopped' }, '2026-03-08');
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.refused),
    '2026-03-12',
    [ASKED, stopped],
    [OFFER, SENT, REPLY],
  );
  expect([types(c), kinds(c)]).toEqual([['replied'], ['reply', 'snooze']]);
  const snooze = c.actions.find((a) => a.kind === 'snooze')!;
  const answered = choice(
    {
      kind: 'snooze',
      until: null,
      seen: snooze.kind === 'snooze' ? snooze.seen : [],
      deal: snooze.kind === 'snooze' ? snooze.deal : null!,
    },
    '2026-03-12',
  );
  expect(
    built(
      tallowwood.group(tallowwood.offer, tallowwood.refused),
      '2026-03-13',
      [ASKED, stopped, answered],
      [OFFER, SENT, REPLY],
    ).snoozed,
  ).toEqual({
    until: null,
    deal: answered.kind === 'snooze' ? answered.deal : undefined,
  });
});

test('marking another bill paid does not end it, and marking all of them does', () => {
  const owed = (id: string, when: string, due: string) =>
    item(id, when, THEM, 'bill', [
      fact('amount_due', '$200.00'),
      fact('due_date', due),
      fact('paid_by', 'by_hand'),
      fact('reference', id, { label: 'invoice' }),
    ]);
  const g = groupOf(
    'Ridge',
    [
      owed('offer', '2026-03-01', '2026-03-20'),
      owed('other', '2026-03-02', '2026-03-28'),
    ],
    [],
  );
  const asked = choice(
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: null,
      seen: [],
    },
    '2026-03-06',
  );
  const mark = (id: string, date: string, when = '2026-03-07') =>
    choice({ kind: 'paid', date, items: [id] }, when);
  const on = (...choices: Choice[]) =>
    built(g, '2026-03-08', choices, [OFFER, SENT], 'one_off').asked?.outcome ??
    null;
  expect(on(asked, mark('other', '2026-03-28'))).toBe('waiting');
  expect(
    on(asked, mark('other', '2026-03-28'), mark('offer', '2026-03-20')),
  ).toBe(null);
  expect(
    on(
      mark('other', '2026-03-28', '2026-03-06'),
      mark('offer', '2026-03-20', '2026-03-06'),
      asked,
    ),
  ).toBe('waiting');
});

test('a price in another currency is not a lower price', () => {
  const usd = item(
    'reply',
    '2026-03-11 10:00',
    THEM,
    'renewal',
    [
      fact('amount_due', 'US$300.00', {
        money: { cents: 30000, currency: 'USD' },
      }),
    ],
    { title: 'Re: renewal' },
  );
  expect(
    built(
      tallowwood.group(tallowwood.offer, usd),
      '2026-03-12',
      [ASKED],
      [OFFER, SENT, REPLY],
    ).asked!.outcome,
  ).toBe('replied');
});

test('what they first asked is the price of the first letter in the conversation', () => {
  const again = choice(
    {
      kind: 'asked',
      message: 'mail:again',
      conversation: 't',
      price: aud(45100),
      seen: [],
    },
    '2026-03-12',
  );
  const posts = [OFFER, SENT, REPLY, post('mail:again', '2026-03-12', ME)];
  const c = built(
    tallowwood.group(tallowwood.offer, tallowwood.lower),
    '2026-03-13',
    [ASKED, again],
    posts,
  );
  expect(c.asked!.first).toEqual({ price: aud(49510), at: SENT.at });
  const other = choice(
    {
      kind: 'asked',
      message: 'mail:old',
      conversation: 'last year',
      price: aud(40000),
      seen: [],
    },
    '2026-03-05 23:00',
  );
  expect(
    built(tallowwood.group(), '2026-03-07', [other, ASKED], [OFFER, SENT])
      .asked!.first,
  ).toEqual({ price: aud(49510), at: SENT.at });
});

test('a payment while it waits does not end it until a month has gone by', () => {
  const g = groupOf(
    'Waveform',
    [],
    monthly(
      'Waveform',
      ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04'],
      '12',
      '13.99',
    ),
  );
  const asked = choice(
    {
      kind: 'asked',
      message: 'mail:sent',
      conversation: 't',
      price: aud(1399),
      seen: [],
    },
    '2026-02-10',
    g.payments[0]!.id,
  );
  const posts = [post('mail:sent', '2026-02-10', ME)];
  expect(built(g, '2026-02-14', [asked], posts).asked!.outcome).toBe('waiting');
  expect(
    built(g, '2026-02-14', [asked], [...posts, post('r', '2026-02-13')]).asked!
      .outcome,
  ).toBe('replied');
  expect(built(g, '2026-03-20', [asked], posts).asked).toBe(null);
});

test('a new rise can be challenged while an old letter waits', () => {
  const dearer = item('dearer', '2026-03-10', THEM, 'renewal', [
    fact('reference', 'TW-4471902', { label: 'policy' }),
    fact('amount_due', '$520.00'),
    fact('due_date', '2026-03-27'),
    fact('every', '1 year'),
    fact('paid_by', 'automatic'),
  ]);
  const c = built(
    tallowwood.group(tallowwood.offer, dearer),
    '2026-03-12',
    [ASKED],
    [OFFER, SENT],
  );
  expect([c.waiting, kinds(c)]).toEqual([
    false,
    ['challenge', 'snooze', 'cancel'],
  ]);
});
