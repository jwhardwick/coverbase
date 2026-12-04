import { expect, test } from 'vitest';
import type { Group } from '../../src/core/commitments/group.ts';
import { recordOf } from '../../src/core/commitments/record.ts';
import { at, fact, item, monthly, pay, usd } from './kit.ts';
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

const on = (
  g: Group,
  when: string,
  stopped: number | null = null,
  bank = at(when),
) => recordOf(g, stopped, at(when), bank);
const brief = (g: Group, when: string, stopped: number | null = null) => {
  const r = on(g, when, stopped);
  return [r.state, r.next?.date ?? null, r.next?.amount?.cents ?? null];
};

test('Marlo: the last day is read in the zone the mail names', () => {
  expect(on(marlo.group(), '2026-03-19').lastDay).toEqual({
    safeUntil: at('2026-03-20 11:00'),
    maybeUntil: at('2026-03-21 11:00'),
    now: 'open',
  });
  expect(
    ['2026-03-20 11:00', '2026-03-21 11:00'].map(
      (t) => on(marlo.group(), t).lastDay!.now,
    ),
  ).toEqual(['maybe_late', 'too_late']);
  expect(brief(marlo.group(), '2026-02-24')).toEqual([
    'confirmed',
    '2026-03-22',
    16900,
  ]);
});

test('Tallowwood: before the offer it is expected, after it is confirmed, and it is to be stopped by the end of the day before', () => {
  const r = on(tallowwood.group(), '2026-03-06');
  expect(r).toMatchObject({
    state: 'confirmed',
    next: { date: '2026-03-27', amount: { cents: 49510 } },
    paidBy: { value: 'automatic' },
    stop: { value: 'https://account.tallowwood.example/policy' },
  });
  expect(r.lastDay).toMatchObject({
    safeUntil: at('2026-03-27 00:00'),
    now: 'open',
  });
  expect(r.next!.from).toContainEqual({
    itemId: 'offer',
    quote: 'amount_due $495.10',
  });
  const before = groupOf(
    'T',
    [
      item('last', '2025-03-05', null, 'renewal', [
        fact('every', '1 year'),
        fact('amount_due', '$412.60'),
        fact('due_date', '2025-03-27'),
      ]),
    ],
    [tallowwood.lastYear],
  );
  expect(brief(before, '2026-03-01')).toEqual([
    'expected',
    '2026-03-27',
    41260,
  ]);
});

test('Tallowwood: the date alone takes five days to be overdue; a failed payment takes none', () => {
  expect(
    ['2026-03-31', '2026-04-01'].map((t) => on(tallowwood.group(), t).state),
  ).toEqual(['confirmed', 'overdue']);
  expect(
    brief(
      tallowwood.group(tallowwood.offer, tallowwood.problem),
      '2026-03-29 10:00',
    ),
  ).toEqual(['overdue', '2026-03-27', 49510]);
});

test('Fernlink: the offer ends with the payment on 28 February', () => {
  const r = on(fernlink.group(), '2026-02-20');
  expect(r).toMatchObject({
    state: 'expected',
    next: { date: '2026-02-28', amount: { cents: 7900 } },
    offer: { endsOn: '2026-02-28', from: { cents: 6900 }, to: { cents: 7900 } },
  });
  expect(r.next!.from).toEqual(
    expect.arrayContaining([
      { paymentId: 'pay:Fernlink:2026-01-28' },
      expect.objectContaining({ quote: 'joining_offer 6 months' }),
    ]),
  );
  expect(
    brief(
      fernlink.group([
        ...fernlink.items(),
        fernlink.soon('2026-02-26', '2026-02-28'),
      ]),
      '2026-02-27',
    ),
  ).toEqual(['expected', '2026-02-28', 7900]);
});

