import { expect, test } from 'vitest';
import { sydney } from '../../../simulator/src/time.ts';
import {
  later as event,
  mail,
  seed,
  txn,
} from '../../../simulator/test/helpers.ts';
import { createApp } from '../../src/core/app.ts';
import type { Kind } from '../../src/core/commitments/kinds.ts';
import type { Icon } from '../../src/core/commitments/logos.ts';
import type { Evidence, Fact } from '../../src/core/commitments/types.ts';
import type { Reader, ReadResult } from '../../src/core/queue.ts';
import type { Payment } from '../../src/core/store.ts';
import { agent, later, setup } from '../kit.ts';
import { build } from './grouping.ts';
import { fact, item, pay } from './kit.ts';

const START = sydney('2026-02-20', '09:00');
const DAY = 24 * 3600_000;
const COUNCIL = 'Northbank City Council <no-reply@notices.northbank.example>';
const letter = (id: string, days: number, over = {}) => ({
  kind: 'mail' as const,
  mail: mail(id, START - days * DAY, {
    from: COUNCIL,
    subject: `Your bill ${id}`,
    ...over,
  }),
});
const says = (
  facts: Fact[],
  kind = 'bill',
  over: Partial<ReadResult> = {},
): ReadResult => ({
  kind,
  deadline: null,
  needsUser: false,
  fields: {},
  facts,
  doubtful: false,
  ...over,
});
const bill = (...more: Fact[]) =>
  says([
    fact('company', 'Northbank City Council'),
    fact('amount_due', '$328.40'),
    fact('due_date', '2026-02-28'),
    ...more,
  ]);

async function up(
  over: object,
  read: (id: string) => ReadResult,
  extra: Partial<Reader> = {},
) {
  const k = await setup(seed({ start: START, ...over }));
  k.store.close();
  const reader: Reader = { read: async (i) => read(i.externalId), ...extra };
  const open = async () => {
    const app = createApp(k.config, {
      clock: k.appClock,
      reader,
      chat: agent,
      notify: () => {},
    });
    later(() => app.stop());
    await app.start();
    return app;
  };
  const app = await open();
  const caughtUp = () =>
    expect
      .poll(() => k.clock.lastCaughtUp, { timeout: 4000 })
      .toBe(k.appClock.now());
  return { ...k, app, open, caughtUp };
}
const types = (app: Awaited<ReturnType<typeof up>>['app']) =>
  app
    .commitments()
    .commitments.map((c) => [
      c.company,
      c.record.state,
      c.findings.map((f) => f.type),
    ]);

test('what is read becomes a commitment, and more about it changes it', async () => {
  const k = await up(
    {
      history: [letter('a', 20)],
      scheduled: [event('b', START + DAY, letter('b', -1))],
    },
    (id) =>
      id === 'a'
        ? bill()
        : bill(
            fact('payment_details', '9900118842', {
              label: 'BPAY biller code',
            }),
          ),
  );
  await k.caughtUp();
  expect(types(k.app)).toEqual([
    ['Northbank City Council', 'confirmed', ['unpaid_bill']],
  ]);
  expect(k.app.commitments().commitments[0]!.items).toEqual(['mail:a']);
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  expect(
    k.app
      .commitments()
      .commitments.map((c) => [
        c.items,
        c.record.details.map((d) => [d.label, d.value]),
        c.actions.map((a) => a.kind),
      ]),
  ).toEqual([
    [
      ['mail:a', 'mail:b'],
      [['BPAY biller code', '9900118842']],
      ['paid', 'snooze'],
    ],
  ]);
});

test('a copy adds nothing', async () => {
  const k = await up({ history: [letter('a', 20), letter('b', 19)] }, () =>
    bill(),
  );
  await k.caughtUp();
  k.app.store.upsert({ ...k.app.store.get('mail:b')!, duplicateOf: 'mail:a' });
  expect(k.app.store.evidence().map((e) => e.itemId)).toEqual(['mail:a']);
});

test('a bill read before the bank has answered is not called unpaid or overdue', async () => {
  const k = await setup(
    seed({ start: START + 20 * DAY, history: [letter('a', 20)] }),
  );
  k.store.close();
  let down = true;
  k.door.handle = (req, res) => {
    if (!down || !req.url!.startsWith('/bank')) return false;
    res.writeHead(503).end();
    return true;
  };
  const app = createApp(k.config, {
    clock: k.appClock,
    reader: { read: async () => bill() },
    chat: agent,
    notify: () => {},
  });
  later(() => app.stop());
  await app.start();
  await expect.poll(() => app.store.byState('read').length).toBe(1);
  expect(types(app)).toEqual([['Northbank City Council', 'confirmed', []]]);
  down = false;
  await app.sync.now();
  expect(types(app)).toEqual([
    ['Northbank City Council', 'overdue', ['overdue_bill']],
  ]);
});

