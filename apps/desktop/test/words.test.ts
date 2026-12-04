import { expect, test } from 'vitest';
import type { Challenge } from '../src/core/commitments/actions.ts';
import type { Commitment } from '../src/core/commitments/build.ts';
import type { View } from '../src/core/view.ts';
import { firstRead, fresh } from '../src/present/copy.ts';
import { comesBack, snoozedTo } from '../src/present/format.ts';
import { letterFor } from '../src/present/letters.ts';
import { statusOf } from '../src/present/status.ts';
import { at } from './commitments/kit.ts';

const c = {
  company: 'Marlo Office',
  record: { next: { date: '2026-03-27' } },
} as Commitment;
const aud = (cents: number) => ({ cents, currency: 'AUD' });
const letter = (a: object, reference: string | null = 'MO-5') =>
  letterFor(c, {
    kind: 'challenge',
    to: 'x@x.example',
    reference,
    ...a,
  } as Challenge);

test('a price rise asks for a better price', () =>
  expect(letter({ why: 'price', from: aud(41260), price: aud(49510) })).toBe(
    'Hi Marlo Office,\n\nMy Marlo Office renewal for MO-5 has gone from $412.60 to $495.10, up 20.0%. Could you review it and offer a better price before it renews on 27 March?\n\nThanks,',
  ));

test('charged after cancelling asks for it back, and not for a better price', () =>
  expect(
    letter({
      why: 'charged',
      amount: aud(16900),
      on: '2026-03-23',
      cancelledOn: '2026-03-19',
    }),
  ).toBe(
    'Hi Marlo Office,\n\nI cancelled my Marlo Office account (MO-5) on 19 Mar 2026, but was charged $169.00 on 23 Mar 2026.\n\nPlease refund it and confirm that the account is cancelled.\n\nThanks,',
  ));

test('two amounts ask which is right', () =>
  expect(letter({ why: 'conflict', a: aud(2000), b: aud(2500) })).toBe(
    'Hi Marlo Office,\n\nYour latest bill for my Marlo Office account (MO-5) gives two answers, $20.00 and $25.00.\n\nWhich one is right?\n\nThanks,',
  ));

test('an invoice asks what it is for', () => {
  expect(letter({ why: 'invoice', amount: aud(64000) }, null)).toBe(
    'Hi Marlo Office,\n\nI have received your bill for $640.00.\n\nCan you tell me what it is for?\n\nThanks,',
  );
  expect(letter({ why: 'invoice', amount: null })).toBe(
    'Hi Marlo Office,\n\nI have received your bill (MO-5).\n\nCan you tell me what it is for?\n\nThanks,',
  );
});

test('a price rise with nothing to compare says what it is now', () =>
  expect(letter({ why: 'price', from: null, price: aud(49510) }, null)).toBe(
    'Hi Marlo Office,\n\nMy Marlo Office renewal is now $495.10. Could you review it and offer a better price before it renews on 27 March?\n\nThanks,',
  ));

test('when a snooze ends is said with a year only when it is not this one', () => {
  const now = at('2026-03-05');
  expect([
    comesBack('2026-04-05', now),
    comesBack('2027-03-05', now),
    comesBack(null, now),
  ]).toEqual([
    'back Sun 5 Apr',
    'back 5 Mar 2027',
    'only if something happens',
  ]);
  expect([snoozedTo('2026-04-05', now), snoozedTo(null, now)]).toEqual([
    'snoozed to Sun 5 Apr',
    'snoozed until it changes',
  ]);
});

const view = (
  over: Partial<View> = {},
  mail: Partial<View['mail']> = {},
  bank: Partial<View['bank']> = {},
): View => ({
  time: at('2026-03-06 10:00'),
  connected: true,
  lastChecked: at('2026-03-06 09:30'),
  modelReachable: true,
  progress: null,
  mail: {
    address: null,
    messages: 0,
    lastChecked: at('2026-03-06 09:30'),
    failing: false,
    ...mail,
  },
  bank: {
    payments: 0,
    lastChecked: at('2026-03-06 09:00'),
    failing: false,
    ...bank,
  },
  firstRead: { done: true, mail: 0, money: 0, commitments: 0, reading: null },
  signer: null,
  ...over,
});
const status = (v: View | null) => {
  const { tone, text, detail, progress } = statusOf(
    v,
    14,
    at('2026-03-06 10:00'),
  );
  return [tone, text, detail?.replace(/\s+(am|pm)/, ' $1') ?? null, progress];
};

test('one line says how things are, and the worst of it when there is more than one', () => {
  const reading = { read: 120, total: 446 };
  expect(status(view())).toEqual([
    'fine',
    'Up to date',
    'checked 9:30 am · 14 watched',
    null,
  ]);
  expect(status(view({ progress: reading }))).toEqual([
    'busy',
    'Reading 120 of 446',
    null,
    120 / 446,
  ]);
  expect(status(view({ progress: reading, modelReachable: false }))).toEqual([
    'wait',
    "Model isn't answering",
    '326 new mails waiting',
    null,
  ]);
  expect(status(view({ modelReachable: false }))).toEqual([
    'wait',
    "Model isn't answering",
    null,
    null,
  ]);
  expect(
    status(
      view(
        { connected: false, progress: reading, modelReachable: false },
        {},
        { failing: true },
      ),
    ),
  ).toEqual(['down', "Bank isn't answering", 'last answered 9:00 am', null]);
  expect(
    status(
      view(
        { connected: false },
        { failing: true, lastChecked: at('2026-03-05 18:00') },
      ),
    ),
  ).toEqual([
    'down',
    "Mail isn't answering",
    expect.stringMatching(/^last answered Thu,? 5 Mar,? 6:00 pm$/),
    null,
  ]);
  expect(
    status(
      view(
        { connected: false },
        { failing: true, lastChecked: null },
        { failing: true, lastChecked: null },
      ),
    ),
  ).toEqual([
    'down',
    "Mail and bank aren't answering",
    'not answered yet',
    null,
  ]);
  expect(status(view({ connected: false }))).toEqual([
    'down',
    "Mail and bank aren't answering",
    'last answered 9:00 am',
    null,
  ]);
  expect([status(view({ lastChecked: null })), status(null)]).toEqual([
    ['busy', 'Checking mail and bank', null, null],
    ['busy', 'Checking mail and bank', null, null],
  ]);
});

test('the first read ends on what needs the person and what is new', () => {
  expect(firstRead.finished(446, 10, 2, 8)).toBe(
    'Read 446 emails. Found 10 commitments. 2 need you, 8 are new.',
  );
  expect(firstRead.finished(1, 1, 1, 1)).toBe(
    'Read 1 email. Found 1 commitment. 1 needs you, 1 is new.',
  );
  expect(firstRead.finished(446, 10, 2, 0)).toBe(
    'Read 446 emails. Found 10 commitments. 2 need you.',
  );
  expect(firstRead.finished(446, 10, 0, 8)).toBe(
    'Read 446 emails. Found 10 commitments. Nothing needs you, 8 are new.',
  );
});

test('new bills are counted in one line, and the buttons say them or it', () => {
  expect([fresh.line(8), fresh.keep(8), fresh.look(8), fresh.kept(8)]).toEqual([
    '8 new, nothing unusual.',
    'Keep them quiet',
    'Look through them',
    '8 kept quiet until they change',
  ]);
  expect([fresh.line(1), fresh.keep(1), fresh.look(1), fresh.kept(1)]).toEqual([
    '1 new, nothing unusual.',
    'Keep it quiet',
    'Look at it',
    '1 kept quiet until it changes',
  ]);
});