test('Fernlink: once it has ended the offer is over, however often it is repeated', () => {
  const paid = pay('Fernlink', '2026-02-28', '79.00');
  const g = fernlink.group(
    [
      ...fernlink.items(),
      fernlink.soon('2026-02-26', '2026-02-28'),
      fernlink.renewed('2026-02-28', '$79.00'),
    ],
    [paid],
  );
  expect(on(g, '2026-03-01')).toMatchObject({
    offer: null,
    state: 'expected',
    next: { date: '2026-03-28', amount: { cents: 7900 } },
  });
});

test('Fernlink: money off given later lasts from the next payment', () => {
  const g = fernlink.group(
    [...fernlink.items(), fernlink.kept],
    [pay('Fernlink', '2026-02-28', '79.00')],
  );
  expect(on(g, '2026-03-06')).toMatchObject({
    next: { date: '2026-03-28', amount: { cents: 7400 } },
    offer: { endsOn: '2026-09-28', from: { cents: 7400 }, to: { cents: 7900 } },
  });
  const soon = fernlink.group(
    [
      ...fernlink.items(),
      fernlink.kept,
      fernlink.soon('2026-03-26', '2026-03-28'),
    ],
    [pay('Fernlink', '2026-02-28', '79.00')],
  );
  expect(on(soon, '2026-03-27')).toMatchObject({
    next: { date: '2026-03-28', amount: { cents: 7400 } },
    offer: { endsOn: '2026-09-28', to: { cents: 7900 } },
  });
});

test('rates: to be paid by hand, and overdue the day after', () => {
  expect(on(rates.group(), '2026-02-20')).toMatchObject({
    state: 'confirmed',
    paidBy: { value: 'by_hand' },
    lastDay: null,
    onTimeline: true,
  });
  expect(
    ['2026-02-28 23:00', '2026-03-01 00:00', '2026-03-02'].map(
      (t) => brief(rates.group(), t)[0],
    ),
  ).toEqual(['confirmed', 'overdue', 'overdue']);
  expect(
    brief(rates.group([rates.notice, rates.reminder]), '2026-03-12'),
  ).toEqual(['overdue', '2026-02-28', 32929]);
  expect(
    on(rates.group([rates.notice], [rates.paid('2026-02-26')]), '2026-02-27'),
  ).toMatchObject({ state: 'expected', onTimeline: false });
  expect(on(rates.group(), '2026-02-20').details.map((d) => d.value)).toEqual([
    '9900118842',
    '4100 7731 08',
  ]);
});

test('what a company gives first as payment details stays', () => {
  const other = item('other', '2026-02-10', null, 'bill', [
    fact('payment_details', '1111122222', { label: 'BPAY Biller Code' }),
  ]);
  expect(
    on(rates.group([rates.notice, other]), '2026-02-20').details.map(
      (d) => d.value,
    ),
  ).toEqual(['9900118842', '4100 7731 08']);
});

test('Brightgrid: the final bill is owed, then nothing is expected, then it closes', () => {
  expect(brief(brightgrid.group(false, false), '2026-02-01')).toEqual([
    'expecting_nothing',
    '2026-02-24',
    null,
  ]);
  expect(brief(brightgrid.group(true, false), '2026-02-10')).toEqual([
    'confirmed',
    '2026-02-24',
    8415,
  ]);
  expect(brief(brightgrid.group(true, true), '2026-02-25')).toEqual([
    'expecting_nothing',
    '2026-03-24',
    null,
  ]);
  expect(brief(brightgrid.group(true, true), '2026-03-29')[0]).toBe(
    'expecting_nothing',
  );
  expect(brief(brightgrid.group(true, true), '2026-03-30')[0]).toBe('closed');
  expect(
    on(brightgrid.group(true, true), '2026-03-01').stopped!.charges,
  ).toEqual([]);
});

test('Quillon closes when it says it will not renew, as no charge was ever dated', () => {
  expect(brief(quillon.group(), '2026-03-03 10:00')[0]).toBe('closed');
});

