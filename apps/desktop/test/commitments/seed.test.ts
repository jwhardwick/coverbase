import { expect, test } from 'vitest';
import pattern from '../../../../seed/pattern.json' with { type: 'json' };
import { fullSeed } from '../../../simulator/src/fullSeed.ts';
import { createEngine, pageOf } from '../../../simulator/src/stories/engine.ts';
import { stories } from '../../../simulator/src/stories/index.ts';
import { World } from '../../../simulator/src/world.ts';
import { createApp } from '../../src/core/app.ts';
import type { Choice } from '../../src/core/commitments/actions.ts';
import type { Built, Commitment } from '../../src/core/commitments/build.ts';
import { Unreadable } from '../../src/core/queue.ts';
import { agent, later, setup } from '../kit.ts';
import { build } from './grouping.ts';
import { at, shuffled } from './kit.ts';
import { evidenceOf } from './seedFacts.ts';

function life() {
  const world = new World(fullSeed(), createEngine(stories));
  const choices: Choice[] = [];
  const built = (): Built => {
    const { evidence, payments } = evidenceOf(world);
    return build({
      evidence,
      payments,
      choices,
      same: () => null,
      now: world.now,
      bankSeenTo: world.now,
    });
  };
  return {
    world,
    choices,
    built,
    go: (when: string) =>
      world.apply({ type: 'advance', at: world.now, to: at(when) }),
    press: (company: string, button: string) =>
      world.apply({
        type: 'page',
        at: world.now,
        company,
        button,
        formVersion: pageOf(world, stories, company)!.formVersion,
      }),
    of: (name: RegExp): Commitment => {
      const found = built().commitments.filter((c) => name.test(c.company));
      expect(found.map((c) => c.company)).toHaveLength(1);
      return found[0]!;
    },
  };
}
const types = (c: Commitment) => c.findings.map((f) => f.type);
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = at(`${from} 12:00`); t <= at(`${to} 13:00`); t += 24 * 3600_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

test('the facts written for the seed all pass the real checks', () => {
  const l = life();
  l.go('2026-04-12 22:00');
  expect(evidenceOf(l.world).doubtful).toEqual([]);
});

test('1. all at once, a day at a time and shuffled give the same commitments', () => {
  const once = life();
  once.go('2026-04-12 12:00');
  const daily = life();
  for (const d of days('2026-02-02', '2026-04-12')) daily.go(`${d} 12:00`);
  const want = once.built();
  expect(daily.built()).toEqual(want);
  const { evidence, payments } = evidenceOf(once.world);
  for (let i = 0; i < 20; i++) {
    expect(
      build({
        evidence: shuffled(evidence, i),
        payments: shuffled(payments, i + 50),
        choices: [],
        same: () => null,
        now: once.world.now,
        bankSeenTo: once.world.now,
      }),
    ).toEqual(want);
  }
}, 60_000);

test('2. Marlo: the trial, and each way it ends', () => {
  const l = life();
  l.go('2026-02-24');
  const c = l.of(/Marlo/);
  expect([c.record.state, types(c), c.record.lastDay]).toEqual([
    'confirmed',
    ['trial_ending'],
    {
      safeUntil: at('2026-03-20 11:00'),
      maybeUntil: at('2026-03-21 11:00'),
      now: 'open',
    },
  ]);
  expect(c.actions.map((a) => a.kind)).toEqual(['cancel', 'snooze']);
  const ends = (
    outcome: string,
    then: (l: ReturnType<typeof life>) => void = () => {},
  ) => {
    const x = life();
    x.go('2026-03-18');
    x.world.apply({
      type: 'setting',
      at: x.world.now,
      story: 'trial',
      id: 'outcome',
      option: outcome,
    });
    x.press('marlo', 'cancel');
    then(x);
    x.go('2026-03-24');
    const then_ = x.of(/Marlo/);
    x.go('2026-03-29');
    return [then_.record.state, types(then_), x.of(/Marlo/).record.state];
  };
  expect(ends('cancelled')).toEqual(['expecting_nothing', [], 'closed']);
  expect(ends('charged')).toEqual([
    'expecting_nothing',
    ['charge_after_cancel'],
    'expecting_nothing',
  ]);
  expect(
    ends('silent', (x) =>
      x.choices.push({
        anchors: [x.of(/Marlo/).id],
        at: x.world.now,
        kind: 'stopped',
      }),
    ),
  ).toEqual(['expecting_nothing', [], 'closed']);
});

