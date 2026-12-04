import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createSession } from '../src/session.ts';
import { startingPoints } from '../src/startingPoints.ts';
import { sydney } from '../src/time.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'points-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const make = () =>
  createSession({
    preparedDir: join(dir, 'prepared'),
    documentsDir: join(dir, 'documents'),
  });

test('the seven starting points are there, on their dates', () => {
  expect(startingPoints.map((p) => [p.id, p.label, p.at])).toEqual([
    ['day-one', 'Day one', sydney('2026-02-02')],
    ['rates-due', 'Rates due', sydney('2026-02-26')],
    ['renewal-arrives', 'Renewal arrives', sydney('2026-03-04')],
    ['trial-deadline', 'Trial deadline', sydney('2026-03-19')],
    ['renewal-day', 'Renewal day', sydney('2026-03-26')],
    ['back-from-holiday', 'Back from holiday', sydney('2026-02-02')],
    ['everything-at-once', 'Everything at once', sydney('2026-02-02')],
  ]);
});

test('each replays to its time, as if nobody had done anything', () => {
  const s = make();
  for (const p of startingPoints) {
    s.reset(p.id);
    expect(s.clock.now()).toBe(p.at);
  }
  s.reset('renewal-day');
  expect(
    s
      .world()
      .mails()
      .some((m) =>
        m.subject.includes('Tallowwood contents insurance renewal offer'),
      ),
  ).toBe(true);
});

test('reset puts the world back and starts a new epoch', () => {
  const s = make();
  const before = s.world();
  const first = JSON.stringify([before.mails().length, before.state]);
  s.clock.skip(sydney('2026-03-01'));
  before.apply({ type: 'payBill', at: before.now, billId: 'rates-q3' });
  s.reset('day-one');
  expect(s.world()).not.toBe(before);
  expect([
    JSON.stringify([s.world().mails().length, s.world().state]),
    s.clock.state().epoch,
    s.clock.mode,
  ]).toEqual([first, before.epoch + 1, 'paused']);
});

test('an unknown starting point is refused and nothing changes', () => {
  const s = make();
  const w = s.world();
  expect(() => s.reset('nowhere')).toThrow('no such starting point');
  expect(s.world()).toBe(w);
});

const seen = () =>
  readdirSync(join(dir, 'documents'))
    .filter((f) => !f.startsWith('.'))
    .sort();

const prepared = (id: string, version: string) => {
  const folder = join(dir, 'prepared', id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'items.db'), 'x');
  writeFileSync(
    join(folder, 'about.json'),
    JSON.stringify({ seedVersion: version }),
  );
  return folder;
};

test('a saved folder for this seed is offered to the app', () => {
  const s = make();
  const folder = prepared('rates-due', s.seedVersion);
  s.reset('rates-due');
  expect(s.clock.state()).toMatchObject({ folder, note: null });
  s.reset('day-one');
  expect(s.clock.state().folder).toBeNull();
});

test('a saved folder from a different seed is ignored, with a note', () => {
  const s = make();
  prepared('rates-due', 'older');
  s.reset('rates-due');
  expect(s.clock.state()).toMatchObject({
    folder: null,
    note: 'The saved data for this point is out of date, so the app starts empty. Run npm run prepare-points.',
  });
});

test('documents dropped before a reset are taken away, and others are left alone', () => {
  const s = make();
  s.world().apply({
    type: 'inject',
    at: s.world().now,
    effect: {
      kind: 'document',
      filename: 'dropped.pdf',
      bytes: new Uint8Array([1]),
    },
  });
  s.clock.nudge();
  writeFileSync(join(dir, 'documents', 'mine.pdf'), 'mine');
  expect(existsSync(join(dir, 'documents', 'dropped.pdf'))).toBe(true);
  s.reset('day-one');
  expect(seen()).toEqual(['mine.pdf']);
});

test("a file of the person's own is not overwritten by a drop, nor removed by reset", () => {
  const s = make();
  mkdirSync(join(dir, 'documents'), { recursive: true });
  writeFileSync(join(dir, 'documents', 'bill.pdf'), 'mine');
  s.world().apply({
    type: 'inject',
    at: s.world().now,
    effect: {
      kind: 'document',
      filename: 'bill.pdf',
      bytes: new Uint8Array([1]),
    },
  });
  s.clock.nudge();
  expect(seen()).toEqual(['bill (2).pdf', 'bill.pdf']);
  s.reset('day-one');
  expect(seen()).toEqual(['bill.pdf']);
});

test('two sessions begin in different epochs, so a restart is noticed', async () => {
  const a = make();
  const b = createSession({
    preparedDir: dir,
    documentsDir: dir,
    startedAt: 5,
  });
  expect(a.world().epoch).not.toBe(b.world().epoch);
});

test('documents dropped in an earlier run are taken away when a new one starts', () => {
  const a = make();
  writeFileSync(
    join(
      mkdirSync(join(dir, 'documents'), { recursive: true }) ??
        join(dir, 'documents'),
      'mine.pdf',
    ),
    'mine',
  );
  a.world().apply({
    type: 'inject',
    at: a.world().now,
    effect: {
      kind: 'document',
      filename: 'dropped.pdf',
      bytes: new Uint8Array([1]),
    },
  });
  a.clock.nudge();
  make();
  expect(seen()).toEqual(['mine.pdf']);
});