test('Marlo: each way it can end', () => {
  const confirmed = marlo.group([marlo.welcome, marlo.cancelled]);
  expect(on(confirmed, '2026-03-20')).toMatchObject({
    state: 'expecting_nothing',
    next: { date: '2026-03-22', amount: null },
    stopped: { confirmed: true, endsOn: '2026-03-22' },
    lastDay: null,
  });
  expect(brief(confirmed, '2026-03-28 12:00')[0]).toBe('closed');
  const charged = marlo.group(
    [marlo.welcome, marlo.cancelled, marlo.receipt],
    [marlo.charge],
  );
  expect(on(charged, '2026-03-24')).toMatchObject({
    stopped: { charges: [marlo.charge.id] },
    onTimeline: true,
  });
  const silent = on(marlo.group(), '2026-03-20', at('2026-03-19'));
  expect(silent).toMatchObject({
    state: 'expecting_nothing',
    next: { date: '2026-03-22' },
    stopped: { confirmed: false },
  });
  expect([
    brief(marlo.group(), '2026-03-27', at('2026-03-19'))[0],
    brief(marlo.group(), '2026-03-28 12:00', at('2026-03-19'))[0],
  ]).toEqual(['expecting_nothing', 'closed']);
});

test('a service made active again is not stopped; one only paused is not either', () => {
  const g = groupOf(
    'X',
    [
      item('a', '2026-01-05', null, 'cancellation', [fact('cancelled')]),
      item('b', '2026-01-09', null, 'subscription', [fact('resumed')]),
    ],
    monthly('X', ['2025-10', '2025-11', '2025-12', '2026-01'], '04', '10.00'),
  );
  expect(on(g, '2026-01-20')).toMatchObject({
    stopped: null,
    state: 'expected',
  });
  expect(on(trailping.group(), '2026-02-01')).toMatchObject({
    stopped: null,
    state: 'expected',
    next: { date: '2026-02-15' },
    warning: { value: 'It will not send SOS until you resume' },
  });
});

test('money a company takes by itself is not doubted for a while, and something long gone is closed', () => {
  const paidUntil = (months: string[]) =>
    groupOf('Gym', [], monthly('Gym', months, '20', '30.00'));
  const last = ['2025-11', '2025-12', '2026-01'];
  expect(brief(paidUntil(last), '2026-02-24')).toEqual([
    'expected',
    '2026-02-20',
    3000,
  ]);
  expect(brief(paidUntil(last), '2026-03-03')[0]).toBe('overdue');
  expect(brief(paidUntil(last), '2026-03-31')[0]).toBe('closed');
  expect(
    brief(paidUntil(['2024-11', '2024-12', '2025-01']), '2026-02-01')[0],
  ).toBe('closed');
  expect(
    on(paidUntil(['2024-11', '2024-12', '2025-01']), '2026-02-01').onTimeline,
  ).toBe(false);
});

test('nothing is overdue past the last check of the bank', () => {
  expect(
    recordOf(rates.group(), null, at('2026-06-01'), at('2026-02-27')).state,
  ).toBe('confirmed');
  expect(recordOf(rates.group(), null, at('2026-06-01'), 0).state).toBe(
    'confirmed',
  );
});

test('an automatic bill never seen in the bank stops counting; one to pay by hand does not', () => {
  const b = (by: string) =>
    groupOf(
      'X',
      [
        item('b', '2026-01-05', null, 'bill', [
          fact('amount_due', '$50.00'),
          fact('due_date', '2026-01-20'),
          fact('paid_by', by),
        ]),
      ],
      [],
    );
  expect([
    brief(b('automatic'), '2026-02-19')[0],
    brief(b('automatic'), '2026-02-21')[0],
  ]).toEqual(['overdue', 'closed']);
  expect(brief(b('by_hand'), '2026-04-21')[0]).toBe('overdue');
});

test('a bill from before the bank history begins is not owed', () => {
  const g = groupOf(
    'X',
    [
      item('b', '2023-01-05', null, 'bill', [
        fact('amount_due', '$50.00'),
        fact('due_date', '2023-01-20'),
      ]),
    ],
    monthly('X', ['2025-11', '2025-12', '2026-01'], '20', '50.00'),
  );
  expect(brief(g, '2026-02-01')).toEqual(['expected', '2026-02-20', 5000]);
});