test('a bill with no date needs a look until it is paid; a doubtful one needs a look and still counts', async () => {
  const undated = says(
    [fact('company', 'Northbank City Council'), fact('amount_due', '$130.00')],
    'bill',
    { doubtful: true },
  );
  const k = await up(
    {
      history: [letter('a', 3)],
      scheduled: [
        event('p', START + DAY, {
          kind: 'txn',
          txn: txn('p', START + DAY, {
            cents: -13_000,
            description: 'Northbank City Council',
          }),
        }),
      ],
    },
    () => undated,
  );
  await k.caughtUp();
  expect(k.app.commitments().needsLook).toEqual([
    { itemId: 'mail:a', why: 'doubtful' },
    { itemId: 'mail:a', why: 'no_date' },
  ]);
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  expect(k.app.commitments().needsLook).toEqual([
    { itemId: 'mail:a', why: 'doubtful' },
  ]);
});

test('what the person chose moves it at once and survives a restart', async () => {
  const k = await up({ history: [letter('a', 3)] }, () =>
    bill(fact('paid_by', 'automatic')),
  );
  await k.caughtUp();
  let changes = 0;
  k.app.onCommitments(() => changes++);
  const id = k.app.commitments().commitments[0]!.id;
  k.app.choose(id, { kind: 'stopped' });
  expect([changes, types(k.app)]).toEqual([
    1,
    [['Northbank City Council', 'expecting_nothing', []]],
  ]);
  await k.app.stop();
  const again = await k.open();
  await k.caughtUp();
  expect(types(again)).toEqual([
    ['Northbank City Council', 'expecting_nothing', []],
  ]);
  expect(() => again.choose('nothing', { kind: 'stopped' })).toThrow(
    'no such commitment',
  );
});

test('nothing is worked out again until something changes or the hour does', async () => {
  const k = await up({ history: [letter('a', 3)] }, () => bill());
  await k.caughtUp();
  const first = k.app.commitments();
  expect(k.app.commitments()).toBe(first);
  await k.skip(START + 2 * 3600_000);
  expect(k.app.commitments()).not.toBe(first);
});

test('a choice made about a file holds when the mail it came with arrives', async () => {
  const k = await up({ history: [letter('a', 3), letter('b', 2)] }, () =>
    bill(),
  );
  await k.caughtUp();
  const first = k.app.store.get('mail:a')!;
  k.app.store.upsert({ ...k.app.store.get('mail:b')!, duplicateOf: 'mail:a' });
  k.app.choose(k.app.commitments().commitments[0]!.id, {
    kind: 'paid',
    date: '2026-02-28',
    items: ['mail:b'],
  });
  k.app.store.upsert({ ...first, duplicateOf: 'mail:b' });
  k.app.store.upsert({ ...k.app.store.get('mail:b')!, duplicateOf: null });
  await k.skip(START + 2 * 3600_000);
  await k.caughtUp();
  expect(
    k.app
      .commitments()
      .commitments.map((c) => [c.items, c.record.marked?.date]),
  ).toEqual([[['mail:b'], '2026-02-28']]);
});

test('a large mailbox is worked out quickly', async () => {
  const evidence: Evidence[] = [];
  const payments: Payment[] = [];
  for (let c = 0; c < 40; c++) {
    const name = `Company ${String.fromCharCode(65 + (c % 26))}${c}`;
    for (let m = 0; m < 36; m++) {
      const month = `${2023 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
      evidence.push(
        item(`i${c}:${m}`, `${month}-05`, `${name} <x@c${c}.example>`, 'bill', [
          fact('company', name),
          fact('amount_due', `$${40 + c}.00`),
          ...(m % 2 ? [fact('due_date', `${month}-20`)] : []),
        ]),
      );
      payments.push(pay(name, `${month}-20`, `${40 + c}`));
    }
  }
  for (let i = 0; i < 4000; i++)
    payments.push(
      pay(
        `Shop ${i % 90}`,
        `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
        '12.00',
        { id: `s${i}` },
      ),
    );
  const began = performance.now();
  expect(
    build({
      evidence,
      payments,
      choices: [],
      same: () => null,
      now: START,
      bankSeenTo: START,
    }).commitments.length,
  ).toBeGreaterThanOrEqual(40);
  expect(performance.now() - began).toBeLessThan(700);
});

test('a bill from a sender unlike a company already being paid counts, and needs a look', () => {
  const posing = item(
    'bad',
    '2026-02-10',
    'Northbank City Council <pay@nb-rates.example>',
    'bill',
    [
      fact('company', 'Northbank City Council'),
      fact('amount_due', '$328.40'),
      fact('due_date', '2026-02-28'),
      fact('payment_details', '1111122222', { label: 'Biller code' }),
    ],
  );
  const got = build({
    evidence: [posing],
    payments: [
      pay('Northbank City Council', '2025-12-15', '328.40', {
        cardSuffix: null,
      }),
    ],
    choices: [],
    same: () => null,
    now: START,
    bankSeenTo: START,
  });
  expect(got.needsLook).toEqual([{ itemId: 'bad', why: 'other_sender' }]);
  expect(got.commitments[0]).toMatchObject({
    record: { details: [] },
    actions: [{ kind: 'paid' }, { kind: 'snooze' }],
  });
});

