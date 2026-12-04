import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { findPrivateTerms } from '../check-private.ts';
import { buildPdf } from '../pdf.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'private-'));
});
afterEach(() => rmSync(root, { recursive: true }));
const find = async (...terms: string[]) =>
  (await findPrivateTerms(root, terms)).map((f) => `${f.file}: ${f.term}`);

test('finds a term in plain text, ignoring case', async () => {
  mkdirSync(join(root, 'a'));
  writeFileSync(join(root, 'a/b.ts'), 'const street = "QUARTZ Lane"');
  expect(await find('quartz lane', 'absent')).toEqual(['a/b.ts: quartz lane']);
});

test('finds a term in PDF text, which is compressed in the file', async () => {
  writeFileSync(
    join(root, 'x.pdf'),
    await buildPdf({
      file: 'x.pdf',
      kind: 'text',
      pages: [{ heading: 'Quartz Lane', rows: [], body: [] }],
    }),
  );
  expect(await find('quartz lane')).toEqual(['x.pdf: quartz lane']);
});

test('finds a term in PDF metadata', async () => {
  writeFileSync(
    join(root, 'x.pdf'),
    await buildPdf({
      file: 'x.pdf',
      kind: 'scan',
      title: 'Quartz Lane',
      pages: [{ heading: 'a', rows: [], body: [] }],
    }),
  );
  expect(await find('quartz lane')).toEqual(['x.pdf: quartz lane']);
});

test('finds a term in a file name', async () => {
  writeFileSync(join(root, 'quartz.txt'), '');
  expect(await find('quartz')).toEqual(['quartz.txt: quartz']);
});

test('ignores installed packages and blank terms', async () => {
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'node_modules/x.js'), 'quartz');
  expect(await find('quartz', '', '  ')).toEqual([]);
});

test('reports a PDF it cannot read', async () => {
  writeFileSync(join(root, 'broken.pdf'), 'not a pdf');
  await expect(find('quartz')).rejects.toThrow('broken.pdf');
});