test('how it is paid: said, or a card on the payments, or not known', () => {
  const loan = groupOf(
    'Home loan',
    [],
    monthly('Home loan', ['2025-11', '2025-12', '2026-01'], '12', '2140.00'),
  );
  expect(on(loan, '2026-02-01').paidBy).toEqual({
    value: 'automatic',
    from: [{ paymentId: 'pay:Home loan:2026-01-12' }],
  });
  const cash = groupOf(
    'Rent',
    [],
    monthly('Rent', ['2025-11', '2025-12', '2026-01'], '12', '900.00', {
      cardSuffix: null,
    }),
  );
  expect(on(cash, '2026-02-01')).toMatchObject({
    paidBy: null,
    state: 'expected',
  });
});

test('a price that begins later is expected from then', () => {
  const g = groupOf(
    'X',
    [
      item('p', '2026-02-01', null, 'price_change', [
        fact('price', '$15.99'),
        fact('price_from', '2026-03-01'),
      ]),
    ],
    monthly('X', ['2025-11', '2025-12', '2026-01', '2026-02'], '14', '13.99'),
  );
  expect([
    brief(g, '2026-02-20')[2],
    on(g, '2026-02-20').next!.from[0],
  ]).toEqual([1599, { itemId: 'p', quote: 'price $15.99' }]);
});

test('an amount in another currency is expected in that currency', () => {
  const g = groupOf(
    'F',
    [],
    [
      pay('F', '2025-12-26', '29.00', usd('20')),
      pay('F', '2026-01-26', '30.87', usd('20')),
      pay('F', '2026-02-26', '31.42', usd('20')),
    ],
  );
  expect(on(g, '2026-03-01').next).toMatchObject({
    date: '2026-03-26',
    amount: { cents: 2000, currency: 'USD' },
  });
});

test('only what is near, or late, is on the timeline', () => {
  expect(
    ['2026-02-22', '2026-02-23', '2026-03-29'].map(
      (t) => on(tallowwood.group(), t).onTimeline,
    ),
  ).toEqual([false, true, true]);
  expect(
    on(
      groupOf(
        'Gym',
        [],
        monthly('Gym', ['2025-11', '2025-12', '2026-01'], '20', '30.00'),
      ),
      '2026-02-01',
    ).onTimeline,
  ).toBe(true);
});

test('an offer for joining is not worked out when the bank history may not reach back to joining', () => {
  const since = fernlink.past[0]!.createdAt - 3 * 24 * 3600_000;
  expect(
    recordOf(fernlink.group(), null, at('2026-02-20'), at('2026-02-20'), since),
  ).toMatchObject({ offer: null, next: { amount: { cents: 6900 } } });
});

const plumber = 'Ridge Plumbing <a@ridgeplumbing.example>';
const byHand = (
  id: string,
  when: string,
  amount: string,
  due: string,
  more: ReturnType<typeof fact>[] = [],
  kind = 'bill',
) =>
  item(id, when, plumber, kind, [
    fact('amount_due', amount),
    fact('due_date', due),
    ...more,
  ]);

test('an unpaid bill is not forgotten because a later one was paid', () => {
  const g = groupOf(
    'Ridge',
    [
      byHand('a', '2026-01-10', '$2,145.00', '2026-02-01'),
      byHand('b', '2026-02-20', '$90.00', '2026-03-10'),
    ],
    [pay('Ridge', '2026-03-04', '90.00', { cardSuffix: null })],
  );
  expect(
    recordOf(g, null, at('2026-03-10'), at('2026-03-10'), at('2024-01-01')),
  ).toMatchObject({
    state: 'overdue',
    next: { date: '2026-02-01', amount: { cents: 214500 } },
  });
  expect(
    recordOf(g, null, at('2026-03-20'), at('2026-03-20'), at('2026-03-01'))
      .state,
  ).toBe('closed');
});

