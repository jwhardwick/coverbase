import { expect, test } from 'vitest';
import { assemble } from '../../src/core/commitments/build.ts';
import {
  type Chat,
  investigate,
  type Turn,
  type Verdict,
} from '../../src/core/loop/agent.ts';
import {
  type Candidate,
  candidatesFrom,
} from '../../src/core/loop/candidates.ts';
import { groupsFrom } from '../../src/core/loop/groups.ts';
import type { Lookup } from '../../src/core/loop/lookup.ts';
import type { Payment } from '../../src/core/store.ts';
import { fact, item } from '../commitments/kit.ts';

const at = (day: string) => Date.parse(`${day}T01:00:00Z`);
let n = 0;
const pay = (
  payee: string,
  day: string,
  aud: number,
  over: Partial<Payment> = {},
): Payment => ({
  id: `p${n++}`,
  status: 'settled',
  cents: -Math.round(aud * 100),
  heldCents: null,
  description: payee,
  createdAt: at(day),
  settledAt: null,
  replacedBy: null,
  cardSuffix: null,
  foreign: null,
  ...over,
});
const monthly = (payee: string, aud: number, months: number, day = '04') =>
  Array.from({ length: months }, (_, i) =>
    pay(payee, `2026-${String(i + 1).padStart(2, '0')}-${day}`, aud),
  );

test('candidates are regular payees, repeating amounts in a busy payee, pairs a year apart, and one payment about a year ago', () => {
  const shop = ['01-09', '02-20', '03-02', '05-17', '07-30', '09-11'].map(
    (d, i) => pay('Orchard Store', `2026-${d}`, 12 + i * 31),
  );
  const found = candidatesFrom(
    [
      ...monthly('Fernlink', 79, 8),
      ...shop,
      ...monthly('Orchard Store', 14.99, 8, '13'),
      pay('Quillon Plus', '2025-06-02', 59),
      pay('Quillon Plus', '2026-06-02', 59),
      pay('Corner Grocer', '2026-02-11', 23.4),
      pay('Auto Transfer to Holiday', '2026-01-01', 100),
      pay('Auto Transfer to Holiday', '2026-02-01', 100),
      pay('Auto Transfer to Holiday', '2026-03-01', 100),
      pay('Harrow Cover', '2025-10-20', 480),
      pay('Corner Kiosk', '2025-10-21', 4.5),
      pay('Lantern Books', '2026-08-01', 40),
      pay('Lantern Books', '2026-08-03', -40),
      pay('Last', '2026-09-30', 1),
    ].sort((a, b) => a.createdAt - b.createdAt),
    at('2026-09-30'),
  );
  expect(found.map((c) => c.key)).toEqual([
    'amount:Orchard Store:1499',
    'once:Harrow Cover',
    'payee:Fernlink',
    'yearly:Quillon Plus',
  ]);
  expect(found[0]!.others).toBe(6);
});

const candidate: Candidate = {
  key: 'yearly:Quillon Plus',
  kind: 'yearly',
  payee: 'Quillon Plus',
  why: 'two payments a year apart',
  payments: [pay('Quillon Plus', '2025-06-02', 59)],
  others: 0,
  steady: false,
};
const mail: Lookup = {
  search: async (query) =>
    query.includes('"not renew"')
      ? { total: 0, mails: [] }
      : {
          total: 1,
          mails: [
            {
              id: '7',
              date: '2026-06-02',
              from: 'Quillon <billing@quillon.example>',
              subject: 'Your Quillon Plus membership has been renewed',
            },
          ],
        },
  read: async (id) =>
    id === '7'
      ? {
          id,
          date: '2026-06-02',
          from: 'Quillon <billing@quillon.example>',
          subject: 'Your Quillon Plus membership has been renewed',
          text: 'Thanks. We charged $59.00 for another year.',
          at: 0,
        }
      : null,
};
const call = (name: string, args: unknown): Turn => ({
  role: 'assistant',
  content: null,
  tool_calls: [
    { id: `c${n++}`, function: { name, arguments: JSON.stringify(args) } },
  ],
});
const scripted = (turns: Turn[]): Chat => {
  const left = [...turns];
  return async () => left.shift() ?? call('verdict', {});
};
const verdict = (over: object) =>
  call('verdict', {
    recurring: true,
    what: 'membership',
    every: 'year',
    amount: '$59.00',
    status: 'active',
    reason: 'renewed',
    evidence: [],
    company_mail: 'Quillon <billing@quillon.example>',
    ...over,
  });