test('restarting while the bank is down keeps unpaid and overdue findings from the last bank check', async () => {
  const k = await up(
    { start: START + 20 * DAY, history: [letter('a', 20)] },
    () => bill(),
  );
  await k.caughtUp();
  expect(types(k.app)).toEqual([
    ['Northbank City Council', 'overdue', ['overdue_bill']],
  ]);
  await k.app.stop();
  k.door.handle = (req, res) => {
    if (!req.url!.startsWith('/bank')) return false;
    res.writeHead(503).end();
    return true;
  };
  const again = await k.open();
  expect(types(again)).toEqual([
    ['Northbank City Council', 'overdue', ['overdue_bill']],
  ]);
});

const NAMES = [
  'Northbank City Council',
  'Quillon',
  'Brightgrid',
  ...Array.from(
    { length: 20 },
    (_, n) => `Company${String.fromCharCode(97 + n).repeat(4)}`,
  ),
];
const from = (n: number, days = 10 + n, id = `m${n}`, over = {}) => {
  const name = NAMES[n]!;
  return letter(id, days, {
    from: `${name} <hello@${name.toLowerCase().replaceAll(' ', '')}.example>`,
    ...over,
  });
};
const billed = (id: string) =>
  says([
    fact('company', NAMES[Number(/\d+/.exec(id)![0])]!),
    fact('amount_due', '$328.40'),
    fact('due_date', '2026-02-28'),
  ]);
type Asked = Parameters<NonNullable<Reader['labels']>>[0];
const picks = (
  pick: (name: string) => Icon | null,
  kindOf: (name: string) => Kind | null = () => null,
) => {
  const calls: Asked[] = [];
  return {
    calls,
    labels: async (bills: Asked) => {
      calls.push(bills);
      return bills.map((c) => ({ icon: pick(c.name), kind: kindOf(c.name) }));
    },
  };
};
type Up = Awaited<ReturnType<typeof up>>['app'];
const logos = (app: Up) => {
  const board = app.board();
  return Object.fromEntries(
    board.commitments.map((c) => [c.company, board.logos[c.id]]),
  );
};
const marks = (app: Up) =>
  Object.fromEntries(
    Object.entries(logos(app)).map(([name, l]) => [name, l?.mark]),
  );
const quiet = () => new Promise((r) => setTimeout(r, 100));

test('a commitment has a colour at once, with no model to ask', async () => {
  const k = await up({ history: [from(0)] }, billed);
  await k.caughtUp();
  expect(logos(k.app)).toEqual({
    'Northbank City Council': { colour: 'teal', mark: null, found: null },
  });
});

test('icons are asked for in one call, and not again after a restart', async () => {
  const { calls, labels } = picks(
    (name) =>
      ({
        'Northbank City Council': 'council' as const,
        Brightgrid: 'power' as const,
      })[name] ?? null,
  );
  const k = await up({ history: [from(0), from(1), from(2)] }, billed, {
    labels,
  });
  const want = {
    'Northbank City Council': { type: 'icon', icon: 'council' },
    Quillon: { type: 'initials' },
    Brightgrid: { type: 'icon', icon: 'power' },
  };
  await expect.poll(() => marks(k.app)).toEqual(want);
  expect(calls.map((c) => c.length)).toEqual([3]);
  await k.app.stop();
  const again = await k.open();
  await k.caughtUp();
  await quiet();
  expect([marks(again), calls.length]).toEqual([want, 1]);
});

test('companies with and without mail are asked about together', async () => {
  const { calls, labels } = picks(() => 'phone');
  const paid = [4, 3, 2, 1].map((n) => ({
    kind: 'txn' as const,
    txn: txn(`p${n}`, START - n * 30 * DAY, {
      cents: -3000,
      description: 'Pebble Mobile',
    }),
  }));
  const k = await up({ history: [from(0), ...paid] }, billed, { labels });
  await expect
    .poll(() => Object.keys(marks(k.app)).sort())
    .toEqual(['Northbank City Council', 'Pebble Mobile']);
  await expect
    .poll(() => marks(k.app)['Pebble Mobile'])
    .toEqual({ type: 'icon', icon: 'phone' });
  expect(calls.flat()).toEqual(
    expect.arrayContaining([
      {
        name: 'Pebble Mobile',
        subjects: [],
        often: '1 month',
        amount: 'AUD 30.00',
      },
      {
        name: 'Northbank City Council',
        subjects: ['Your bill m0'],
        often: null,
        amount: 'AUD 328.40',
      },
    ]),
  );
});