test('cancelling does not wipe out what is already owed', () => {
  const owed = byHand('a', '2026-01-10', '$60.00', '2026-02-01');
  const left = item('left', '2026-02-05', plumber, 'cancellation', [
    fact('cancelled'),
  ]);
  expect(brief(groupOf('R', [owed, left], []), '2026-02-08')).toEqual([
    'overdue',
    '2026-02-01',
    6000,
  ]);
  expect(
    brief(groupOf('R', [owed], []), '2026-02-08', at('2026-02-05')),
  ).toEqual(['overdue', '2026-02-01', 6000]);
  expect(
    on(
      groupOf(
        'R',
        [owed, left],
        [pay('R', '2026-02-06', '60.00', { cardSuffix: null })],
      ),
      '2026-02-08',
    ).stopped!.charges,
  ).toEqual([]);
  expect(
    brief(
      groupOf(
        'R',
        [left, byHand('final', '2026-02-10', '$41.15', '2026-02-24')],
        [],
      ),
      '2026-02-12',
    ),
  ).toEqual(['confirmed', '2026-02-24', 4115]);
  const offer = byHand(
    'offer',
    '2026-01-10',
    '$500.00',
    '2026-03-01',
    [],
    'renewal',
  );
  expect(brief(groupOf('R', [offer, left], []), '2026-02-12')[0]).toBe(
    'expecting_nothing',
  );
});

test('every unpaid bill is owed, not only the first', () => {
  const g = groupOf(
    'C',
    [
      byHand('q3', '2025-10-22', '$328.40', '2025-11-30', [
        fact('paid_by', 'by_hand'),
      ]),
      byHand('q4', '2026-01-22', '$328.40', '2026-02-28', [
        fact('paid_by', 'by_hand'),
      ]),
    ],
    [],
  );
  expect(on(g, '2026-02-20').owed.map((c) => c.date)).toEqual([
    '2025-11-30',
    '2026-02-28',
  ]);
});

test('a new trial or plan after cancelling is not cancelled', () => {
  const left = item(
    'left',
    '2025-06-01',
    'Marlo Office <support@marlo.example>',
    'cancellation',
    [fact('cancelled')],
  );
  expect(on(marlo.group([left, marlo.welcome]), '2026-02-24')).toMatchObject({
    stopped: null,
    state: 'confirmed',
    next: { amount: { cents: 16900 } },
  });
  expect(on(marlo.group(), '2026-02-24', at('2025-06-01'))).toMatchObject({
    stopped: null,
    state: 'confirmed',
  });
  const back = item('back', '2025-09-01', null, 'subscription', [
    fact('price', '$30.00'),
    fact('every', 'monthly'),
  ]);
  expect(
    on(
      groupOf(
        'G',
        [left, back],
        monthly(
          'G',
          ['2025-09', '2025-10', '2025-11', '2025-12', '2026-01'],
          '20',
          '30.00',
        ),
      ),
      '2026-02-01',
    ).stopped,
  ).toBeNull();
});

test('a charge before the end that was given is ordinary, and so is buying something else', () => {
  const left = (ends?: string) =>
    item('left', '2026-02-10', null, 'cancellation', [
      fact('cancelled'),
      ...(ends ? [fact('ends_on', ends)] : []),
    ]);
  const past = monthly('G', ['2025-11', '2025-12', '2026-01'], '20', '30.00');
  const charges = (ends: string | undefined, p: ReturnType<typeof pay>) =>
    on(groupOf('G', [left(ends)], [...past, p]), '2026-02-25').stopped!.charges
      .length;
  expect([
    charges('2026-03-31', pay('G', '2026-02-20', '30.00')),
    charges(undefined, pay('G', '2026-02-20', '30.00')),
    charges(undefined, pay('G', '2026-02-20', '141.00')),
    charges(undefined, pay('G', '2026-02-20', '33.00')),
  ]).toEqual([0, 1, 0, 1]);
});

test('irregular payments give nothing to expect', () => {
  const g = groupOf(
    'P',
    [byHand('old', '2025-05-20', '$90.00', '2025-06-01')],
    [
      pay('P', '2025-06-01', '90'),
      pay('P', '2025-07-20', '480'),
      pay('P', '2026-01-18', '214.50'),
    ],
  );
  expect(brief(g, '2026-02-01')).toEqual(['closed', null, null]);
});