test('a quote is kept only when it is in a mail the model was shown', async () => {
  const v = await investigate(
    candidate,
    '2026-12-04',
    scripted([
      call('search_mail', { query: 'Quillon' }),
      call('read_mail', { id: '7' }),
      verdict({
        evidence: [
          { mail_id: '7', quote: 'membership has been RENEWED' },
          { mail_id: '7', quote: 'charged $59.00 for  another year' },
          { mail_id: '7', quote: 'cancel any time' },
          { mail_id: '9', quote: 'Your Quillon Plus membership' },
        ],
      }),
    ]),
    mail,
  );
  expect(v.evidence.map((e) => e.found)).toEqual([true, true, false, false]);
  expect(v).toMatchObject({ recurring: true, grounded: true, turns: 3 });
  expect(v.trail).toEqual([
    'search "Quillon": 1 found',
    'read "Your Quillon Plus membership has been renewed"',
    'still going? search "from:quillon.example (cancel OR cancelled OR cancellation OR "not renew" OR "auto-renew" OR expired OR "has ended") after:2025/04/18": 0 found',
    'gather "from:quillon.example (invoice OR bill OR renewal OR renew OR receipt OR premium OR subscription OR membership OR payment) after:2025/11/04": 1',
  ]);
  expect(v.status).toBe('active');
  expect(v.mails).toEqual(['7']);
});

test('words that are there but prove nothing do not ground a claim, and cancelled needs words that say so', async () => {
  const run = (evidence: object[]) =>
    investigate(
      candidate,
      '2026-12-04',
      scripted([
        call('search_mail', { query: 'Quillon' }),
        call('read_mail', { id: '7' }),
        verdict({ status: 'cancelled', evidence }),
      ]),
      mail,
    );
  expect(await run([{ mail_id: '7', quote: 'Thanks.' }])).toMatchObject({
    grounded: false,
    status: 'unknown',
  });
  expect(
    await run([{ mail_id: '7', quote: 'membership has been renewed' }]),
  ).toMatchObject({ grounded: true, status: 'unknown' });
});

test('each lookup is told how many are left', async () => {
  const asked: string[] = [];
  await investigate(
    candidate,
    '2026-12-04',
    async (request) => {
      const last = request.messages.at(-1)!;
      if (last.role === 'tool') asked.push(last.content!.split('\n').at(-1)!);
      return asked.length < 7
        ? call('search_mail', { query: 'again' })
        : verdict({});
    },
    mail,
  );
  expect(asked[0]).toBe('Lookups left: 6.');
  expect(asked.at(-1)).toBe('No lookups left. Call verdict now.');
});

test('a claim with no quote that holds is not grounded, and cannot say cancelled', async () => {
  const v = await investigate(
    candidate,
    '2026-12-04',
    scripted([
      verdict({
        status: 'cancelled',
        evidence: [{ mail_id: '7', quote: 'will not renew' }],
      }),
    ]),
    mail,
  );
  expect(v).toMatchObject({
    recurring: true,
    grounded: false,
    status: 'unknown',
  });
  const regular = await investigate(
    { ...candidate, steady: true },
    '2026-12-04',
    scripted([verdict({})]),
    mail,
  );
  expect(regular.grounded).toBe(true);
});

test('the last turn must be the verdict, and a model that never answers is not believed', async () => {
  const choices: unknown[] = [];
  const v = await investigate(
    candidate,
    '2026-12-04',
    async (request) => {
      choices.push(request.tool_choice);
      return call('search_mail', { query: 'again' });
    },
    mail,
  );
  expect(choices.at(-1)).toEqual({
    type: 'function',
    function: { name: 'verdict' },
  });
  expect(choices).toHaveLength(8);
  expect(v).toMatchObject({ recurring: false, forced: true });
});

const change = {
  id: '8',
  date: '2026-08-26',
  from: 'Quillon <billing@quillon.example>',
  subject: 'Confirmation of membership change',
};
const ending: Lookup = {
  ...mail,
  search: async (query) =>
    query.includes('"not renew"')
      ? { total: 1, mails: [change] }
      : mail.search(query),
  read: async (id) =>
    id === '8'
      ? {
          ...change,
          text: 'Your Quillon Plus membership will not renew.',
          at: 0,
        }
      : mail.read(id),
};
const found = [
  call('search_mail', { query: 'Quillon' }),
  verdict({
    evidence: [{ mail_id: '7', quote: 'membership has been renewed' }],
  }),
];

