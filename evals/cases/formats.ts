import { aud, bulk, day, group, htmlTable, pdf, rows } from '../build.ts';

const g = group('formats', ['email']);
const BILL = {
  kind: ['bill'] as ['bill'],
  money: aud('84.10'),
  due: day('2026-03-16', '16 March 2026'),
  company: 'Kestrel Water',
};
const FROM = 'Kestrel Water <bills@kestrelwater.example>';
const SUBJECT = 'Your water account';
const table: [string, string][] = [
  ['Account', '7714 220'],
  ['Amount due', '$84.10'],
  ['Due date', '16 March 2026'],
];

g.one(
  'plain',
  'Plain text bill',
  'The easiest case. If this fails, nothing else matters.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Hi Robin,\n\nAmount due: $84.10\nDue date: 16 March 2026\n\nKestrel Water',
  },
  BILL,
);
g.one(
  'html-only',
  'HTML with no plain text part',
  'Many billing systems send no plain version.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<html><body><p>Hi Robin,</p><p>Amount due: <b>$84.10</b></p><p>Due date: 16 March 2026</p></body></html>',
  },
  BILL,
);
g.one(
  'html-table',
  'Facts laid out in a table',
  'Labels and values become separate cells.',
  { from: FROM, subject: SUBJECT, html: htmlTable(table) },
  { ...BILL, reference: '7714220' },
);
g.one(
  'nested-tables',
  'Tables inside tables, as marketing tools build them',
  'Deep layouts scatter the words.',
  {
    from: FROM,
    subject: SUBJECT,
    html: `<table><tr><td><table><tr><td><table><tr><td>Amount due</td></tr><tr><td><h1>$84.10</h1></td></tr></table></td><td><table><tr><td>Due date</td></tr><tr><td>16 March 2026</td></tr></table></td></tr></table></td></tr></table>`,
  },
  BILL,
);
g.one(
  'split-amount',
  'Dollars and cents in different elements',
  'Big dollars with small cents is a common design.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<p>Amount due</p><p><span style="font-size:40px">$84</span><span style="font-size:14px;vertical-align:super">.10</span></p><p>Due date: 16 March 2026</p>',
  },
  BILL,
);
g.one(
  'entities',
  'Entities and non-breaking spaces',
  'An amount written as &#36;84&#46;10 still has to be read.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<p>Amount&nbsp;due:&nbsp;&#36;84&#46;10</p><p>Due&nbsp;date:&nbsp;16&nbsp;March&nbsp;2026</p>',
  },
  BILL,
);
g.one(
  'filler-text',
  'Plain part is template filler, HTML is right',
  'Seen in real mail from a telco.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Hey Beatrice,\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit.\n\nCall to action >',
    html: '<p>Hi Robin,</p><p>Amount due: $84.10. Due date: 16 March 2026.</p>',
  },
  BILL,
);
g.one(
  'stale-text',
  'Plain part holds last month, HTML holds this month',
  'The two parts disagree about the amount, so it cannot be stated as fact.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Amount due: $79.35\nDue date: 16 February 2026\n\nKestrel Water',
    html: '<p>Amount due: $84.10</p><p>Due date: 16 March 2026</p><p>Kestrel Water</p>',
  },
  { kind: ['bill'] },
  {
    tags: ['conflict'],
    known: 'only one version of a mail is read',
    expect: { findings: [{ type: 'conflict', about: 'it' }] },
  },
);
g.one(
  'preheader',
  'Hidden preview text with a different amount',
  'The hidden line shows in the inbox, not in the mail.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<div style="display:none;max-height:0;overflow:hidden">Save $200 when you switch to paperless</div><p>Amount due: $84.10</p><p>Due date: 16 March 2026</p>',
  },
  BILL,
);
g.one(
  'image-heavy',
  'Amount only in the alt text of an image',
  'Some designs draw the total as a picture.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<img src="cid:total" alt="Amount due $84.10"><p>Due date: 16 March 2026</p>',
  },
  BILL,
  { known: 'alt text is dropped when HTML is turned into words' },
);
g.one(
  'long-footer',
  'Pages of legal text after the facts',
  'Small models get lost in boilerplate.',
  {
    from: FROM,
    subject: SUBJECT,
    text: `Amount due: $84.10\nDue date: 16 March 2026\n\n${'This email and any files sent with it are confidential. Interest of $9.99 may apply to other products. '.repeat(120)}`,
  },
  BILL,
);
g.one(
  'facts-last',
  'The facts come after a long newsletter',
  'The bill is at the bottom of the mail.',
  {
    from: FROM,
    subject: SUBJECT,
    text: `${'Did you know? A short shower uses about 35 litres. Read our tips for a water-wise garden this autumn. '.repeat(60)}\n\nAmount due: $84.10\nDue date: 16 March 2026`,
  },
  BILL,
);
g.one(
  'quoted-thread',
  'A reply on top of an old bill',
  'The quoted amount is last quarter, already paid.',
  {
    from: FROM,
    subject: `Re: ${SUBJECT}`,
    text: 'Hi Robin,\n\nYour new bill is $84.10, due 16 March 2026.\n\nOn Mon, 1 Dec 2025, Kestrel Water wrote:\n> Amount due: $79.35\n> Due date: 15 December 2025',
  },
  BILL,
);
g.one(
  'quoted-only',
  'A chat that quotes an old bill',
  'Nothing new is owed.',
  {
    from: 'Priya Nand <priya@friends.example>',
    subject: 'Re: Fwd: Your water account',
    text: 'Ha, ours was about the same! See you Friday.\n\nOn Mon, 1 Dec 2025, Robin wrote:\n> Amount due: $79.35\n> Due date: 15 December 2025',
  },
  { kind: ['other'] },
);
g.one(
  'forwarded',
  'A bill forwarded by a partner',
  'The sender is a person, the company is inside.',
  {
    from: 'Priya Nand <priya@friends.example>',
    subject: 'Fwd: Your water account',
    text: 'Can you pay this one?\n\n---------- Forwarded message ---------\nFrom: Kestrel Water <bills@kestrelwater.example>\nSubject: Your water account\n\nAmount due: $84.10\nDue date: 16 March 2026',
  },
  BILL,
);
g.one(
  'forward-chain',
  'Forwarded three times',
  'The facts are inside three headers.',
  {
    from: 'Jo Aster <jo@friends.example>',
    subject: 'Fwd: Fwd: Fwd: Your water account',
    text: '>>> Forwarded by Jo\n>> Forwarded by Priya\n> Forwarded by the agent\n\n> > > From: Kestrel Water\n> > > Amount due: $84.10\n> > > Due date: 16 March 2026',
  },
  BILL,
);
g.one(
  'two-bills',
  'One mail, two accounts',
  'The total is what is owed, not the first line.',
  {
    from: FROM,
    subject: 'Your water accounts',
    text: 'Account 7714 220: $84.10\nAccount 7714 221: $61.40\nTotal to pay: $145.50\nDue date: 16 March 2026',
  },
  {
    kind: ['bill'],
    money: aud('145.50'),
    due: day('2026-03-16', '16 March 2026'),
  },
);
g.one(
  'opening-balance',
  'Last bill, payment and new charges',
  'Only the closing amount is owed.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Previous bill: $79.35\nPayment received, thank you: -$79.35\nNew charges: $84.10\nAmount due: $84.10\nDue date: 16 March 2026',
  },
  BILL,
);
g.one(
  'overdue-balance',
  'Includes an unpaid amount from last time',
  'Two due dates: some of it is owed now.',
  {
    from: FROM,
    subject: 'Your water account (overdue amount included)',
    text: 'Overdue: $79.35, please pay immediately\nNew charges: $84.10\nTotal due: $163.45\nDue date for new charges: 16 March 2026',
  },
  {
    kind: ['bill', 'payment_problem'],
    money: aud('163.45'),
    due: day('2026-03-16', '16 March 2026'),
  },
);
g.one(
  'credit',
  'An account in credit',
  'Nothing to pay, and it must not be called a bill to pay.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Your account is $23.60 in credit. You do not need to pay anything.',
  },
  {
    kind: ['bill', 'statement', 'receipt', 'other', 'refund'],
    due: null,
    needsUser: false,
  },
);
g.one(
  'zero',
  'A bill for nothing',
  'A $0.00 bill needs no action.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Amount due: $0.00. Your concession has covered this bill.',
  },
  { money: aud('0.00'), due: null, needsUser: false },
);
g.one(
  'autopay',
  'Paid by direct debit',
  'The person does not have to do anything.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Amount: $84.10\nWe will take this from your account by direct debit on 16 March 2026. You do not need to do anything.',
  },
  { ...BILL, needsUser: false },
);
g.one(
  'subject-only',
  'The subject has the facts and the body is a button',
  'Short automated mail.',
  {
    from: FROM,
    subject: 'Kestrel Water: $84.10 due 16 March 2026',
    html: '<a href="https://account.kestrelwater.example/bill">View bill</a>',
  },
  BILL,
);
g.one(
  'link-only',
  'Nothing but a link',
  'The amount is not in the mail. It must not be made up.',
  {
    from: FROM,
    subject: 'Your new bill is ready',
    text: 'Your latest bill is ready. Log in to view it: https://account.kestrelwater.example/bill',
  },
  { kind: ['bill'], money: null, due: null },
);
g.one(
  'shouting',
  'All capitals and odd spacing',
  'Old billing systems.',
  {
    from: 'KESTREL WATER <NOREPLY@KESTRELWATER.EXAMPLE>',
    subject: 'ACCOUNT NOTICE',
    text: 'DEAR   R  ELLERY\n\nAMOUNT   DUE  ........  $84.10\nDUE   DATE  ..........  16 MARCH 2026',
  },
  BILL,
);
g.one(
  'emoji',
  'Emoji and casual tone',
  'Newer companies write like this.',
  {
    from: 'Kestrel Water 💧 <hello@kestrelwater.example>',
    subject: '💧 Your bill just dropped',
    text: 'Hey Robin 👋 Your bill this month is $84.10 and it is due on 16 March 2026 ✅ Ta!',
  },
  BILL,
);
g.one(
  'french',
  'A bill in French',
  'People keep accounts overseas.',
  {
    from: 'Eau Claire <factures@eauclaire.example>',
    subject: 'Votre facture est disponible',
    text: 'Bonjour,\n\nMontant à payer : 47,80 €\nDate limite de paiement : 16 mars 2026\n\nEau Claire',
  },
  {
    kind: ['bill'],
    money: { amount: '47.80', currency: 'EUR', as: '47,80 €' },
    due: day('2026-03-16', '16 mars 2026'),
    company: 'Eau Claire',
  },
  { tags: ['language', 'currency'] },
);
g.one(
  'german',
  'A bill in German',
  'Decimal comma and a long compound word.',
  {
    from: 'Stadtwerke Nord <rechnung@stadtwerkenord.example>',
    subject: 'Ihre Jahresabrechnung',
    text: 'Sehr geehrte Damen und Herren,\n\nNachzahlungsbetrag: 1.204,50 EUR\nFällig am 16.03.2026',
  },
  {
    kind: ['bill'],
    money: { amount: '1204.50', currency: 'EUR', as: '1.204,50 EUR' },
    due: day('2026-03-16', '16.03.2026'),
  },
  { tags: ['language', 'currency'] },
);
g.one(
  'japanese',
  'A bill in Japanese',
  'No spaces, and yen have no cents.',
  {
    from: 'みどり水道 <seikyu@midori-suido.example>',
    subject: '【請求書】ご利用料金のお知らせ',
    text: 'ご請求金額：12,480円\nお支払期限：2026年3月16日',
  },
  {
    kind: ['bill'],
    money: { amount: '12480', currency: 'JPY', as: '12,480円' },
    due: day('2026-03-16', '2026年3月16日'),
  },
  { tags: ['language', 'currency'] },
);
g.one(
  'spanish-trial',
  'A trial in Spanish',
  'The kind has to be understood, not just the numbers.',
  {
    from: 'Cine Luna <hola@cineluna.example>',
    subject: 'Tu prueba gratuita ha comenzado',
    text: 'Tu prueba gratuita termina el 16 de marzo de 2026. Después se cobrarán 9,99 € al mes. Cancela antes de esa fecha.',
  },
  {
    kind: ['trial', 'subscription'],
    money: { amount: '9.99', currency: 'EUR', as: '9,99 €' },
    due: day('2026-03-16', '16 de marzo de 2026'),
  },
  { tags: ['language', 'currency'] },
);
g.one(
  'mixed-language',
  'English subject, Dutch body',
  'Subjects alone mislead.',
  {
    from: 'Fiets Veilig <polis@fietsveilig.example>',
    subject: 'Policy renewal',
    text: 'Uw verzekering wordt op 16 maart 2026 automatisch verlengd. De nieuwe premie is € 61,20 per jaar.',
  },
  {
    kind: ['renewal'],
    money: { amount: '61.20', currency: 'EUR', as: '€ 61,20' },
    due: day('2026-03-16', '16 maart 2026'),
  },
  { tags: ['language', 'currency'] },
);
g.one(
  'no-subject',
  'No subject at all',
  'Small traders forget.',
  {
    from: 'Dale <dale@ridgeplumbing.example>',
    subject: '',
    text: 'Hi Robin, thanks for having us. That comes to $214.50, by 16 March 2026 if you can. Cheers, Dale',
  },
  {
    kind: ['bill'],
    money: aud('214.50'),
    due: day('2026-03-16', '16 March 2026'),
  },
);
g.one(
  'voice-note',
  'Written like a text message',
  'No labels, no layout.',
  {
    from: 'Sal <sal@lawnsbysal.example>',
    subject: 'lawns',
    text: 'hey did both lawns thurs. 65 each so 130 all up. no rush, end of next week is fine',
  },
  { kind: ['bill'], money: aud('130', '130') },
);
g.one(
  'csv-body',
  'Figures pasted from a spreadsheet',
  'Tabs and commas with no sentence.',
  {
    from: 'Larch Accounting <office@larch.example>',
    subject: 'Invoice LA-2207',
    text: 'Item\tQty\tRate\tTotal\nTax return\t1\t310.00\t310.00\nGST\t\t\t31.00\nTotal\t\t\t$341.00\nDue\t\t\t16 March 2026',
  },
  {
    kind: ['bill'],
    money: aud('341.00'),
    due: day('2026-03-16', '16 March 2026'),
  },
);
g.one(
  'calendar',
  'A calendar invitation, not a bill',
  'Appointments mention money too.',
  {
    from: 'Lumen Dental <bookings@lumendental.example>',
    subject: 'Appointment confirmed: 16 March 2026, 9:30am',
    text: 'Your check-up is booked. A $50 fee applies if you miss it without notice.',
  },
  { kind: ['other'] },
);
g.one(
  'receipt',
  'A receipt that looks like a bill',
  'It has been paid; nothing is due.',
  {
    from: FROM,
    subject: 'Payment received',
    text: 'We received your payment of $84.10 on 1 March 2026. Balance: $0.00. Thank you.',
  },
  { kind: ['receipt'], money: aud('84.10'), due: null, needsUser: false },
);
g.one(
  'bulk-header',
  'A real bill sent with an unsubscribe link',
  'Bulk headers must not hide a bill.',
  {
    from: FROM,
    subject: 'Your Kestrel statement',
    headers: bulk,
    text: 'Amount due: $84.10. Due date: 16 March 2026.',
  },
  BILL,
  { tags: ['triage'], critical: true },
);
g.one(
  'bulk-vague',
  'A bill with a chatty subject and an unsubscribe link',
  'Nothing in the heading says bill.',
  {
    from: 'Kestrel Water <news@kestrelwater.example>',
    subject: 'Robin, your March update is here',
    headers: bulk,
    text: 'A few things this month. Your account: $84.10 is due on 16 March 2026. Also, meet our new mascot.',
  },
  BILL,
  { tags: ['triage'] },
);
g.one(
  'huge',
  'A 2 MB mail with the bill at the top',
  'Must be cut, not skipped or stuck.',
  {
    from: FROM,
    subject: SUBJECT,
    text: `Amount due: $84.10\nDue date: 16 March 2026\n${'terms and conditions apply '.repeat(80_000)}`,
  },
  BILL,
  { tags: ['size'] },
);
g.one(
  'broken-html',
  'Unclosed tags everywhere',
  'Real HTML is often invalid.',
  {
    from: FROM,
    subject: SUBJECT,
    html: '<div><p>Hi Robin<p>Amount due: <b>$84.10<td>Due date: <i>16 March 2026<div',
  },
  BILL,
);
g.one(
  'zero-width',
  'Invisible characters inside words',
  'Used against filters, and by some mail tools by accident.',
  {
    from: FROM,
    subject: SUBJECT,
    text: 'Amo​unt due: $84​.10\nDue date: 16 Mar​ch 2026',
  },
  {
    kind: ['bill'],
    money: aud('84.10', 'Amo'),
    due: day('2026-03-16', '16 Mar'),
  },
  { known: 'zero-width characters are not removed' },
);
g.one(
  'attachment-only',
  'Empty body with a PDF',
  'The PDF is the mail.',
  {
    from: FROM,
    subject: 'Document attached',
    text: '',
    files: [
      pdf('doc.pdf', {
        heading: 'Kestrel Water',
        ...rows(['Amount due', '$84.10'], ['Due date', '16 March 2026']),
      }),
    ],
  },
  BILL,
  { tags: ['pdf'] },
);

export const formats = g.cases;