test('a bill nobody said to pay by hand stops counting after half a year', () => {
  const g = (by?: string) =>
    groupOf(
      'X',
      [
        byHand(
          'a',
          '2025-02-01',
          '$50.00',
          '2025-02-20',
          by ? [fact('paid_by', by)] : [],
        ),
      ],
      [],
    );
  expect([
    brief(g(), '2025-08-01')[0],
    brief(g(), '2026-02-20')[0],
    brief(g('by_hand'), '2026-02-20')[0],
  ]).toEqual(['overdue', 'closed', 'overdue']);
});

test('a trial that does not say how it is paid still has a last day to stop', () => {
  const unsaid = {
    ...marlo.welcome,
    facts: marlo.welcome.facts.filter((f) => f.kind !== 'paid_by'),
  };
  expect(on(marlo.group([unsaid]), '2026-03-19')).toMatchObject({
    paidBy: null,
    lastDay: { safeUntil: at('2026-03-20 11:00') },
  });
});

test('the same payment detail under another label is the same detail', () => {
  const other = item('other', '2026-02-10', null, 'bill', [
    fact('payment_details', '1111122222', { label: 'Biller Code' }),
    fact('payment_details', '4100773108', { label: 'Ref' }),
  ]);
  expect(
    on(rates.group([rates.notice, other]), '2026-02-20').details.map(
      (d) => d.value,
    ),
  ).toEqual(['9900118842', '4100 7731 08']);
});

test('numbers to pay with, from a sender unlike a company already being paid, are left out', () => {
  const details = [
    fact('company', 'Northbank City Council'),
    fact('payment_details', '1111122222', { label: 'Biller code' }),
  ];
  const posing = item(
    'bad',
    '2026-02-10',
    'Northbank City Council <pay@nb-rates.example>',
    'bill',
    [fact('amount_due', '$328.40'), fact('due_date', '2026-02-28'), ...details],
  );
  expect(
    on(groupOf('Northbank City Council', [posing], rates.past), '2026-02-20'),
  ).toMatchObject({ details: [], unproven: ['bad'], state: 'confirmed' });
  expect(
    on(
      groupOf(
        'Northbank City Council',
        [{ ...posing, from: 'Council <a@northbank.example>' }],
        rates.past,
      ),
      '2026-02-20',
    ),
  ).toMatchObject({ details: [{}], unproven: [] });
  expect(
    on(groupOf('Northbank City Council', [posing], []), '2026-02-20'),
  ).toMatchObject({ details: [{}], unproven: [] });
});

test('a price change with no date is for the next payment', () => {
  const g = groupOf(
    'X',
    [
      item('p', '2026-02-20', null, 'price_change', [
        fact('price', '$15.99'),
        fact('every', 'monthly'),
      ]),
    ],
    monthly('X', ['2025-12', '2026-01', '2026-02'], '14', '13.99'),
  );
  expect(brief(g, '2026-02-22')).toEqual(['expected', '2026-03-14', 1599]);
});

test('a renewal that was never taken is not owed once the policy is cancelled; a bill for what was used is', () => {
  const lapsed = item(
    'lapsed',
    '2026-04-12',
    'Tallowwood Insurance <service@tallowwood.example>',
    'cancellation',
    [fact('cancelled')],
  );
  expect(
    on(
      tallowwood.group(tallowwood.offer, tallowwood.problem, lapsed),
      '2026-04-13',
    ),
  ).toMatchObject({ owed: [], state: 'expecting_nothing' });
  const used = groupOf(
    'E',
    [
      byHand('e', '2026-03-01', '$60.00', '2026-03-20', [
        fact('paid_by', 'automatic'),
      ]),
      item('left', '2026-03-28', plumber, 'cancellation', [fact('cancelled')]),
    ],
    [],
  );
  expect(brief(used, '2026-03-30')).toEqual(['overdue', '2026-03-20', 6000]);
});