test('a payment found to recur is then checked for an ending, and only words in a mail end it', async () => {
  const ended = await investigate(
    candidate,
    '2026-12-04',
    scripted([
      ...found,
      call('read_mail', { id: '8' }),
      call('status', {
        cancelled: true,
        mail_id: '8',
        quote: 'membership will not renew',
      }),
    ]),
    ending,
  );
  expect(ended.status).toBe('cancelled');
  expect(ended.mails).toEqual(['7', '8']);
  expect(ended.evidence.at(-1)).toEqual({
    mailId: '8',
    quote: 'membership will not renew',
    found: true,
  });
  const claimed = await investigate(
    candidate,
    '2026-12-04',
    scripted([
      ...found,
      call('status', {
        cancelled: true,
        mail_id: '8',
        quote: 'your membership was cancelled',
      }),
    ]),
    ending,
  );
  expect(claimed.status).toBe('active');
  const unrelated = await investigate(
    candidate,
    '2026-12-04',
    scripted([
      ...found,
      call('status', { cancelled: false, mail_id: null, quote: null }),
    ]),
    ending,
  );
  expect(unrelated.status).toBe('active');
});

const said = (over: Partial<Verdict>): Verdict => ({
  recurring: true,
  what: 'membership',
  every: 'year',
  amount: null,
  status: 'active',
  reason: '',
  evidence: [],
  grounded: true,
  forced: false,
  turns: 1,
  trail: [],
  mails: [],
  sender: null,
  ...over,
});

test('a commitment is one candidate with its payments and its mails, and how often comes from the verdict', () => {
  const yearly = [
    pay('Quillon Plus', '2025-06-02', 59),
    pay('Quillon Plus', '2026-06-02', 59),
  ];
  const small = monthly('Orchard Store', 14.99, 8, '13');
  const big = monthly('Orchard Store', 40, 8, '20');
  const odd = pay('Orchard Store', '2026-03-03', 71);
  const store = (payments: Payment[], key: string): Candidate => ({
    ...candidate,
    key,
    kind: 'amount',
    payee: 'Orchard Store',
    payments,
  });
  const evidence = [
    item('mail:7', '2026-06-02', 'Quillon <b@quillon.example>', 'receipt', [
      fact('price', '$59.00'),
    ]),
    item('mail:8', '2026-08-13', 'Orchard <o@orchard.example>', 'receipt', [
      fact('price', '$14.99'),
    ]),
    item(
      'mail:9',
      '2026-09-01',
      'Quillon <news@mail.quillon.example>',
      'bill',
      [fact('amount_due', '$59.00'), fact('due_date', '2027-06-02')],
    ),
    item('mail:10', '2026-11-20', 'Fernlink <bills@fernlink.example>', 'bill', [
      fact('amount_due', '$79.00'),
      fact('due_date', '2026-12-20'),
    ]),
    item('mail:11', '2026-11-21', 'Shop <hi@shop.example>', 'receipt', [
      fact('refund', 'money back'),
    ]),
  ];
  const payments = [...yearly, ...small, ...big, odd];
  const { from, ...grouped } = groupsFrom(
    [
      {
        candidate: { ...candidate, payments: yearly },
        verdict: said({ mails: ['7'], sender: 'quillon.example' }),
      },
      {
        candidate: store(small, 'small'),
        verdict: said({ every: 'month', mails: ['8'] }),
      },
      {
        candidate: store(big, 'big'),
        verdict: said({ every: 'month', mails: ['8'] }),
      },
      {
        candidate: { ...candidate, key: 'no', payee: 'Corner Grocer' },
        verdict: said({ recurring: false }),
      },
      {
        candidate: { ...candidate, key: 'unproven', payee: 'Lantern' },
        verdict: said({ grounded: false }),
      },
    ],
    evidence,
    payments,
    at('2026-12-04'),
  );
  const built = assemble(grouped, evidence, {
    payments,
    choices: [],
    now: at('2026-12-04'),
    bankSeenTo: at('2026-12-04'),
  });
  const by = (key: string) =>
    built.commitments.find((c) => from.get(c.id)?.candidate.key === key)!;
  expect(by(candidate.key)).toMatchObject({
    company: 'Quillon Plus',
    items: ['mail:7', 'mail:9'],
    record: {
      rhythm: { every: { n: 1, unit: 'year' } },
      next: { date: '2027-06-02' },
    },
  });
  expect(by('small').items).toEqual(['mail:8']);
  expect(by('big').items).toEqual([]);
  expect(by('big').payments).toHaveLength(8);
  expect(built.commitments).toHaveLength(4);
  const alone = built.commitments.find((c) => !from.has(c.id))!;
  expect(alone).toMatchObject({ items: ['mail:10'], payments: [] });
});

