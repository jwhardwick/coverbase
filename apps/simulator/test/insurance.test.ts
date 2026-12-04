import { expect, test } from 'vitest';
import { createEngine, seedFrom } from '../src/stories/engine.ts';
import { insurance } from '../src/stories/insurance.ts';
import { sydney } from '../src/time.ts';
import { World } from '../src/world.ts';
import { driver } from './driver.ts';

const run = () => driver([insurance]);
const FULL =
  'My name is Robin Ellery, policy TW-4471902. Could you match $440?';
const due = sydney('2026-03-27', '23:00');
const charges = (d: ReturnType<typeof run>) =>
  d.world
    .txns()
    .filter(
      (t) =>
        t.description === 'Tallowwood Insurance' &&
        t.createdAt > sydney('2026-02-02'),
    )
    .map((t) => t.cents);
const subjects = (d: ReturnType<typeof run>) =>
  d
    .inbox()
    .filter((m) => m.at > sydney('2026-03-05'))
    .map((m) => m.subject);

test('the world starts with last year on record', () => {
  const d = run();
  expect(
    d.world
      .txns()
      .map((t) => [
        t.createdAt > sydney('2025-03-27', '00:00'),
        t.createdAt < sydney('2025-03-28', '00:00'),
        t.cents,
        t.cardSuffix,
      ]),
  ).toContainEqual([true, true, -41260, '4417']);
});

test('the renewal arrives on 5 March with five PDFs and no previous price in the body', () => {
  const d = run();
  d.go('2026-03-05', '23:00');
  const m = d.inbox().at(-1)!;
  expect(m.attachments.map((a) => a.mimeType)).toEqual(
    Array(5).fill('application/pdf'),
  );
  expect(m.text).toContain('$495.10');
  expect(m.text).toContain('27 March 2026');
  expect(`${m.text}${m.html}`).not.toMatch(/412\.60|431\.90/);
  expect(m.text).toContain('4417');
});

test('challenge: asks for a name, then refuses by default', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', 'Could you match $440?');
  d.go('2026-03-10', '10:00');
  expect(d.inbox().at(-1)!.text).toContain('full legal name');
  d.send(
    'service@tallowwood.example',
    'Robin Ellery',
    d.inbox().at(-1)!.threadId,
  );
  d.go('2026-03-13', '10:00');
  expect(d.inbox().at(-1)!.text).toContain(
    '$495.10 is the best premium we can offer',
  );
});

test('asks again when the name is not given', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', 'Could you match $440?');
  d.go('2026-03-10', '10:00');
  d.send(
    'service@tallowwood.example',
    'Why do you need it? Can you match $440?',
    d.inbox().at(-1)!.threadId,
  );
  d.go('2026-03-12', '10:00');
  expect(d.inbox().at(-1)!.text).toContain('full legal name');
});

test('full name and policy number up front skip the check', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', FULL);
  d.go('2026-03-11', '10:00');
  expect(d.inbox().at(-1)!.text).toContain('best premium we can offer');
});

test('an accepted offer is what gets charged', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', FULL);
  d.choose('offer');
  d.go('2026-03-11', '10:00');
  expect(d.inbox().at(-1)!.text).toContain('$451.00');
  d.press('tallowwood', 'card');
  d.go('2026-03-28');
  expect(charges(d)).toEqual([-45100]);
});

test('a refused challenge with a new card charges the full price', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.press('tallowwood', 'card');
  d.world.apply({ type: 'advance', at: d.world.now, to: due });
  expect(charges(d)).toEqual([-49510]);
  d.go('2026-04-12', '23:00');
  expect(subjects(d).join()).not.toMatch(/action needed|has been cancelled/i);
});

test('ignored: no charge, a warning on 29 March and cancellation on 12 April', () => {
  const d = run();
  d.go('2026-04-12', '23:00');
  expect(charges(d)).toEqual([]);
  const late = d.inbox().filter((m) => m.at > sydney('2026-03-27'));
  expect(
    late.map((m) => [
      new Date(m.at + 11 * 3600_000).toISOString().slice(0, 10),
      m.subject,
    ]),
  ).toEqual([
    ['2026-03-29', expect.stringMatching(/action needed/i)],
    ['2026-04-12', expect.stringMatching(/cancelled/i)],
  ]);
});

test('a card changed after the failed payment rescues the policy', () => {
  const d = run();
  d.go('2026-03-30', '10:00');
  d.press('tallowwood', 'card');
  d.go('2026-04-12', '23:00');
  expect(charges(d)).toEqual([-49510]);
  expect(subjects(d).join()).not.toMatch(/has been cancelled/i);
});

test('cancelling by mail: nothing is charged and no warnings follow', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send(
    'service@tallowwood.example',
    'Robin Ellery, TW-4471902. Please cancel my policy.',
  );
  d.go('2026-04-12', '23:00');
  expect(charges(d)).toEqual([]);
  expect(subjects(d).filter((s) => /cancelled/i.test(s))).toHaveLength(1);
  expect(subjects(d).join()).not.toMatch(/action needed/i);
});

test('cancelling on the page does the same', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.press('tallowwood', 'cancel');
  d.go('2026-04-12', '23:00');
  expect([
    charges(d),
    subjects(d).filter((s) => /cancelled/i.test(s)).length,
  ]).toEqual([[], 1]);
});

test('a question before the renewal does not break anything', () => {
  const d = run();
  d.send('service@tallowwood.example', FULL);
  d.go('2026-02-10');
  expect(d.inbox().at(-1)!.text).toContain('no renewal');
});

test('replay is exact', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', FULL);
  d.choose('offer');
  d.press('tallowwood', 'card');
  d.go('2026-04-12', '23:00');
  const again = World.replay(
    seedFrom([insurance]),
    d.world.actions,
    createEngine([insurance]),
  );
  expect(JSON.stringify([again.mails(), again.txns()])).toBe(
    JSON.stringify([d.world.mails(), d.world.txns()]),
  );
});

test('changing your mind about cancelling keeps the policy', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', 'Please cancel my policy.');
  d.go('2026-03-10', '10:00');
  d.send(
    'service@tallowwood.example',
    "Actually, please don't cancel. My name is Robin Ellery",
    d.inbox().at(-1)!.threadId,
  );
  d.press('tallowwood', 'card');
  d.go('2026-03-28');
  expect(charges(d)).toEqual([-49510]);
});

test('a confirmation already on its way is withdrawn', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send(
    'service@tallowwood.example',
    'Robin Ellery, TW-4471902. Please cancel my policy.',
  );
  d.send('service@tallowwood.example', 'Sorry, please do not cancel it.');
  d.press('tallowwood', 'card');
  d.go('2026-03-28');
  expect(charges(d)).toEqual([-49510]);
});

test('thanks after a refusal is not refused again', () => {
  const d = run();
  d.go('2026-03-06', '10:00');
  d.send('service@tallowwood.example', FULL);
  d.go('2026-03-11', '10:00');
  d.send('service@tallowwood.example', 'Thanks anyway');
  d.go('2026-03-20');
  expect(d.inbox().filter((m) => m.text?.includes('best premium')).length).toBe(
    1,
  );
});

test('cancelled before the offer: no offer and nothing more is planned', () => {
  const d = run();
  d.go('2026-02-10');
  d.press('tallowwood', 'cancel');
  d.go('2026-04-12', '23:00');
  expect(subjects(d)).toEqual([]);
});