const levy = item(
  'levy',
  '2026-02-18',
  'Alder Street Owners <a@alderowners.example>',
  'bill',
  [fact('amount_due', '$640.00'), fact('due_date', '2026-03-20')],
);
const levies = (...payments: ReturnType<typeof pay>[]) =>
  groupOf('Alder Street Owners', [levy], payments);

test('a bill that was paid is remembered for a week, with the payment that shows it', () => {
  expect(on(levies(), '2026-03-26')).toMatchObject({
    state: 'overdue',
    paid: null,
  });
  const paid = pay('Alder Street Owners', '2026-03-26', '640.00', {
    cardSuffix: null,
  });
  expect(on(levies(paid), '2026-03-26 10:00')).toMatchObject({
    state: 'closed',
    onTimeline: false,
    paid: {
      date: '2026-03-20',
      amount: { cents: 64000, currency: 'AUD' },
      at: paid.createdAt,
      from: [
        { paymentId: paid.id },
        { itemId: 'levy', quote: 'amount_due $640.00' },
      ],
    },
  });
  expect(
    ['2026-04-02', '2026-04-03'].map((t) => on(levies(paid), t).paid !== null),
  ).toEqual([true, false]);
});

test('a bill paid early is remembered until the day it was due', () => {
  const g = levies(
    pay('Alder Street Owners', '2026-02-20', '640.00', { cardSuffix: null }),
  );
  expect(
    ['2026-03-20', '2026-03-21'].map((t) => on(g, t).paid !== null),
  ).toEqual([true, false]);
});

test('what is remembered as paid was asked for first, and was not stopped', () => {
  expect(
    on(levies(pay('Alder Street Owners', '2026-02-10', '640.00')), '2026-02-19')
      .paid,
  ).toBe(null);
  const paid = rates.paid('2026-02-26');
  expect(
    on(rates.group([rates.notice], [paid]), '2026-02-27').paid,
  ).toMatchObject({ date: '2026-02-28', amount: { cents: 32840 } });
  expect(on(brightgrid.group(true, true), '2026-02-25').paid).toBe(null);
});

const mark = { date: '2026-02-28', items: ['notice'], at: at('2026-03-01') };
const marked = (g: Group, when: string, marks = [mark]) =>
  recordOf(g, null, at(when), at(when), 0, marks);

test('marked paid is no longer owed, and stays in view for 7 days', () => {
  expect(marked(rates.group(), '2026-03-02')).toMatchObject({
    owed: [],
    charge: null,
    state: 'confirmed',
    onTimeline: true,
    marked: { date: '2026-02-28', disputed: false },
    next: { date: '2026-02-28', amount: { cents: 32840 } },
  });
  expect(marked(rates.group(), '2026-03-09')).toMatchObject({
    owed: [],
    marked: null,
  });
});

test('what was marked paid is not expected again', () => {
  expect(marked(rates.group(), '2026-03-09').next!.date > '2026-05-01').toBe(
    true,
  );
  const past = ['2025-12-04', '2026-01-04', '2026-02-04'].map((d) =>
    pay('H', d, '20.00', { cardSuffix: null }),
  );
  const g = groupOf('H', [], past);
  expect(marked(g, '2026-03-12', [])).toMatchObject({
    state: 'overdue',
    next: { date: '2026-03-04' },
  });
  const m = { date: '2026-03-04', items: [], at: at('2026-03-12') };
  expect(marked(g, '2026-03-13', [m])).toMatchObject({
    state: 'confirmed',
    next: { date: '2026-03-04' },
    marked: { date: '2026-03-04' },
  });
  expect(marked(g, '2026-03-20', [m])).toMatchObject({
    state: 'expected',
    next: { date: '2026-04-04' },
    marked: null,
  });
});

test('the bank showing it takes over from a mark', () => {
  expect(
    marked(
      rates.group([rates.notice], [rates.paid('2026-03-03')]),
      '2026-03-04',
    ),
  ).toMatchObject({ marked: null, paid: { date: '2026-02-28' } });
});