test('a payment of another size joins when a bill from that company asked for it, so the bill counts as paid', () => {
  const usual = monthly('Trailping', 32, 8, '15');
  const more = pay('Trailping', '2026-09-15', 36.5);
  const other = pay('Trailping', '2026-09-20', 99);
  const billed = item(
    'mail:20',
    '2026-09-10',
    'Trailping <bills@trailping.example>',
    'bill',
    [fact('amount_due', '$36.50'), fact('due_date', '2026-09-15')],
  );
  const { groups } = groupsFrom(
    [
      {
        candidate: {
          ...candidate,
          kind: 'amount',
          payee: 'Trailping',
          payments: usual,
        },
        verdict: said({ every: 'month' }),
      },
    ],
    [billed],
    [...usual, more, other, pay('Elsewhere', '2026-09-16', 5)],
    at('2026-12-04'),
  );
  expect(groups).toHaveLength(1);
  expect(groups[0]!.items).toEqual([billed]);
  expect(groups[0]!.payments.map((p) => p.id)).toEqual(
    [...usual, more].sort((a, b) => a.createdAt - b.createdAt).map((p) => p.id),
  );
});

test('a cancelled verdict stops the commitment, and a bill from years ago is left out', () => {
  const yearly = [
    pay('Quillon Plus', '2024-12-25', 79),
    pay('Quillon Plus', '2025-12-25', 79),
  ];
  const old = item(
    'mail:1',
    '2024-10-01',
    'Quillon <b@quillon.example>',
    'bill',
    [fact('amount_due', '$500.00'), fact('due_date', '2024-10-22')],
  );
  const { from: _, ...grouped } = groupsFrom(
    [
      {
        candidate: { ...candidate, payments: yearly },
        verdict: said({ status: 'cancelled', sender: 'quillon.example' }),
        at: at('2026-08-26'),
      },
    ],
    [old],
    yearly,
    at('2026-12-04'),
  );
  const [c] = assemble(grouped, [old], {
    payments: yearly,
    choices: [],
    now: at('2026-12-04'),
    bankSeenTo: at('2026-12-04'),
  }).commitments;
  expect(c).toMatchObject({
    items: [],
    record: { state: 'expecting_nothing', owed: [] },
  });
});

test('when the model never answers, a steady payee still counts, by its bank name', async () => {
  const never: Chat = async () => ({ role: 'assistant', content: 'hm' });
  const none: Lookup = {
    search: async () => ({ total: 0, mails: [] }),
    read: async () => null,
  };
  const steady = await investigate(
    { ...candidate, steady: true },
    '2026-12-04',
    never,
    none,
  );
  expect(steady).toMatchObject({
    recurring: true,
    grounded: true,
    what: 'Quillon Plus',
    status: 'active',
    sender: null,
    mails: [],
  });
  expect(steady.trail.at(-1)).toContain(
    'still going? search ""Quillon Plus" (',
  );
  expect(await investigate(candidate, '2026-12-04', never, none)).toMatchObject(
    { recurring: false },
  );
});

test("mail from a sender that names another payee is not this payee's, as when a bank writes about a payment", () => {
  const loan = monthly('Home Loan', 2000, 8, '20');
  const rent = monthly('Harbour Rentals', 900, 8, '01');
  const bank = 'Tidewater Bank <hello@tidewater.example>';
  const failed = item(
    'mail:30',
    '2026-07-02',
    bank,
    'payment_problem',
    [fact('payment_failed', 'could not be sent')],
    { title: 'Your payment to Harbour Rentals could not be sent' },
  );
  const statement = item(
    'mail:31',
    '2026-07-21',
    bank,
    'bill',
    [fact('amount_due', '$2,000.00'), fact('due_date', '2026-08-20')],
    { title: 'Your home loan repayment is coming up' },
  );
  const { groups, from } = groupsFrom(
    [
      {
        candidate: {
          ...candidate,
          key: 'loan',
          payee: 'Home Loan',
          payments: loan,
        },
        verdict: said({ every: 'month', sender: 'tidewater.example' }),
      },
      {
        candidate: {
          ...candidate,
          key: 'rent',
          payee: 'Harbour Rentals',
          payments: rent,
        },
        verdict: said({ every: 'month' }),
      },
    ],
    [failed, statement],
    [...loan, ...rent],
    at('2026-12-04'),
  );
  const of = (key: string) =>
    groups.find((g) => from.get(g.id)?.candidate.key === key)!;
  expect(of('loan').items).toEqual([statement]);
  expect(of('rent').items).toEqual([]);
});