test('a colour and an icon stay when the name changes', async () => {
  const { calls, labels } = picks(() => 'council');
  const payment = {
    kind: 'txn' as const,
    txn: txn('p', START + DAY, {
      cents: -32_840,
      description: 'Northbank City Council Pty Ltd',
    }),
  };
  const k = await up(
    {
      history: [from(1, 3), from(0)],
      scheduled: [event('p', START + DAY, payment)],
    },
    billed,
    { labels },
  );
  await expect
    .poll(() => marks(k.app)['Northbank City Council'])
    .toEqual({ type: 'icon', icon: 'council' });
  const before = logos(k.app)['Northbank City Council'];
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  await quiet();
  expect(logos(k.app)['Northbank City Council Pty Ltd']).toEqual(before);
  expect(calls).toHaveLength(1);
});

test('a failed call for icons saves nothing and is not made again straight away', async () => {
  let asked = 0;
  const k = await up({ history: [from(0)] }, billed, {
    labels: async () => {
      asked++;
      throw new Error('no');
    },
  });
  await expect.poll(() => asked).toBeGreaterThan(0);
  await quiet();
  expect(asked).toBeLessThan(4);
  expect(marks(k.app)).toEqual({ 'Northbank City Council': null });
});

const _unlike = {
  kind: 'txn' as const,
  txn: txn('p', START - DAY, { cents: -32_840, description: 'NCC RATES 0041' }),
};
const _due = () =>
  says([
    fact('company', 'Northbank City Council'),
    fact('amount_due', '$328.40'),
    fact('due_date', '2026-02-22'),
  ]);

test('more than 20 companies are asked about 20 at a time', async () => {
  const { calls, labels } = picks(() => 'power');
  const k = await up({ history: NAMES.map((_, n) => from(n)) }, billed, {
    labels,
  });
  await expect
    .poll(() => Object.values(marks(k.app)).filter((m) => m !== null).length, {
      timeout: 4000,
    })
    .toBe(23);
  expect(calls.map((c) => c.length)).toEqual([20, 3]);
});

test('two commitments that share a logo are asked about once', async () => {
  const { calls, labels } = picks(() => 'power');
  const k = await setup(seed({ start: START, history: [from(1), from(2)] }));
  k.store.addLogos([
    {
      anchors: ['mail:m1', 'mail:m2'],
      colour: 'plum',
      mark: null,
      by: 'model',
    },
  ]);
  k.store.close();
  const app = createApp(k.config, {
    clock: k.appClock,
    reader: { read: async (i) => billed(i.externalId), labels },
    chat: agent,
    notify: () => {},
  });
  later(() => app.stop());
  await app.start();
  const want = {
    colour: 'plum',
    mark: { type: 'icon', icon: 'power' },
    found: 'power',
  };
  await expect
    .poll(() => logos(app))
    .toEqual({ Quillon: want, Brightgrid: want });
  expect(calls.map((c) => c.length)).toEqual([2]);
});

test('one a person chose is shown, and stays when the kind is asked for', async () => {
  const { calls, labels } = picks(() => 'power');
  const k = await setup(seed({ start: START, history: [from(1)] }));
  k.store.addLogos([
    {
      anchors: ['mail:m1'],
      colour: 'plum',
      mark: { type: 'icon', icon: 'music' },
      by: 'person',
    },
  ]);
  k.store.close();
  const app = createApp(k.config, {
    clock: k.appClock,
    reader: { read: async (i) => billed(i.externalId), labels },
    chat: agent,
    notify: () => {},
  });
  later(() => app.stop());
  await app.start();
  await expect
    .poll(() => logos(app))
    .toEqual({
      Quillon: {
        colour: 'plum',
        mark: { type: 'icon', icon: 'music' },
        found: null,
      },
    });
  await expect.poll(() => calls.map((c) => c.length)).toEqual([1]);
  await quiet();
  expect(logos(app)).toEqual({
    Quillon: {
      colour: 'plum',
      mark: { type: 'icon', icon: 'music' },
      found: null,
    },
  });
});

test('a logo the person picks survives a restart and can be put back, and is not asked about', async () => {
  const { calls, labels } = picks(() => 'council');
  const k = await up({ history: [from(0)] }, billed, { labels });
  const found = { type: 'icon', icon: 'council' };
  const shown = (app: Up) => logos(app)['Northbank City Council'];
  await expect.poll(() => shown(k.app)?.mark).toEqual(found);
  const id = k.app.commitments().commitments[0]!.id;
  k.app.mark(id, 'initials');
  expect(shown(k.app)).toEqual({
    colour: 'teal',
    mark: { type: 'initials' },
    found: 'council',
  });
  await k.app.stop();
  const again = await k.open();
  await k.caughtUp();
  await quiet();
  expect([shown(again)?.mark, calls.length]).toEqual([{ type: 'initials' }, 1]);
  again.mark(id, 'found');
  expect(shown(again)?.mark).toEqual(found);
  expect(() => again.mark('nobody', 'found')).toThrow('no such commitment');
});

