import { expect, test } from 'vitest';
import type { FaultName } from '../../simulator/src/faults.ts';
import {
  later as event,
  mail,
  START,
  txn,
} from '../../simulator/test/helpers.ts';
import { BankConnector } from '../src/core/connectors/bank.ts';
import { MailConnector } from '../src/core/connectors/mail.ts';
import { setup } from './kit.ts';

const DAY = 24 * 3600_000;
async function up(over = {}) {
  const k = await setup(over);
  const m = new MailConnector(k.config, k.store, k.appClock);
  const b = new BankConnector(k.config, k.store, k.appClock);
  const fault = (name: FaultName, on: boolean) =>
    k.world.apply({ type: 'fault', at: k.world.now, name, on });
  return {
    ...k,
    m,
    b,
    fault,
    mails: () =>
      k.store
        .byState('headers')
        .map((i) => i.externalId)
        .sort(),
  };
}
const bill = (id: string, at: number) => mail(id, at, { text: 'Your invoice' });
const arriving = (id: string, at: number) =>
  event(id, START + at, { kind: 'mail', mail: bill(id, START + at) });

test('mailDown: mail fails and the bank does not, then mail catches up', async () => {
  const k = await up({ scheduled: [arriving('n', 1)] });
  k.fault('mailDown', true);
  await k.skip(START + 5);
  await Promise.all([k.m.sync(), k.b.sync()]);
  expect([k.m.status().failing, k.b.status().failing, k.mails()]).toEqual([
    true,
    false,
    [],
  ]);
  k.fault('mailDown', false);
  await k.m.sync();
  expect([k.m.status().failing, k.mails()]).toEqual([false, ['n']]);
});

test('bankSlow: the bank takes longer and still answers', async () => {
  const k = await up({ history: [{ kind: 'txn', txn: txn('t', START - 1) }] });
  k.fault('bankSlow', true);
  const began = performance.now();
  await k.b.sync();
  expect(performance.now() - began).toBeGreaterThan(50);
  expect([k.b.status().failing, k.b.payments().length]).toEqual([false, 1]);
});

test('duplicates: repeated entries become one item and one payment', async () => {
  const k = await up({
    history: [
      { kind: 'mail', mail: bill('a', START - 1) },
      { kind: 'txn', txn: txn('t', START - 1) },
    ],
    scheduled: [arriving('n', 1)],
  });
  k.fault('duplicates', true);
  await k.m.sync();
  await k.skip(START + 5);
  await k.m.sync();
  await k.b.sync();
  expect([k.mails(), k.b.payments().length, k.m.status().failing]).toEqual([
    ['a', 'n'],
    1,
    false,
  ]);
  const listed = (await (
    await fetch(`${k.config.mailUrl}/messages`)
  ).json()) as { messages: unknown[] };
  expect(listed.messages).toHaveLength(4);
});

test('lateMail: mail turns up a day later, dated when it was sent', async () => {
  const k = await up({ scheduled: [arriving('n', 1)] });
  k.fault('lateMail', true);
  await k.skip(START + 5);
  k.fault('lateMail', false);
  await k.m.sync();
  expect(k.mails()).toEqual([]);
  await k.skip(START + DAY + 5);
  await k.m.sync();
  expect(
    k.store
      .byState('headers')
      .map((i) => [i.externalId, i.occurredAt, i.receivedAt]),
  ).toEqual([['n', START + 1, START + DAY + 5]]);
});

test('newIdOnSettle: the payment is followed to its new id', async () => {
  const k = await up({
    history: [
      {
        kind: 'txn',
        txn: txn('t', START - 1, { status: 'HELD', settledAt: null }),
      },
    ],
    scheduled: [
      event('s', START + DAY, { kind: 'settle', txnId: 't', cents: -1200 }),
    ],
  });
  await k.b.sync();
  k.fault('newIdOnSettle', true);
  await k.skip(START + 2 * DAY);
  await k.b.sync();
  const old = k.b.payments().find((p) => p.id === 't')!;
  expect([
    old.status,
    k.b.payments().find((p) => p.id === old.replacedBy)?.status,
  ]).toEqual(['withdrawn', 'settled']);
});

test('rateLimit: the app waits and gets everything', async () => {
  const k = await up({
    history: Array.from({ length: 12 }, (_, i) => ({
      kind: 'mail',
      mail: bill(`h${i}`, START - i - 1),
    })),
  });
  k.fault('rateLimit', true);
  await k.m.sync();
  expect([k.m.status().failing, k.mails().length]).toEqual([false, 12]);
  await new Promise((r) => setTimeout(r, 600));
  const statuses = new Set<number>();
  for (let i = 0; i < 12; i++)
    statuses.add((await fetch(`${k.config.bankUrl}/accounts`)).status);
  expect(statuses).toEqual(new Set([200, 429]));
}, 20_000);
