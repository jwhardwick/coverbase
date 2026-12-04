import { expect, test } from 'vitest';
import { commitments } from '../cases/commitments.ts';
import { currency } from '../cases/currency.ts';
import { formats } from '../cases/formats.ts';
import { pdfs } from '../cases/pdfs.ts';
import { grade } from '../grade.ts';
import {
  type Day,
  type EvalCase,
  FINDINGS,
  type FileIn,
  type Outcome,
} from '../types.ts';

const all = [...commitments, ...currency, ...formats, ...pdfs];
const wordsOf = (f: FileIn): string =>
  'raw' in f ? f.raw : JSON.stringify(('pdf' in f ? f.pdf : f.png).pages);
const decoded = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replaceAll('&nbsp;', ' ')
    .replace(/<[^>]*>/g, '');

test('every case has its own id', () => {
  expect(
    all.map((c) => c.id).filter((id, i, ids) => ids.indexOf(id) !== i),
  ).toEqual([]);
});

test('every answer is really in its case', () => {
  const missing = (c: EvalCase): string[] =>
    Object.entries(c.expect.items ?? {}).flatMap(([ref, want]) => {
      const m = c.mails.find((x) => x.ref === ref);
      const d = c.documents?.find((x) => x.ref === ref);
      const words = m
        ? [
            m.subject,
            m.text ?? '',
            m.html ?? '',
            decoded(m.html ?? ''),
            ...(m.files ?? []).map(wordsOf),
          ].join('\n')
        : d
          ? wordsOf(d)
          : '';
      const said = [
        want.money?.as,
        ...(Array.isArray(want.due) ? want.due : [want.due]).map(
          (x: Day | null | undefined) => x?.as,
        ),
      ].filter((x) => x !== undefined);
      return said
        .filter(
          (x) =>
            !words
              .replace(/\s+/g, ' ')
              .toLowerCase()
              .includes(x.replace(/\s+/g, ' ').toLowerCase()),
        )
        .map((x) => `${c.id} ${ref}: ${x}`);
    });
  expect(all.filter((c) => !c.known).flatMap(missing)).toEqual([]);
});

test('every finding has a case where it is right and one where it is nearly right', () => {
  for (const type of FINDINGS) {
    expect([
      type,
      commitments.filter((c) => c.expect.findings?.some((f) => f.type === type))
        .length > 0,
    ]).toEqual([type, true]);
  }
  expect(
    commitments.filter((c) => c.expect.noFindings).length,
  ).toBeGreaterThanOrEqual(FINDINGS.length);
});

const nothing: Outcome = {
  items: {},
  matches: [],
  findings: [],
  owed: [],
  watches: [],
  drafts: [],
  questions: [],
  notifications: [],
};
test('owed: the right amount once, and nothing else', () => {
  const c = {
    ...commitments[0]!,
    expect: { owed: [{ about: 'new', amount: '118.65' }] },
  };
  const status = (owed: Outcome['owed']) =>
    grade(c, { ...nothing, owed }, new Set(['owed'])).find(
      (r) => r.name === 'owed',
    )!.status;
  expect([
    status([{ about: 'new', amount: '118.65' }]),
    status([]),
    status([{ about: 'new', amount: '188.65' }]),
    status([
      { about: 'new', amount: '118.65' },
      { about: 'old', amount: '188.65' },
    ]),
  ]).toEqual(['pass', 'fail', 'fail', 'fail']);
  expect(
    grade(c, nothing, new Set()).find((r) => r.name === 'owed')!.status,
  ).toBe('not run');
});