test('a choice, and putting it back, leave the logo alone', async () => {
  const { labels } = picks(() => 'council');
  const k = await up({ history: [from(0)] }, billed, { labels });
  await expect
    .poll(() => marks(k.app)['Northbank City Council'])
    .toEqual({ type: 'icon', icon: 'council' });
  const [before, id] = [logos(k.app), k.app.commitments().commitments[0]!.id];
  k.app.choose(id, { kind: 'stopped' });
  expect(logos(k.app)).toEqual(before);
  k.app.choose(id, { kind: 'back', what: 'stopped' });
  expect(logos(k.app)).toEqual(before);
});

test('the subjects sent are the latest first', async () => {
  const { calls, labels } = picks(() => 'council');
  const k = await up(
    {
      history: [
        from(0, 20, 'm0'),
        from(0, 5, 'n0', { subject: 'Your rates are due' }),
      ],
    },
    billed,
    { labels },
  );
  await expect
    .poll(() => marks(k.app)['Northbank City Council'])
    .toEqual({ type: 'icon', icon: 'council' });
  expect(calls.map((c) => c.map((b) => [b.name, b.subjects]))).toEqual([
    [['Northbank City Council', ['Your rates are due', 'Your bill m0']]],
  ]);
});

test('logos change nothing else', async () => {
  const { labels } = picks(() => 'council');
  const [a, b] = [
    await up({ history: [from(0), from(1)] }, billed),
    await up({ history: [from(0), from(1)] }, billed, { labels }),
  ];
  await a.caughtUp();
  await expect
    .poll(() => marks(b.app).Quillon)
    .toEqual({ type: 'icon', icon: 'council' });
  expect(b.app.commitments()).toEqual(a.app.commitments());
});

test('a logo goes with mail that came after it was given, when the first mail goes elsewhere', async () => {
  const calls: Asked[] = [];
  const labels = async (bills: Asked) => {
    calls.push(bills);
    const icon = calls.length === 1 ? ('council' as const) : ('power' as const);
    return bills.map(() => ({ icon, kind: null }));
  };
  const policy = (n: string) =>
    says([
      fact('company', 'Northbank City Council'),
      fact('amount_due', `$${n}.00`),
      fact('due_date', '2026-03-20'),
      fact('reference', n, { label: 'policy' }),
    ]);
  const k = await up(
    {
      history: [letter('a', 10)],
      scheduled: [
        event('b', START + DAY, letter('b', -1)),
        event('c', START + 3 * DAY, letter('c', -3)),
      ],
    },
    (id) => (id === 'a' ? bill() : policy(id === 'b' ? '111' : '222')),
    { labels },
  );
  const held = (id: string) => {
    const board = k.app.board();
    return board.logos[
      board.commitments.find((c) => c.items.includes(id))?.id ?? ''
    ];
  };
  await expect
    .poll(() => held('mail:a')?.mark)
    .toEqual({ type: 'icon', icon: 'council' });
  const first = held('mail:a');
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  expect(held('mail:b')).toEqual(first);
  await k.skip(START + 4 * DAY);
  await k.caughtUp();
  expect(
    k.app
      .commitments()
      .commitments.map((c) => c.items)
      .sort(),
  ).toEqual([['mail:b'], ['mail:c']]);
  await expect
    .poll(() => held('mail:c')?.mark)
    .toEqual({ type: 'icon', icon: 'power' });
  expect(held('mail:b')).toEqual(first);
  expect(calls.map((c) => c.length)).toEqual([1, 1]);
});

test('icons that keep failing are asked for less and less', async () => {
  let asked = 0;
  const k = await up({ history: [from(0)] }, billed, {
    labels: async () => {
      asked++;
      throw new Error('no');
    },
  });
  await expect.poll(() => asked).toBe(1);
  for (let n = 0; n < 5; n++) await k.app.sync.now();
  await quiet();
  expect(asked).toBe(1);
  const minutes = async (n: number) => {
    await k.skip(START + n * 60_000);
    await k.caughtUp();
    await k.app.sync.now();
    await quiet();
  };
  await minutes(11);
  expect(asked).toBe(2);
  await minutes(25);
  expect(asked).toBe(2);
  await minutes(32);
  expect(asked).toBe(3);
});

test('asking for icons is not shown as reading', async () => {
  let answer = () => {};
  let asked = false;
  const labels = (bills: Asked) =>
    new Promise<{ icon: null; kind: null }[]>((r) => {
      asked = true;
      answer = () => r(bills.map(() => ({ icon: null, kind: null })));
    });
  const k = await up({ history: [from(0)] }, billed, { labels });
  await expect.poll(() => asked).toBe(true);
  expect(k.app.view().progress).toBeNull();
  answer();
  await expect
    .poll(() => marks(k.app)['Northbank City Council'])
    .toEqual({ type: 'initials' });
});

