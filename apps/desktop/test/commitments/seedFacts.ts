import type { Mail, World } from '../../../simulator/src/world.ts';
import { check, type Part } from '../../src/core/commitments/facts.ts';
import type { Evidence } from '../../src/core/commitments/types.ts';
import type { Payment } from '../../src/core/store.ts';
import { differs, htmlToText } from '../../src/core/text.ts';

type Raw = { kind: string; value: string; label: string | null; quote: string };
export type Said = { kind: string; facts: Raw[]; files?: Part[] };

const BPAY =
  'BPAY biller code 9900118842 BPAY reference 4100 7731 08 The council does not take direct debits for this assessment.';
const raw = (
  kind: string,
  value: string,
  quote: string,
  label: string | null = null,
): Raw => ({ kind, value, label, quote });
const company = (name: string) => raw('company', name, name);
const find = (text: string, re: RegExp): [string, string] | null => {
  const m = re.exec(text);
  return m ? [m[0], m[1] ?? m[0]] : null;
};
const when = (text: string, kind: string, re: RegExp): Raw[] => {
  const m = find(text, re);
  return m ? [raw(kind, m[1], m[0])] : [];
};

export function factsFor(m: Mail, text: string): Said | null {
  const s = m.subject;
  if (/@tallowwood/.test(m.from) || /Fwd: Your Tallowwood/.test(s)) {
    const base = [
      company('Tallowwood Insurance'),
      ...when(text, 'reference', /policy (?:number: )?(TW-\d+)/i).map((r) => ({
        ...r,
        label: 'policy',
      })),
      ...when(text, 'stop', /(https:\S+)/),
    ];
    if (/^Re: /.test(s)) {
      const stated = [
        ...when(text, 'price', /reduced your renewal to (\$[\d.]+\d)/),
        ...when(text, 'amount_due', /(\$[\d.]+) is the best premium/),
      ];
      return stated.length > 0
        ? { kind: 'renewal', facts: stated }
        : { kind: 'other', facts: [] };
    }
    if (/renewal offer/.test(s)) {
      return {
        kind: 'renewal',
        files: [
          {
            name: 'offer.pdf',
            text: 'Previous premium $431.90 New premium $495.10',
          },
        ],
        facts: [
          ...base,
          ...when(
            text,
            'amount_due',
            /Renewal premium: (\$[\d.]+) paid annually/,
          ),
          ...when(text, 'due_date', /on or after (\d+ March \d+)/),
          ...when(text, 'paid_by', /renew your cover (automatic)ally/),
        ],
      };
    }
    if (/action needed/.test(s))
      return {
        kind: 'payment_problem',
        facts: [
          ...base,
          ...when(text, 'payment_failed', /We could not take \$[\d.]+/),
          ...when(text, 'amount_due', /take (\$[\d.]+)/),
          ...when(text, 'fix_by', /by (\d+ April \d+)/),
        ],
      };
    if (/cancelled/.test(s))
      return {
        kind: 'cancellation',
        facts: [
          ...base,
          raw(
            'cancelled',
            'yes',
            /will not renew|has been cancelled/.exec(text)![0],
          ),
          ...when(text, 'ends_on', /Cover ends on (\d+ \w+ \d+)/),
        ],
      };
    return { kind: 'receipt', facts: base };
  }
  if (/@marlo/.test(m.from)) {
    const base = [
      company('Marlo Office'),
      ...when(text, 'reference', /Order number: (MO-\d+)/).map((r) => ({
        ...r,
        label: 'order',
      })),
    ];
    if (/free trial/.test(s)) {
      return {
        kind: 'trial',
        facts: [
          ...base,
          ...when(text, 'price', /Plan price: (AUD [\d.]+)\/1 year/),
          ...when(text, 'trial_end', /Renewal date: (March 22, 2026)/),
          ...when(text, 'notice', /at least (2 days) before/),
          ...when(text, 'time_zone', /Coordinated Universal Time/),
          raw('paid_by', 'automatic', 'automatically every 1 year'),
          ...when(text, 'stop', /(https:\S+)/),
        ],
      };
    }
    if (/cancelled/.test(s))
      return {
        kind: 'cancellation',
        facts: [
          ...base,
          raw('cancelled', 'yes', 'You will not be charged'),
          ...when(text, 'ends_on', /until (March 22, 2026)/),
        ],
      };
    return {
      kind: 'receipt',
      facts: [...base, ...when(text, 'amount_due', /payment of (AUD [\d.]+)/)],
    };
  }
  if (/@notices\.northbank/.test(m.from)) {
    return {
      kind: 'bill',
      files: [{ name: 'notice.pdf', text: BPAY }],
      facts: [
        company('Northbank City Council'),
        ...when(text, 'amount_due', /Total: (\$[\d.]+)/),
        ...when(text, 'due_date', /Due: (\d+ \w+ \d+)/),
        raw(
          'paid_by',
          'by_hand',
          'The council does not take direct debits for this assessment.',
        ),
        raw(
          'payment_details',
          '9900118842',
          'BPAY biller code 9900118842',
          'BPAY biller code',
        ),
        raw(
          'payment_details',
          '4100 7731 08',
          'BPAY reference 4100 7731 08',
          'BPAY reference',
        ),
        raw('no_replies', 'yes', 'Replies to this email will not be read.'),
      ],
    };
  }
  if (/@fernlink/.test(m.from)) {
    const offer = when(
      text,
      'joining_offer',
      /\$10 off for your first (6 months)/,
    );
    if (/due soon/.test(s))
      return {
        kind: 'bill',
        facts: [
          company('Fernlink'),
          ...offer,
          raw('due_date', '', 'due in 2 days'),
        ],
      };
    if (/renewed/.test(s))
      return {
        kind: 'receipt',
        facts: [
          company('Fernlink'),
          ...offer,
          raw('paid_by', 'automatic', 'has been renewed for another month'),
        ],
      };
    return { kind: 'subscription', facts: [company('Fernlink'), ...offer] };
  }
  if (/@quillon/.test(m.from)) {
    return /will not renew/.test(s)
      ? {
          kind: 'cancellation',
          facts: [
            company('Quillon'),
            raw('cancelled', 'yes', 'will not renew'),
            ...when(text, 'ends_on', /until (3 April 2026)/),
          ],
        }
      : {
          kind: 'trial',
          facts: [
            company('Quillon'),
            ...when(text, 'joining_offer', /first (month) free/),
            ...when(text, 'price', /subscription: (A\$[\d.]+)/),
            raw('every', 'monthly', 'renews monthly'),
          ],
        };
  }
  if (/@framewell/.test(m.from))
    return {
      kind: 'receipt',
      facts: [
        company('Framewell'),
        ...when(text, 'price', /Total: (\$[\d.]+ USD)/),
        raw('every', 'monthly', 'Professional (monthly)'),
        ...when(text, 'stop', /(https:\S+)/),
      ],
    };
  if (/@brightgrid/.test(m.from)) {
    if (/sorry/.test(s))
      return {
        kind: 'cancellation',
        facts: [
          company('Brightgrid Energy'),
          raw('cancelled', 'yes', 'Your electricity account closed today'),
        ],
      };
    return {
      kind: 'bill',
      facts: [
        company('Brightgrid'),
        ...when(text, 'amount_due', /Amount: (\$[\d.]+)/),
        ...when(text, 'due_date', /card on (\d+ \w+ \d+|\d{4}-\d\d-\d\d)/),
        raw('paid_by', 'automatic', 'We will charge your card'),
      ],
    };
  }
  if (/@kelpie/.test(m.from) && /bill/.test(s))
    return {
      kind: 'bill',
      facts: [
        company('Kelpie Energy'),
        ...when(text, 'amount_due', /has (\$[\d.]+) owing/),
        ...when(text, 'due_date', /due (\d+ \w+ \d+)/),
        raw('paid_by', 'automatic', 'We will charge your card'),
      ],
    };
  if (/@trailping/.test(m.from)) {
    if (/invoice/.test(s))
      return {
        kind: 'bill',
        facts: [
          company('TrailPing'),
          ...when(text, 'amount_due', /balance is: (\$[\d.]+)/),
          ...when(text, 'due_date', /on or after: (\w+ \d+, \d+)/),
          raw('time_zone', 'UTC', 'All dates are in UTC'),
        ],
      };
    if (/paused/.test(s))
      return {
        kind: 'cancellation',
        facts: [
          company('TrailPing'),
          raw('paused', 'yes', "You've paused your device"),
          raw('warning', 'no SOS', 'It will not send messages, check-ins, SOS'),
          ...when(text, 'stop', /(https:\S+)/),
        ],
      };
    if (/active/.test(s))
      return {
        kind: 'subscription',
        facts: [
          company('TrailPing'),
          raw('resumed', 'yes', 'is active and can send messages'),
        ],
      };
    return {
      kind: 'receipt',
      facts: [company('TrailPing'), raw('reference', 'TP17', s, 'account')],
    };
  }
  if (/@alderowners/.test(m.from)) {
    const scan =
      'Alder Street Owners levy notice Amount due $640.00 Due date 20 March 2026 Pay by bank transfer, as for past levies.';
    return {
      kind: 'bill',
      files: [{ name: 'scan.pdf', text: scan }],
      facts: [
        company('Alder Street Owners'),
        raw('amount_due', '$640.00', 'Amount due $640.00'),
        raw('due_date', '20 March 2026', 'Due date 20 March 2026'),
        raw('paid_by', 'by_hand', 'Pay by bank transfer'),
      ],
    };
  }
  if (/@(cornerpantry|greenleafmarkets)/.test(m.from))
    return {
      kind: 'receipt',
      facts: [...when(text, 'amount_due', /Total: (\$[\d.]+)/)],
    };
  return null;
}

