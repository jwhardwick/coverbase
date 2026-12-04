import { expect, test } from 'vitest';
import { fullSeed } from '../src/fullSeed.ts';
import { createEngine } from '../src/stories/engine.ts';
import { stories } from '../src/stories/index.ts';
import { sydney } from '../src/time.ts';
import { World } from '../src/world.ts';

const make = () => new World(fullSeed(), createEngine(stories));
const atEnd = () => {
  const w = make();
  w.apply({ type: 'advance', at: w.now, to: sydney('2026-04-12', '23:59') });
  return w;
};
const view = (w: World) =>
  JSON.stringify([
    w.mails().map((m) => ({
      ...m,
      attachments: m.attachments.map((a) => a.filename),
    })),
    w.txns(),
  ]);

test('about 2,500 emails in history and 1,050 in the ten weeks', () => {
  const start = make().mails().length;
  const window = atEnd().mails().length - start;
  expect(start).toBeGreaterThanOrEqual(2_400);
  expect(start).toBeLessThanOrEqual(2_600);
  expect(window).toBeGreaterThanOrEqual(1_000);
  expect(window).toBeLessThanOrEqual(1_100);
});

test('it is the same every time', () => {
  expect(view(atEnd())).toBe(view(atEnd()));
});

test('every address and link belongs to nobody', () => {
  const w = atEnd();
  const bad: string[] = [];
  for (const m of w.mails()) {
    const all = [
      m.from,
      ...m.to,
      m.subject,
      m.text ?? '',
      m.html ?? '',
      JSON.stringify(m.headers),
    ].join('\n');
    for (const [, host] of all.matchAll(/(?:@|https?:\/\/)([\w.-]+)/g))
      if (!host!.replace(/\.$/, '').endsWith('.example')) bad.push(host!);
    for (const [word] of all.matchAll(/\b[\w-]+\.(?:com|org|net|io|au|co)\b/g))
      bad.push(word);
  }
  expect([...new Set(bad)]).toEqual([]);
});

test('money comes in and goes out sensibly', () => {
  const t = atEnd().txns();
  const income = t.filter((x) => x.cents > 0).reduce((s, x) => s + x.cents, 0);
  const spent = -t.filter((x) => x.cents < 0).reduce((s, x) => s + x.cents, 0);
  expect(income / spent).toBeGreaterThan(0.8);
  expect(income / spent).toBeLessThan(1.4);
});

test('the old card stops and the new one starts on 12 January', () => {
  const t = atEnd()
    .txns()
    .filter((x) => x.cardSuffix);
  expect([
    ...new Set(
      t
        .filter((x) => x.createdAt < sydney('2026-01-12', '00:00'))
        .map((x) => x.cardSuffix),
    ),
  ]).toEqual(['4417']);
  expect([
    ...new Set(
      t
        .filter((x) => x.createdAt >= sydney('2026-01-12', '00:00'))
        .map((x) => x.cardSuffix),
    ),
  ]).toEqual(['8820']);
});

test('nothing arrives from the future', () => {
  for (const m of atEnd().mails())
    expect(m.at).toBeLessThanOrEqual(sydney('2026-04-12', '23:59'));
});

test('near-misses are there', () => {
  const subjects = atEnd()
    .mails()
    .map((m) => m.subject);
  for (const want of [
    'what could your renewal look like?',
    'internet bill',
    'savings rate',
  ]) {
    expect(subjects.some((s) => s.toLowerCase().includes(want))).toBe(true);
  }
});