test('a bill with an icon from before is asked its kind once, its icon is kept, and not again after a restart', async () => {
  const { calls, labels } = picks(
    () => 'power',
    () => 'optional',
  );
  const k = await setup(seed({ start: START, history: [from(1)] }));
  k.store.addLogos([
    {
      anchors: ['mail:m1'],
      colour: 'plum',
      mark: { type: 'icon', icon: 'music' },
      by: 'model',
    },
  ]);
  k.store.close();
  const open = async () => {
    const app = createApp(k.config, {
      clock: k.appClock,
      reader: { read: async (i) => billed(i.externalId), labels },
      chat: agent,
      notify: () => {},
    });
    later(() => app.stop());
    await app.start();
    return app;
  };
  const app = await open();
  await expect
    .poll(() => app.store.kinds())
    .toEqual([
      { id: 1, anchors: ['mail:m1'], kind: 'optional', withMail: true },
    ]);
  expect(marks(app)).toEqual({ Quillon: { type: 'icon', icon: 'music' } });
  await app.stop();
  await open();
  await quiet();
  expect(calls).toHaveLength(1);
});

test('a bill known from the bank is asked about again when the first mail about it comes', async () => {
  const { calls, labels } = picks(
    () => 'power',
    () => 'free_to_change',
  );
  const paid = [3, 2, 1].map((n) => ({
    kind: 'txn' as const,
    txn: txn(`p${n}`, START - n * 30 * DAY, {
      cents: -32_840,
      description: 'Brightgrid',
    }),
  }));
  const k = await up(
    { history: paid, scheduled: [event('m', START + DAY, from(2, -1, 'm2'))] },
    billed,
    { labels },
  );
  await expect.poll(() => calls.length).toBe(1);
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  await expect
    .poll(() => calls.map((c) => c[0]!.subjects))
    .toEqual([[], ['Your bill m2']]);
  await quiet();
  expect(k.app.store.kinds().map((x) => x.withMail)).toEqual([false, true]);
  expect(calls).toHaveLength(2);
});

test('a bill left out of an answer is not asked about for ever', async () => {
  let asked = 0;
  const k = await up({ history: [from(0)] }, billed, {
    labels: async () => {
      asked++;
      return [];
    },
  });
  await expect
    .poll(() => k.app.store.kinds().map((x) => x.kind))
    .toEqual([null]);
  await quiet();
  expect([asked, marks(k.app)]).toEqual([
    1,
    { 'Northbank City Council': { type: 'initials' } },
  ]);
});

test('what the model said a bill is changes which actions are offered, and not what is found', async () => {
  const { labels } = picks(
    () => 'music',
    () => 'optional',
  );
  const auto = () =>
    says([
      fact('company', 'Quillon'),
      fact('amount_due', '$20.00'),
      fact('due_date', '2026-02-28'),
      fact('paid_by', 'automatic'),
    ]);
  const [a, b] = [
    await up({ history: [from(1)] }, auto),
    await up({ history: [from(1)] }, auto, { labels }),
  ];
  await a.caughtUp();
  await expect
    .poll(() => b.app.commitments().commitments[0]?.kind)
    .toBe('optional');
  const [x, y] = [
    a.app.commitments().commitments[0]!,
    b.app.commitments().commitments[0]!,
  ];
  expect([x.actions.map((k) => k.kind), y.actions.map((k) => k.kind)]).toEqual([
    ['snooze'],
    ['snooze', 'cancel'],
  ]);
  expect([y.record, y.findings, y.happened]).toEqual([
    x.record,
    x.findings,
    x.happened,
  ]);
});

const HARROW = 'Harrow Cover <service@harrow.example>';
const renewal = {
  kind: 'mail' as const,
  mail: mail('offer', START - DAY, {
    from: HARROW,
    subject: 'Your renewal offer',
    threadId: 'offer',
  }),
};
const lastYear = {
  kind: 'txn' as const,
  txn: txn('p', sydney('2025-03-20', '09:00'), {
    cents: -10_000,
    description: 'Harrow Cover',
  }),
};
const answer = (id: string, at: number) =>
  event(id, at, {
    kind: 'mail',
    mail: mail(id, at, {
      from: HARROW,
      subject: 'Re: Your renewal offer',
      threadId: 'offer',
    }),
  });
const harrow = (id: string) =>
  id === 'offer'
    ? says(
        [
          fact('company', 'Harrow Cover'),
          fact('amount_due', '$120.00'),
          fact('due_date', '2026-03-20'),
          fact('every', '1 year'),
          fact('paid_by', 'automatic'),
        ],
        'renewal',
      )
    : says([], 'other');
const rise = (over = {}, extra: Partial<Reader> = {}) =>
  up({ history: [renewal, lastYear], ...over }, harrow, {
    labels: async (b) =>
      b.map(() => ({ icon: null, kind: 'free_to_change' as Kind })),
    ...extra,
  });
const only = (app: Awaited<ReturnType<typeof rise>>['app']) =>
  app.commitments().commitments[0]!;
const mine = (k: Awaited<ReturnType<typeof rise>>) =>
  k.world.mails().filter((m) => m.from === 'robin.ellery@mailbox.example');

