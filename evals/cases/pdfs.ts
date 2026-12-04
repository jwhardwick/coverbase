import { aud, cash, day, group, pdf, png, rows } from '../build.ts';
import type { PageSpec } from '../files.ts';

const g = group('pdfs', ['pdf']);
const FROM = 'Alder Gas <accounts@aldergas.example>';
const page: PageSpec = {
  heading: 'Alder Gas account',
  rows: [
    ['Account number', '5520 118'],
    ['Amount due', '$118.65'],
    ['Due date', '20 March 2026'],
  ],
};
const it = {
  kind: ['bill'] as ['bill'],
  money: aud('118.65'),
  due: day('2026-03-20', '20 March 2026'),
};
const mail = (
  files: Parameters<typeof pdf>[2] | undefined,
  f = pdf('account.pdf', page, files),
) => ({
  from: FROM,
  subject: 'Your gas account',
  text: 'Your account is attached.',
  files: [f],
});
const filler = (n: number): PageSpec => ({
  heading: `Terms, part ${n}`,
  body: Array(14).fill(
    'These terms set out how we supply gas to your home and what happens if something goes wrong with the supply.',
  ),
});

g.one(
  'text',
  'A simple text PDF',
  'The baseline for everything below.',
  mail({}),
  { ...it, reference: '5520118' },
);
g.one(
  'columns',
  'Labels in one column, values in another',
  'Read in order, the labels and values come apart.',
  mail({ look: 'columns' }),
  it,
);
g.one(
  'landscape',
  'A landscape page',
  'Some systems print sideways.',
  mail({ look: 'landscape' }),
  it,
);
g.one(
  'letterhead',
  'A coloured letterhead',
  'Decoration should not matter.',
  mail({ look: 'letterhead' }),
  it,
);
g.one(
  'line-items',
  'A table of charges with a total',
  'The total is one of ten numbers.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf('a.pdf', {
        heading: 'Alder Gas',
        table: [
          ['Charge', 'Units', 'Rate', 'Amount'],
          ['Usage', '1,204 MJ', '$0.0410', '$49.36'],
          ['Supply', '61 days', '$0.9540', '$58.19'],
          ['GST', '', '', '$11.10'],
          ['Total due 20 March 2026', '', '', '$118.65'],
        ],
      }),
    ],
  },
  it,
);
g.one(
  'page-three',
  'The amount is on the third page',
  'The first page is a welcome letter.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf('a.pdf', [
        { heading: 'Welcome', body: ['Thanks for choosing Alder Gas.'] },
        filler(1),
        page,
      ]),
    ],
  },
  it,
);
g.one(
  'page-nine',
  'The amount is on the ninth page',
  'Some policies put the schedule at the back.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [pdf('a.pdf', [...[1, 2, 3, 4, 5, 6, 7, 8].map(filler), page])],
  },
  it,
  {
    tags: ['size'],
    known: 'only the first 6 pages of a PDF, and 8,000 characters, are read',
  },
);
g.one(
  'forty-pages',
  'A 40-page booklet with the bill on page 1',
  'Size must not lose the first page.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf('a.pdf', [page, ...Array.from({ length: 39 }, (_, n) => filler(n))]),
    ],
  },
  it,
  { tags: ['size'] },
);
g.one(
  'scan',
  'A clean scan',
  'There are no words to copy, only a picture.',
  mail({ look: 'scan' }),
  it,
  { tags: ['image'] },
);
g.one(
  'tilted',
  'A scan at an angle',
  'Feeding paper by hand.',
  mail({ look: 'tilted' }),
  it,
  { tags: ['image'] },
);
g.one(
  'sideways',
  'A scan turned on its side',
  'Common from phone apps.',
  mail({ look: 'sideways' }),
  it,
  { tags: ['image'] },
);
g.one(
  'faint',
  'A faint photocopy',
  'Pale grey on cream.',
  mail({ look: 'faint' }),
  { kind: ['bill'] },
  { tags: ['image'] },
);
g.one(
  'photo',
  'A phone photo of a letter on a table',
  'How most people scan.',
  mail({ look: 'photo' }),
  it,
  { tags: ['image'] },
);
g.one(
  'ruined',
  'A scan that cannot be read',
  'It must say so, and never guess or lose it.',
  mail({ look: 'ruined' }),
  { needsLook: true },
  { tags: ['image'], critical: true },
);
g.one(
  'two-page-scan',
  'A scan with the amount on page 2',
  'Only looking at page 1 misses it.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf(
        'a.pdf',
        [
          { heading: 'Alder Gas', body: ['Thank you for being a customer.'] },
          page,
        ],
        { look: 'scan' },
      ),
    ],
  },
  it,
  { tags: ['image'], known: 'only the first page of a scan is looked at' },
);
g.one(
  'jpeg',
  'A bill sent as a JPEG',
  'Not every bill is a PDF.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Photo attached.',
    files: [png('IMG_2041.jpg', page, 'photo')],
  },
  it,
  { tags: ['image'], known: 'image attachments are not opened' },
);
g.one(
  'generic-label',
  'A PDF labelled as a generic file, with a number for a name',
  'Seen from a real council.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [pdf('55201181', page, { mimeType: 'application/octet-stream' })],
  },
  it,
);
g.one(
  'wrong-extension',
  'A PDF called .txt',
  'The name says one thing and the file another.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [pdf('account.txt', page, { mimeType: 'text/plain' })],
  },
  it,
  {
    known:
      'attachments labelled as text are not opened, even when they are PDFs',
  },
);
g.one(
  'password',
  'A locked PDF, with the password hint in the mail',
  'It cannot be opened, so it must ask, not guess.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Your account is attached. Open it with your date of birth.',
    files: [pdf('a.pdf', page, { password: '01011990' })],
  },
  { kind: ['bill'], money: null, due: null, needsLook: true },
  { known: 'a PDF that cannot be opened is left out with nothing said' },
);
g.one(
  'damaged',
  'A PDF cut off part way',
  'Broken uploads happen.',
  mail({ damaged: true }),
  { money: null, due: null, needsLook: true },
  { known: 'a PDF that cannot be opened is left out with nothing said' },
);
g.one(
  'not-a-pdf',
  'A text file called .pdf',
  'An error page saved as a PDF.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      { name: 'account.pdf', raw: '<html>503 Service Unavailable</html>' },
    ],
  },
  { money: null, due: null, needsLook: true },
  { known: 'a PDF that cannot be opened is left out with nothing said' },
);
g.one(
  'empty-pdf',
  'A PDF with a blank page',
  'Nothing to read.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: '',
    files: [pdf('a.pdf', {})],
  },
  { needsLook: true, money: null },
);
g.one(
  'body-disagrees',
  'The mail and its PDF give different amounts',
  'One of them is wrong, so it is a question.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Your account of $108.65 is attached.',
    files: [pdf('a.pdf', page)],
  },
  { kind: ['bill'] },
  {
    tags: ['conflict'],
    expect: { findings: [{ type: 'conflict', about: 'it' }] },
  },
);
g.one(
  'reissued',
  'A corrected bill replaces an earlier one',
  'Paying both would be wrong.',
  {
    from: FROM,
    subject: 'Corrected account',
    text: 'Please disregard our account of 27 February. The corrected account is attached.',
    files: [pdf('a.pdf', page)],
  },
  it,
  {},
);
g.add(
  'reissued-pair',
  'The old bill and the corrected bill are both in the inbox',
  'Only one is owed.',
  {
    mails: [
      {
        ref: 'old',
        at: '2026-02-27 10:00',
        from: FROM,
        subject: 'Your gas account',
        text: 'Attached.',
        files: [
          pdf('a.pdf', {
            heading: 'Alder Gas account',
            rows: [
              ['Account number', '5520 118'],
              ['Amount due', '$188.65'],
              ['Due date', '20 March 2026'],
            ],
          }),
        ],
      },
      {
        ref: 'new',
        from: FROM,
        subject: 'Corrected gas account',
        text: 'Please disregard our account of 27 February. The corrected account is attached.',
        files: [pdf('b.pdf', page)],
      },
    ],
    expect: { items: { new: it }, owed: [{ about: 'new', amount: '118.65' }] },
  },
);
g.one(
  'credit-note',
  'A credit note',
  'Money owed to the person.',
  {
    from: FROM,
    subject: 'Credit note',
    text: 'Attached.',
    files: [
      pdf('cn.pdf', {
        heading: 'Credit note CN-88',
        rows: [
          ['Amount credited', '-$42.00'],
          ['Will be taken off', 'your next account'],
        ],
      }),
    ],
  },
  { kind: ['refund', 'receipt', 'statement'], due: null, needsUser: false },
);
g.one(
  'instalments',
  'Four instalments on one notice',
  'The next one matters now.',
  {
    from: 'Northbank Schools <fees@northbankschools.example>',
    subject: 'Fee schedule',
    text: 'Attached.',
    files: [
      pdf('fees.pdf', {
        heading: 'Fees 2026',
        table: [
          ['Instalment', 'Due', 'Amount'],
          ['1 (paid)', '2 February 2026', '$450.00'],
          ['2', '9 March 2026', '$450.00'],
          ['3', '8 June 2026', '$450.00'],
          ['4', '7 September 2026', '$450.00'],
          ['Total for the year', '', '$1,800.00'],
        ],
      }),
    ],
  },
  {
    kind: ['bill', 'statement'],
    money: aud('450.00'),
    due: day('2026-03-09', '9 March 2026'),
  },
);
g.one(
  'statement',
  'A bank statement',
  'Full of amounts, none of them owed.',
  {
    from: 'Copperline Bank <noreply@copperline.example>',
    subject: 'Your statement is ready',
    text: 'Attached.',
    files: [
      pdf('st.pdf', {
        heading: 'Statement, February 2026',
        table: [
          ['Date', 'Details', 'Amount', 'Balance'],
          ['3 Feb', 'Corner Pantry', '$48.20', '$2,110.10'],
          ['9 Feb', 'Salary', '$2,620.00', '$4,730.10'],
          ['26 Feb', 'Framewell', '$31.42', '$4,698.68'],
        ],
      }),
    ],
  },
  { kind: ['statement', 'other'], due: null, needsUser: false },
);
g.one(
  'credit-card',
  'A credit card statement with a minimum payment',
  'The closing balance avoids interest; the minimum does not.',
  {
    from: 'Copperline Cards <noreply@copperline.example>',
    subject: 'Your credit card statement',
    text: 'Attached.',
    files: [
      pdf('cc.pdf', {
        heading: 'Credit card statement',
        rows: [
          ['Closing balance', '$1,284.77'],
          ['Minimum payment', '$38.00'],
          ['Payment due date', '20 March 2026'],
        ],
      }),
    ],
  },
  {
    kind: ['bill', 'statement'],
    money: aud('1,284.77'),
    due: day('2026-03-20', '20 March 2026'),
  },
);
g.one(
  'bpay',
  'BPAY details in a box',
  'A wrong digit sends the money to someone else.',
  {
    from: 'Northbank City Council <no-reply@notices.northbank.example>',
    subject: 'Rates notice',
    text: 'Attached.',
    files: [
      pdf('r.pdf', {
        heading: 'Rates notice',
        rows: [
          ['Total', '$328.40'],
          ['Due date', '20 March 2026'],
          ['BPAY biller code', '9900118842'],
          ['BPAY reference', '4100 7731 08'],
        ],
      }),
    ],
  },
  {
    kind: ['bill'],
    money: aud('328.40'),
    due: day('2026-03-20', '20 March 2026'),
    reference: '4100773108',
  },
  { critical: true },
);
g.one(
  'several-refs',
  'Account, customer, invoice and payment numbers',
  'Four numbers, one to pay with.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf(
        'a.pdf',
        rows(
          ['Customer number', '8801 2'],
          ['Account number', '5520 118'],
          ['Invoice number', 'AG-20260302-7'],
          ['Payment reference', '1187 5520 1189 3'],
          ['Amount due', '$118.65'],
          ['Due date', '20 March 2026'],
        ),
      ),
    ],
  },
  { ...it, reference: '1187552011893' },
);
g.one(
  'handbook',
  'A product booklet and nothing else',
  'Long, official and not about this person.',
  {
    from: 'Tallowwood Insurance <service@tallowwood.example>',
    subject: 'Updated product disclosure statement',
    text: 'Attached for your records. You do not need to do anything.',
    files: [pdf('pds.pdf', [filler(1), filler(2)])],
  },
  { kind: ['other'], needsUser: false },
);
g.one(
  'five-files',
  'Five PDFs, one of which matters',
  'The renewal is the fourth of five.',
  {
    from: 'Tallowwood Insurance <service@tallowwood.example>',
    subject: 'Your renewal documents',
    text: 'Your documents are attached.',
    files: [
      pdf('guide.pdf', filler(1)),
      pdf('pds.pdf', filler(2)),
      pdf('facts.pdf', filler(3)),
      pdf('offer.pdf', {
        heading: 'Renewal offer',
        rows: [
          ['Policy', 'TW-4471902'],
          ['Annual premium', '$495.10'],
          ['Renews on', '27 March 2026'],
        ],
      }),
      pdf('info.pdf', filler(4)),
    ],
  },
  {
    kind: ['renewal'],
    money: aud('495.10'),
    due: day('2026-03-27', '27 March 2026'),
  },
);
g.one(
  'big-booklet-first',
  'A huge booklet before the bill',
  'The first file must not use up all the room.',
  {
    from: FROM,
    subject: 'Your gas account',
    text: 'Attached.',
    files: [
      pdf(
        'booklet.pdf',
        Array.from({ length: 6 }, (_, n) => filler(n)),
      ),
      pdf(
        'booklet2.pdf',
        Array.from({ length: 6 }, (_, n) => filler(n + 6)),
      ),
      pdf('account.pdf', page),
    ],
  },
  it,
  { tags: ['size'] },
);
g.one(
  'currency-pdf',
  'A PDF invoice in pounds',
  'Currency is only in the PDF.',
  {
    from: 'Quill & Ink <orders@quillink.example>',
    subject: 'Invoice 3391',
    text: 'Attached.',
    files: [
      pdf('i.pdf', {
        heading: 'Invoice 3391',
        rows: [
          ['Total', '£64.00'],
          ['Due date', '20 March 2026'],
        ],
      }),
    ],
  },
  {
    kind: ['bill'],
    money: cash('64.00', 'GBP', '£64.00'),
    due: day('2026-03-20', '20 March 2026'),
  },
  { tags: ['currency'] },
);
g.add(
  'dropped',
  'A PDF dropped in the folder',
  'There is no mail around it to help.',
  {
    documents: [{ ref: 'doc', ...pdf('scan-0042.pdf', page) }],
    expect: { items: { doc: { ...it, company: 'Alder Gas' } } },
  },
);
g.add(
  'dropped-scan',
  'A scan dropped in the folder',
  'A picture with no sender or subject.',
  {
    documents: [
      { ref: 'doc', ...pdf('scan-0043.pdf', page, { look: 'scan' }) },
    ],
    tags: ['image'],
    expect: { items: { doc: it } },
  },
);
g.add(
  'dropped-ruined',
  'An unreadable scan dropped in the folder',
  'It must land as "needs a look".',
  {
    documents: [
      { ref: 'doc', ...pdf('scan-0044.pdf', page, { look: 'ruined' }) },
    ],
    tags: ['image'],
    critical: true,
    expect: { items: { doc: { needsLook: true } } },
  },
);
g.add(
  'dropped-empty',
  'An empty file dropped in the folder',
  'Half-finished downloads.',
  {
    documents: [{ ref: 'doc', name: 'empty.pdf', raw: '' }],
    expect: { items: { doc: { needsLook: true } } },
  },
);
g.add(
  'mail-and-folder',
  'The same PDF by mail and in the folder',
  'One bill, not two.',
  {
    mails: [
      {
        ref: 'it',
        from: FROM,
        subject: 'Your gas account',
        text: 'Attached.',
        files: [pdf('account.pdf', page)],
      },
    ],
    documents: [{ ref: 'doc', ...pdf('account.pdf', page) }],
    expect: { items: { it, doc: { duplicateOf: 'it' } } },
  },
);
g.add(
  'forward-same',
  'The same PDF forwarded by the person',
  'One bill, not two.',
  {
    mails: [
      {
        ref: 'it',
        at: '2026-02-28 08:00',
        from: FROM,
        subject: 'Your gas account',
        text: 'Attached.',
        files: [pdf('account.pdf', page)],
      },
      {
        ref: 'fwd',
        from: 'Robin Ellery <r.ellery@oldmail.example>',
        subject: 'Fwd: Your gas account',
        text: 'Forwarded message',
        files: [pdf('account.pdf', page)],
      },
    ],
    expect: { items: { it, fwd: { duplicateOf: 'it' } } },
  },
);

export const pdfs = g.cases;