test('3. Tallowwood: the rise, the last day, the failed card, and the forwarded copy', () => {
  const l = life();
  l.go('2026-03-05 11:00');
  const c = l.of(/Tallowwood/);
  expect(c.findings).toMatchObject([
    {
      type: 'price_rise',
      values: { from: '412.60', to: '495.10', by: '82.50', percent: '20.0' },
    },
  ]);
  expect(c.record.lastDay!.safeUntil).toBe(at('2026-03-27 00:00'));
  expect(c.actions.find((a) => a.kind === 'challenge')).toMatchObject({
    to: 'service@tallowwood.example',
    reference: 'TW-4471902',
  });
  expect(c.reference?.value).toBe('TW-4471902');
  l.go('2026-03-08 20:00');
  const before = l.of(/Tallowwood/);
  l.go('2026-03-08 21:00');
  expect(l.world.mails().some((m) => /^Fwd:/.test(m.subject))).toBe(true);
  expect(l.of(/Tallowwood/)).toEqual(before);
  l.go('2026-03-30');
  const failed = l.of(/Tallowwood/);
  expect([
    failed.record.state,
    types(failed),
    failed.actions.find((a) => a.kind === 'fix'),
  ]).toEqual([
    'overdue',
    ['price_rise', 'overdue_bill'],
    {
      kind: 'fix',
      link: 'https://account.tallowwood.example/policy',
      by: '2026-04-11',
    },
  ]);
  l.press('tallowwood', 'card');
  l.go('2026-04-02');
  expect([l.of(/Tallowwood/).record.state, types(l.of(/Tallowwood/))]).toEqual([
    'expected',
    [],
  ]);
});

test('4. rates: unpaid, the numbers to pay it exactly, and paid when the bank shows it', () => {
  const l = life();
  l.go('2026-02-20');
  const c = l.of(/Council/);
  expect([c.record.state, types(c)]).toEqual(['confirmed', ['unpaid_bill']]);
  expect(c.actions[0]).toEqual({
    kind: 'paid',
    amount: { cents: 32840, currency: 'AUD' },
    date: '2026-02-28',
    items: [c.items.at(-1)],
  });
  expect(
    c.record.details.map(({ label, value }) => ({ label, value })),
  ).toEqual([
    { label: 'BPAY biller code', value: '9900118842' },
    { label: 'BPAY reference', value: '4100 7731 08' },
  ]);
  l.world.apply({ type: 'payBill', at: l.world.now, billId: 'rates-q3' });
  expect(types(l.of(/Council/))).toEqual(['unpaid_bill']);
  l.go('2026-02-24');
  expect([types(l.of(/Council/)), l.of(/Council/).record.onTimeline]).toEqual([
    [],
    false,
  ]);
  const late = life();
  late.go('2026-03-12');
  expect(late.of(/Council/)).toMatchObject({
    findings: [
      {
        type: 'overdue_bill',
        values: { amount: '329.29', date: '2026-02-28' },
      },
    ],
  });
});

test('5. the rest of the seed', () => {
  const l = life();
  l.go('2026-02-20');
  expect(l.of(/Fernlink/).findings).toMatchObject([
    {
      type: 'discount_ending',
      values: { date: '2026-02-28', from: '69.00', to: '79.00' },
    },
  ]);
  l.go('2026-03-03 10:00');
  expect(l.of(/Quillon/).record.state).toBe('closed');
  const quiet = life();
  for (const d of days('2026-02-02', '2026-04-12')) {
    quiet.go(`${d} 23:00`);
    const now = quiet.built().commitments;
    for (const c of now.filter((x) =>
      /Brightgrid|Framewell|Kelpie|TrailPing|Pebble|Waveform|Ironbark|Home Loan/.test(
        x.company,
      ),
    ))
      expect([d, c.company, types(c)]).toEqual([d, c.company, []]);
  }
  expect(JSON.stringify(quiet.built())).not.toMatch(/recommend|worth|should/i);
}, 60_000);

test('6. no shop or café becomes a commitment', () => {
  const l = life();
  const kept = new Set(['home-loan', 'mobile', 'music', 'gym']);
  const shops = new Set(
    pattern.categories
      .filter((c) => !kept.has(c.name))
      .flatMap((c) => c.merchants),
  );
  for (const d of days('2026-02-02', '2026-04-12').filter(
    (_, i) => i % 7 === 0,
  )) {
    l.go(`${d} 12:00`);
    expect(l.built().commitments.filter((c) => shops.has(c.company))).toEqual(
      [],
    );
  }
  expect(
    l
      .built()
      .commitments.map((c) => c.company)
      .sort(),
  ).toEqual([
    'Alder Street Owners',
    'Brightgrid Energy',
    'Fernlink',
    'Framewell',
    'Ironbark Climbing',
    'Kelpie Energy',
    'Marlo Office',
    'Northbank City Council',
    'Northbank Home Loan',
    'Pebble Mobile',
    'Quillon',
    'Tallowwood Insurance',
    'TrailPing',
    'Waveform Music',
  ]);
}, 60_000);

test('8. an invoice nobody can read needs a look', async () => {
  const k = await setup({
    ...fullSeed(),
    start: at('2026-02-21'),
    history: fullSeed()
      .history.filter(
        (h) => h.kind === 'mail' && /ridgeplumbing/.test(h.mail.from),
      )
      .concat(
        fullSeed().scheduled.flatMap((s) =>
          s.effect.kind === 'mail' && /ridgeplumbing/.test(s.effect.mail.from)
            ? [s.effect]
            : [],
        ),
      ),
    scheduled: [],
    stories: [],
  });
  k.store.close();
  const app = createApp(k.config, {
    clock: k.appClock,
    reader: {
      read: async () => {
        throw new Unreadable('faint');
      },
    },
    chat: agent,
    notify: () => {},
  });
  later(() => app.stop());
  await app.start();
  await expect
    .poll(() => app.commitments().needsLook.map((n) => n.why), {
      timeout: 4000,
    })
    .toEqual(['unreadable']);
});