test('a reminder after a mark brings it back, with what it now asks for', () => {
  const r = marked(rates.group([rates.notice, rates.reminder]), '2026-03-12');
  expect([r.owed.length, r.next!.amount!.cents, r.marked, r.state]).toEqual([
    1,
    32929,
    { date: '2026-02-28', at: mark.at, disputed: true },
    'overdue',
  ]);
  const again = {
    ...mark,
    items: ['notice', 'reminder'],
    at: at('2026-03-12'),
  };
  expect(
    marked(rates.group([rates.notice, rates.reminder]), '2026-03-13', [
      mark,
      again,
    ]),
  ).toMatchObject({ owed: [], marked: { disputed: false } });
});

test('a later bill is asked about as usual, and the one marked stays in view until it is near', () => {
  const q4 = item('q4', '2026-03-03', null, 'bill', [
    fact('amount_due', '$328.40'),
    fact('due_date', '2026-05-31'),
    fact('paid_by', 'by_hand'),
  ]);
  expect(
    marked(rates.group([rates.notice, q4]), '2026-05-20').owed.map(
      (c) => c.date,
    ),
  ).toEqual(['2026-05-31']);
  expect(marked(rates.group([rates.notice, q4]), '2026-03-04')).toMatchObject({
    next: { date: '2026-02-28' },
    marked: { disputed: false },
    owed: [{ date: '2026-05-31' }],
  });
});

test('a mark is for its own bill, though another is due the same week', () => {
  const two = groupOf(
    'C',
    ['a', 'b'].map((id, i) =>
      byHand(id, '2026-02-01', '$20.00', `2026-02-2${i}`, [
        fact('reference', id, { label: 'invoice' }),
      ]),
    ),
    [],
  );
  const r = marked(two, '2026-02-18', [
    { date: '2026-02-20', items: ['a'], at: at('2026-02-17') },
  ]);
  expect(r.owed.map((c) => c.date)).toEqual(['2026-02-21']);
});

test('a charge it was too late to stop is not one taken after cancelling, and the one after is', () => {
  const past = monthly('Gym', ['2025-10', '2025-11', '2025-12'], '10', '20.00');
  const by = { at: at('2026-01-03'), after: '2026-01-10' };
  const rec = (payments: ReturnType<typeof pay>[], when: string) =>
    recordOf(
      groupOf('Gym', [], [...past, ...payments]),
      by,
      at(when),
      at(when),
    );
  const [jan, feb] = [
    pay('Gym', '2026-01-10', '20.00'),
    pay('Gym', '2026-02-10', '20.00'),
  ];
  expect(rec([], '2026-01-05')).toMatchObject({
    state: 'expecting_nothing',
    next: { date: '2026-02-10' },
    stopped: { after: '2026-01-10', charges: [] },
  });
  expect(rec([jan], '2026-01-12').stopped!.charges).toEqual([]);
  expect(rec([jan, feb], '2026-02-12').stopped!.charges).toEqual([feb.id]);
  const bill = item('b', '2026-01-01', 'Gym <a@gym.example>', 'bill', [
    fact('amount_due', '$20.00'),
    fact('due_date', '2026-01-10'),
    fact('paid_by', 'automatic'),
  ]);
  expect(
    recordOf(
      groupOf('Gym', [bill], [...past, jan]),
      by,
      at('2026-01-12'),
      at('2026-01-12'),
    ).stopped!.charges,
  ).toEqual([]);
  expect(
    recordOf(
      groupOf('Gym', [bill], past),
      by,
      at('2026-01-20'),
      at('2026-01-20'),
    ).state,
  ).toBe('expecting_nothing');
});

test('a paper copy of a bill added after it was marked paid disputes nothing', () => {
  const pdf = {
    ...rates.notice,
    itemId: 'pdf',
    from: null,
    at: at('2026-03-02'),
  };
  expect(marked(rates.group([rates.notice, pdf]), '2026-03-03')).toMatchObject({
    owed: [],
    marked: { disputed: false },
  });
});