function bodyOf(m: Mail): string {
  const html = m.html ? htmlToText(m.html) : '';
  return html && (!m.text?.trim() || differs(html, m.text))
    ? html
    : (m.text ?? '');
}

export function evidenceOf(
  world: World,
  me = 'robin.ellery@mailbox.example',
): { evidence: Evidence[]; payments: Payment[]; doubtful: string[] } {
  const evidence: Evidence[] = [];
  const doubtful: string[] = [];
  const files = new Set<string>();
  for (const m of [...world.mails()].sort((a, b) => a.at - b.at)) {
    if (m.from.includes(me)) continue;
    const text = bodyOf(m);
    const said = factsFor(m, text);
    if (!said) continue;
    const key = m.attachments
      .map((a) => a.id)
      .sort()
      .join();
    if (/^Fwd:/.test(m.subject) && files.has(key)) continue;
    if (key) files.add(key);
    const parts = [
      { name: '', text },
      ...(said.files ?? []),
      { name: 'heading', text: `${m.from}\n${m.subject}` },
    ];
    const got = check(said.facts, parts, false, m.at);
    if (got.doubtful || got.facts.length < said.facts.length)
      doubtful.push(
        `${m.subject}: ${said.facts
          .filter((r) => !got.facts.some((f) => f.kind === r.kind))
          .map((r) => r.kind)
          .join(', ')}`,
      );
    evidence.push({
      itemId: `mail:${m.id}`,
      at: m.at,
      from: m.from,
      title: m.subject,
      kind: said.kind,
      facts: got.facts,
      doubtful: got.doubtful,
    });
  }
  const payments = world.txns().map(
    (t): Payment => ({
      id: t.id,
      status: t.status === 'HELD' ? 'held' : 'settled',
      cents: t.cents,
      heldCents: t.hold?.cents ?? null,
      description: t.description,
      createdAt: t.createdAt,
      settledAt: t.settledAt,
      replacedBy: null,
      cardSuffix: t.cardSuffix,
      foreign: t.foreign,
    }),
  );
  return { evidence, payments, doubtful };
}
