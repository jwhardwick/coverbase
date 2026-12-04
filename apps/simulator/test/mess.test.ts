import { beforeAll, expect, test } from 'vitest';
import { pdfText } from '../../../scripts/pdf.ts';
import { differs, htmlToText } from '../../desktop/src/core/text.ts';
import { fullSeed } from '../src/fullSeed.ts';
import { createEngine } from '../src/stories/engine.ts';
import { stories } from '../src/stories/index.ts';
import { sydney, sydneyDate } from '../src/time.ts';
import { type Mail, type Txn, World } from '../src/world.ts';

let mails: readonly Mail[];
let held: Txn[];
let end: World;
beforeAll(() => {
  end = new World(fullSeed(), createEngine(stories));
  end.apply({
    type: 'advance',
    at: end.now,
    to: sydney('2026-03-26', '23:00'),
  });
  held = end.txns().filter((t) => t.status === 'HELD');
  end.apply({
    type: 'advance',
    at: end.now,
    to: sydney('2026-04-12', '23:59'),
  });
  mails = end.mails();
});
const files = () => mails.flatMap((m) => m.attachments.map((a) => ({ m, a })));
const story = () => mails.filter((m) => m.at > sydney('2026-02-02'));

test('a rates PDF labelled as a generic file, with a number for a name', () => {
  expect(
    files().some(
      ({ a }) =>
        a.mimeType === 'application/octet-stream' && /^\d+$/.test(a.filename),
    ),
  ).toBe(true);
});
test('plain text that disagrees with the HTML', () => {
  expect(
    story().some(
      (m) => m.html && m.text && differs(htmlToText(m.html), m.text),
    ),
  ).toBe(true);
});
test('UTC dates that fall on a different Sydney day', () => {
  const invoice = story().find((m) =>
    m.text?.includes('February 14, 2026 (UTC)'),
  )!;
  expect(sydneyDate(invoice.at)).toBe('2026-02-15');
});
test('a forwarded duplicate of an email and its PDFs', () => {
  const offer = story().find(
    (m) => m.subject === 'Your Tallowwood contents insurance renewal offer',
  )!;
  const forward = story().find((m) => m.subject === `Fwd: ${offer.subject}`)!;
  expect(
    forward.attachments.map((a) => Buffer.from(a.bytes).toString('base64')),
  ).toEqual(
    offer.attachments.map((a) => Buffer.from(a.bytes).toString('base64')),
  );
});
test('generic PDFs attached beside personal ones', () => {
  const offer = story().find(
    (m) => m.subject === 'Your Tallowwood contents insurance renewal offer',
  )!;
  expect(offer.attachments.map((a) => a.filename)).toEqual(
    expect.arrayContaining([
      '4471902_Renewal_Offer.pdf',
      'Financial_Services_Guide.pdf',
    ]),
  );
});
test('two image-only scans', async () => {
  const scans: string[] = [];
  for (const { a } of files())
    if (a.filename.startsWith('scan') && (await pdfText(a.bytes)).trim() === '')
      scans.push(a.filename);
  expect(scans).toHaveLength(2);
});
test('a held payment that returns under a new id', () => {
  const ids = new Set(end.txns().map((t) => t.id));
  const gone = held.filter((t) => !ids.has(t.id));
  expect(gone.map((t) => t.description)).toEqual(['Framewell']);
  expect(
    end
      .txns()
      .some(
        (t) =>
          t.createdAt === gone[0]!.createdAt && t.description === 'Framewell',
      ),
  ).toBe(true);
});
test('a receipt with no price in its body', () => {
  const receipt = story().find((m) =>
    m.subject.includes('plan has been renewed'),
  )!;
  expect(`${receipt.text}${receipt.html}`).not.toMatch(/\$(69|74|79)/);
});