test('a letter goes once to whoever wrote, in the conversation that stated the price, and is remembered', async () => {
  const k = await rise();
  await k.caughtUp();
  k.door.dropAnswerTo = /send/;
  await k.app.send(only(k.app).id, 'Can you do better?');
  expect(mine(k).map((m) => [m.to, m.subject, m.text, m.threadId])).toEqual([
    [
      ['service@harrow.example'],
      'Re: Your renewal offer',
      'Can you do better?',
      'offer',
    ],
  ]);
  expect(k.app.store.choices()).toMatchObject([
    {
      kind: 'asked',
      message: `mail:${mine(k)[0]!.id}`,
      conversation: 'offer',
      price: { cents: 12_000, currency: 'AUD' },
      seen: ['rise 100.00 120.00 AUD'],
    },
  ]);
  expect([
    only(k.app).waiting,
    only(k.app).actions.some((a) => a.kind === 'challenge'),
  ]).toEqual([true, false]);
  await expect.poll(() => k.app.store.has(`mail:${mine(k)[0]!.id}`)).toBe(true);
  await k.app.stop();
  expect(only(await k.open()).waiting).toBe(true);
});

test('a letter that could not be sent is said to be, and nothing is remembered', async () => {
  const k = await rise();
  await k.caughtUp();
  k.door.handle = (req, res) => {
    if (!req.url!.includes('/send')) return false;
    res.writeHead(400).end();
    return true;
  };
  await expect(
    k.app.send(only(k.app).id, 'Can you do better?'),
  ).rejects.toThrow('400');
  expect([k.app.store.choices(), only(k.app).waiting, mine(k)]).toEqual([
    [],
    false,
    [],
  ]);
});

test('a reply brings it back, and another letter goes to the same conversation with its own number', async () => {
  const k = await rise({ scheduled: [answer('r', START + DAY)] });
  await k.caughtUp();
  await k.app.send(only(k.app).id, 'Can you do better?');
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  await expect.poll(() => only(k.app).asked?.outcome).toBe('replied');
  await k.app.send(only(k.app).id, 'Robin Ellery');
  expect(mine(k).map((m) => [m.subject, m.threadId])).toEqual([
    ['Re: Your renewal offer', 'offer'],
    ['Re: Your renewal offer', 'offer'],
  ]);
  expect(
    k.app.store.choices().map((c) => c.kind === 'asked' && c.price?.cents),
  ).toEqual([12_000, 12_000]);
  expect(only(k.app).waiting).toBe(true);
});

test('nothing is sent when there is nobody to write to', async () => {
  const k = await up({ history: [letter('a', 20)] }, () => bill());
  await k.caughtUp();
  await expect(k.app.send(only(k.app).id, 'hello')).rejects.toThrow(
    'nobody to write to',
  );
  await expect(k.app.send('nothing', 'hello')).rejects.toThrow(
    'no such commitment',
  );
  expect(mine(k)).toEqual([]);
});

test('closing the app waits for a letter that is on its way, so it is remembered', async () => {
  const k = await rise();
  await k.caughtUp();
  let reached = false;
  k.door.handle = (req) => {
    if (req.url!.includes('/send')) reached = true;
    return false;
  };
  const sending = k.app.send(only(k.app).id, 'Can you do better?');
  await k.app.stop();
  await sending;
  expect(reached).toBe(true);
  expect(only(await k.open()).waiting).toBe(true);
});

test('with no mail that states it, a letter begins a conversation of its own', async () => {
  const paid = ['2025-11-10', '2025-12-10', '2026-01-10', '2026-02-10'].map(
    (d, i) => ({
      kind: 'txn' as const,
      txn: txn(`s${i}`, sydney(d, '09:00'), {
        cents: i === 3 ? -1_200 : -1_000,
        description: 'Harrow Cover',
      }),
    }),
  );
  const hello = {
    kind: 'mail' as const,
    mail: mail('hello', START - 60 * DAY, {
      from: HARROW,
      subject: 'Welcome',
      threadId: 'hello',
    }),
  };
  const k = await up(
    { history: [hello, ...paid] },
    () =>
      says(
        [
          fact('company', 'Harrow Cover'),
          fact('reference', 'HC-9', { label: 'policy' }),
        ],
        'subscription',
      ),
    {
      labels: async (b) =>
        b.map(() => ({ icon: null, kind: 'optional' as Kind })),
    },
  );
  await k.caughtUp();
  await expect
    .poll(() => only(k.app).actions.map((a) => a.kind))
    .toContain('challenge');
  await k.app.send(only(k.app).id, 'Can you do better?');
  const [sent] = mine(k);
  expect([sent!.subject, sent!.threadId]).toEqual([
    'About my Harrow Cover account (HC-9)',
    sent!.id,
  ]);
  expect(k.app.store.choices()).toMatchObject([
    { conversation: sent!.id, price: { cents: 1_200 } },
  ]);
});

test('a letter after a lower price challenges that price', async () => {
  const reply = {
    kind: 'mail' as const,
    mail: mail('r', START + DAY, {
      from: HARROW,
      subject: 'Re: Your renewal offer',
      threadId: 'offer',
    }),
  };
  const k = await up(
    {
      history: [renewal, lastYear],
      scheduled: [event('r', START + DAY, reply)],
    },
    (id) =>
      id === 'r' ? says([fact('price', '$110.00')], 'renewal') : harrow(id),
    {
      labels: async (b) =>
        b.map(() => ({ icon: null, kind: 'free_to_change' as Kind })),
    },
  );
  await k.caughtUp();
  await k.app.send(only(k.app).id, 'Can you do better?');
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  await expect.poll(() => only(k.app).asked?.outcome).toBe('lower');
  await k.app.send(only(k.app).id, 'And a little more?');
  expect(
    k.app.store.choices().map((c) => c.kind === 'asked' && c.price?.cents),
  ).toEqual([12_000, 11_000]);
});

test('a challenge to a newer notice goes to the conversation of that notice', async () => {
  const newer = {
    kind: 'mail' as const,
    mail: mail('newer', START + DAY, {
      from: HARROW,
      subject: 'Your new renewal offer',
      threadId: 'newer',
    }),
  };
  const k = await up(
    {
      history: [renewal, lastYear],
      scheduled: [event('newer', START + DAY, newer)],
    },
    (id) =>
      id === 'newer'
        ? says(
            [
              fact('company', 'Harrow Cover'),
              fact('amount_due', '$140.00'),
              fact('due_date', '2026-03-20'),
              fact('every', '1 year'),
              fact('paid_by', 'automatic'),
            ],
            'renewal',
          )
        : harrow(id),
    {
      labels: async (b) =>
        b.map(() => ({ icon: null, kind: 'free_to_change' as Kind })),
    },
  );
  await k.caughtUp();
  await k.app.send(only(k.app).id, 'Can you do better?');
  await k.skip(START + 2 * DAY);
  await k.caughtUp();
  await expect
    .poll(() => only(k.app).actions.map((a) => a.kind))
    .toContain('challenge');
  await k.app.send(only(k.app).id, 'And this?');
  expect(mine(k).map((m) => [m.subject, m.threadId])).toEqual([
    ['Re: Your renewal offer', 'offer'],
    ['Re: Your new renewal offer', 'newer'],
  ]);
});

test('the view says how mail and the bank are each doing, and what has been read', async () => {
  const k = await rise();
  await k.caughtUp();
  expect(k.app.view()).toMatchObject({
    mail: {
      address: 'robin.ellery@mailbox.example',
      messages: 1,
      failing: false,
    },
    bank: { payments: 1, failing: false },
  });
  k.door.handle = (req, res) => {
    if (!req.url!.startsWith('/bank')) return false;
    res.writeHead(503).end();
    return true;
  };
  await k.app.sync.now();
  expect(k.app.view()).toMatchObject({
    connected: false,
    mail: { failing: false },
    bank: { failing: true },
  });
});

test('the first read is finished once mail and bank are checked and all of it is read, and it stays finished', async () => {
  const k = await rise();
  await k.caughtUp();
  expect(k.app.view().firstRead).toEqual({
    done: true,
    mail: 1,
    money: 1,
    commitments: 1,
    reading: null,
  });
  await k.app.stop();
  expect((await k.open()).view().firstRead.done).toBe(true);
});

test('a store that already holds all of its mail read counts as finished, as a prepared starting point does', async () => {
  const k = await rise();
  await k.caughtUp();
  k.app.store.db.exec("DELETE FROM cursors WHERE key = 'first read'");
  await k.app.stop();
  expect((await k.open()).view().firstRead.done).toBe(true);
});

test('while the first read goes on, the view counts what is read and names what is being read', async () => {
  let release = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const k = await rise(
    {},
    {
      read: async (i) => {
        await gate;
        return harrow(i.externalId);
      },
    },
  );
  await expect
    .poll(() => k.app.view().firstRead.reading)
    .toBe('Your renewal offer');
  expect(k.app.view().firstRead).toMatchObject({
    done: false,
    mail: 0,
    money: 0,
  });
  release();
  await k.caughtUp();
  expect(k.app.view().firstRead).toMatchObject({
    done: true,
    mail: 1,
    money: 1,
    reading: null,
  });
});

test('an archived commitment leaves the list, stays gone after a restart, and one undo brings it back', async () => {
  const k = await rise();
  await k.caughtUp();
  const { id } = only(k.app);
  k.app.choose(id, { kind: 'archived' });
  expect(k.app.commitments().commitments).toEqual([]);
  expect(k.app.commitments().archived.map((a) => a.company)).toEqual([
    'Harrow Cover',
  ]);
  await k.app.stop();
  const again = await k.open();
  expect(again.commitments().commitments).toEqual([]);
  again.choose(id, { kind: 'undo' });
  expect(again.commitments().commitments.map((c) => c.id)).toEqual([id]);
  expect(again.commitments().archived).toEqual([]);
});
