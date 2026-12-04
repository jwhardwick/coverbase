import { siteOf } from '../commitments/group.ts';
import { addressOf } from '../sorter.ts';
import { type Candidate, dayOf, moneyOf } from './candidates.ts';
import type { Found, Lookup } from './lookup.ts';

export type ToolCall = {
  id: string;
  function: { name: string; arguments: string };
};
export type Turn = {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
};
export type Chat = (request: {
  messages: Turn[];
  tools: unknown[];
  tool_choice: unknown;
}) => Promise<Turn>;

export type Evidence = { mailId: string; quote: string; found: boolean };
export type Verdict = {
  recurring: boolean;
  what: string;
  every: string | null;
  amount: string | null;
  status: 'active' | 'cancelled' | 'unknown';
  reason: string;
  evidence: Evidence[];
  grounded: boolean;
  forced: boolean;
  turns: number;
  trail: string[];
  mails: string[];
  sender: string | null;
};

const TURNS = 8;
const STATUS_TURNS = 3;
const LOOK_BACK_DAYS = 45;
const HISTORY_DAYS = 395;
const GATHERED = 5;
const BILL_WORDS =
  'invoice OR bill OR renewal OR renew OR receipt OR premium OR subscription OR membership OR payment';
const DAY = 86_400_000;
const END_WORDS =
  'cancel OR cancelled OR cancellation OR "not renew" OR "auto-renew" OR expired OR "has ended"';
const SHARED = /^(gmail|googlemail|outlook|hotmail|yahoo|icloud|me|live)\./;
const SHOWN_PAYMENTS = 24;
const EVERY = ['week', 'fortnight', 'month', 'quarter', 'year', 'other'];
const PROVES =
  /\b(renew\w*|subscri\w*|membership|invoice|e-?bill|bill|receipt|plan|premium|levy|rates|direct debit|policy|voucher|recharge)\b|[$€£]\s?\d/i;
const ENDS =
  /\b(cancel\w*|not renew|won't renew|turn(ed)? off your auto-renew|auto-renew is off|expired|terminated|has ended|will end)\b/i;

const INSTRUCTIONS = `You decide whether a payee on someone's bank statement is a recurring commitment: a subscription, membership, insurance, utility, rent, loan, phone plan or other bill that is charged again and again on a schedule.

Ordinary spending is not one, however often it happens: supermarkets, restaurants, cafes, fuel, fares, tolls, shops, one-off orders and donations made now and then.

Two things to weigh:
- The same amount on nearly the same date, month after month or year after year, is strong evidence by itself, even from a company that also sells one-off things.
- A shop can sell something that renews: a yearly prepaid phone plan, a club membership, a licence. When about the same amount went to a shop a year apart, find what each order was for before you answer. If both were for the same plan or membership, it is recurring.

You are given the payee and its payments. You can look in the person's mailbox:
- search_mail takes a Gmail search and shows the sender, subject and date of the newest matches. Search by the company's name, and narrow with after:YYYY/MM/DD and before:YYYY/MM/DD a few days either side of a payment's date. Useful words: renew, renewal, membership, subscription, invoice, receipt, plan, cancel.
- read_mail shows the text of one mail. Use it only when a subject is not enough.

You have few lookups, and each reply says how many are left. Stop as soon as you can answer:
- If the payee is plainly ordinary spending, call verdict at once, without searching.
- If one subject or mail confirms what is paid for, call verdict then. Do not look for more.
- If two searches show nothing useful, call verdict from the payments alone.

Finish by calling verdict. In evidence, copy words exactly as they appear in a subject or a mail you were shown, with that mail's id. Choose words that show what is paid for or that it renews, not a newsletter or a greeting. Give no evidence you were not shown. Set status to cancelled only if a mail says it was cancelled or will not renew, and quote those words.

In company_mail, give the email address the company itself writes from, copied from a From you were shown. Mail about this payment from someone else is not the company's: a bank saying a payment went or failed, a payment service, a marketplace, a newsletter. If that is all you saw, give null.`;

const STATUS_INSTRUCTIONS = `You decide whether a recurring payment has been cancelled.

You are shown mail from the company, sent since about the last payment, that mentions cancelling or not renewing. Most such mail is about something else: an order that was cancelled, how to cancel, a booking, marketing.

If a subject may be about this payment ending, read that mail. Then call status. Say cancelled only when a mail says this payment was cancelled, has ended or will not renew, and quote those words exactly with that mail's id. Otherwise say it is not cancelled.`;

type Tool = {
  type: string;
  function: { name: string } & Record<string, unknown>;
};

const TOOLS: Tool[] = [
  {
    type: 'function',
    function: {
      name: 'search_mail',
      description:
        'Search the mailbox with Gmail search syntax. Returns sender, subject and date of the newest matches.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_mail',
      description: 'Read the text of one mail by its id.',
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'verdict',
      description: 'Give the final answer for this payee.',
      parameters: {
        type: 'object',
        properties: {
          recurring: { type: 'boolean' },
          what: {
            type: 'string',
            description: 'What is paid for, in a few words.',
          },
          every: { type: ['string', 'null'], enum: [...EVERY, null] },
          amount: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['active', 'cancelled', 'unknown'] },
          evidence: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                mail_id: { type: 'string' },
                quote: { type: 'string' },
              },
              required: ['mail_id', 'quote'],
            },
          },
          reason: { type: 'string' },
          company_mail: { type: ['string', 'null'] },
        },
        required: [
          'recurring',
          'what',
          'every',
          'amount',
          'status',
          'evidence',
          'reason',
          'company_mail',
        ],
      },
    },
  },
];

const STATUS_TOOLS: Tool[] = [
  TOOLS[1]!,
  {
    type: 'function',
    function: {
      name: 'status',
      description: 'Say whether the payment has been cancelled.',
      parameters: {
        type: 'object',
        properties: {
          cancelled: { type: 'boolean' },
          mail_id: { type: ['string', 'null'] },
          quote: { type: ['string', 'null'] },
        },
        required: ['cancelled', 'mail_id', 'quote'],
      },
    },
  },
];

const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

export function describe(c: Candidate, today: string): string {
  const shown = c.payments.slice(-SHOWN_PAYMENTS);
  return [
    `Today is ${today}.`,
    `Payee on the bank statement: ${c.payee}`,
    `Why it was picked: ${c.why}.`,
    `Payments${shown.length < c.payments.length ? ` (the last ${shown.length} of ${c.payments.length})` : ''}:`,
    ...shown.map((p) => `${dayOf(p.createdAt)}  ${moneyOf(p)}`),
    c.others
      ? `There are ${c.others} other payments to this payee, of other amounts.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

type Shown = {
  texts: Map<string, string[]>;
  senders: Map<string, string>;
};
type Ended = {
  args: Record<string, unknown>;
  turns: number;
  forced: boolean;
};

async function converse(
  messages: Turn[],
  tools: Tool[],
  final: string,
  turns: number,
  chat: Chat,
  mail: Lookup,
  shown: Shown,
  note: (line: string) => void,
): Promise<Ended> {
  const saw = (id: string, from: string, text: string) => {
    shown.senders.set(id, from);
    shown.texts.set(id, [...(shown.texts.get(id) ?? []), plain(text)]);
  };
  for (let turn = 1; turn <= turns; turn++) {
    const last = turn === turns;
    const answer = await chat({
      messages,
      tools,
      tool_choice: last
        ? { type: 'function', function: { name: final } }
        : 'auto',
    });
    messages.push({
      role: 'assistant',
      content: answer.content ?? '',
      ...(answer.tool_calls?.length ? { tool_calls: answer.tool_calls } : {}),
    });
    if (!answer.tool_calls?.length) {
      messages.push({
        role: 'user',
        content: `Call ${final} with your answer.`,
      });
      continue;
    }
    for (const call of answer.tool_calls) {
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(call.function.arguments || '{}');
      } catch {
        args = {};
      }
      const left = turns - 1 - turn;
      const reply = (content: string) =>
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: `${content}\n\n${left > 0 ? `Lookups left: ${left}.` : `No lookups left. Call ${final} now.`}`,
        });
      const allowed = tools.some((t) => t.function.name === call.function.name);
      if (call.function.name === final) {
        return { args, turns: turn, forced: last };
      }
      if (allowed && call.function.name === 'search_mail') {
        const query = String(args.query ?? '');
        try {
          const { total, mails } = await mail.search(query);
          for (const m of mails) saw(m.id, m.from, `${m.from} ${m.subject}`);
          note(`search "${query}": ${total} found`);
          reply(listed(total, mails));
        } catch (e) {
          note(`search "${query}": failed`);
          reply(`The search failed: ${e instanceof Error ? e.message : e}`);
        }
      } else if (allowed && call.function.name === 'read_mail') {
        const id = String(args.id ?? '');
        const m = await mail.read(id).catch(() => null);
        if (!m) {
          note(`read ${id}: not found`);
          reply('No mail has that id.');
          continue;
        }
        saw(m.id, m.from, `${m.from} ${m.subject}`);
        saw(m.id, m.from, m.text);
        note(`read "${m.subject}"`);
        reply(
          `From: ${m.from}\nDate: ${m.date}\nSubject: ${m.subject}\n\n${m.text}`,
        );
      } else {
        reply('There is no such tool.');
      }
    }
  }
  return { args: {}, turns, forced: true };
}

const listed = (total: number, mails: Found[]): string =>
  total === 0
    ? 'No mail found.'
    : `${Number.isFinite(total) ? total : `More than ${mails.length}`} found. The newest ${mails.length}:\n${mails
        .map((m) => `id ${m.id} | ${m.date} | ${m.from} | ${m.subject}`)
        .join('\n')}`;

export async function investigate(
  c: Candidate,
  today: string,
  chat: Chat,
  mail: Lookup,
  say: (line: string) => void = () => {},
): Promise<Verdict> {
  const shown: Shown = { texts: new Map(), senders: new Map() };
  const trail: string[] = [];
  const note = (line: string) => {
    trail.push(line);
    say(line);
  };
  const ended = await converse(
    [
      { role: 'system', content: INSTRUCTIONS },
      { role: 'user', content: describe(c, today) },
    ],
    TOOLS,
    'verdict',
    TURNS,
    chat,
    mail,
    shown,
    note,
  );
  const verdict = settle(c, ended.args, shown, {
    forced: ended.forced,
    turns: ended.turns,
    trail,
  });
  if (!verdict.recurring || !verdict.grounded) return verdict;
  const who = verdict.sender
    ? `from:${verdict.sender}`
    : `"${c.payee
        .replace(/^[A-Z]{2} \*/, '')
        .replace(/[",]/g, ' ')
        .trim()}"`;
  if (
    verdict.status !== 'cancelled' &&
    !(await stillGoing(c, who, verdict, chat, mail, shown, note))
  )
    verdict.status = 'cancelled';
  if (verdict.sender)
    verdict.mails = await gather(who, verdict, today, mail, shown, note);
  return verdict;
}

export function hostOf(from: string): string | null {
  const address = addressOf(from);
  const host = /@([^@\s>]+)$/.exec(address)?.[1];
  if (!host || !siteOf(address)) return null;
  return SHARED.test(host) ? address : host;
}

export function sameSender(a: string | null, b: string | null): boolean {
  return (
    a !== null &&
    b !== null &&
    (a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`))
  );
}

export function senderOf(from: string): string | null {
  const address = addressOf(from);
  const domain = siteOf(address)?.domain;
  if (!domain) return null;
  return SHARED.test(domain) ? address : domain;
}

async function gather(
  who: string,
  verdict: Verdict,
  today: string,
  mail: Lookup,
  shown: Shown,
  note: (line: string) => void,
): Promise<string[]> {
  const since = dayOf(Date.parse(today) - HISTORY_DAYS * DAY);
  const query = `${who} (${BILL_WORDS}) after:${since.replaceAll('-', '/')}`;
  const found = await mail.search(query).catch(() => null);
  note(`gather "${query}": ${found ? found.total : 'failed'}`);
  const proving = verdict.evidence
    .filter(
      (e) =>
        e.found &&
        sameSender(hostOf(shown.senders.get(e.mailId) ?? ''), verdict.sender),
    )
    .map((e) => e.mailId);
  return [
    ...new Set([
      ...proving,
      ...(found?.mails ?? []).slice(0, GATHERED).map((m) => m.id),
    ]),
  ];
}

async function stillGoing(
  c: Candidate,
  who: string,
  verdict: Verdict,
  chat: Chat,
  mail: Lookup,
  shown: Shown,
  note: (line: string) => void,
): Promise<boolean> {
  const lastPaid = c.payments.at(-1)?.createdAt ?? 0;
  const query = `${who} (${END_WORDS}) after:${dayOf(lastPaid - LOOK_BACK_DAYS * DAY).replaceAll('-', '/')}`;
  let found: Awaited<ReturnType<Lookup['search']>>;
  try {
    found = await mail.search(query);
  } catch {
    note(`still going? search "${query}": failed`);
    return true;
  }
  note(`still going? search "${query}": ${found.total} found`);
  if (found.total === 0) return true;
  for (const m of found.mails) {
    shown.senders.set(m.id, m.from);
    shown.texts.set(m.id, [
      ...(shown.texts.get(m.id) ?? []),
      plain(`${m.from} ${m.subject}`),
    ]);
  }
  const ended = await converse(
    [
      { role: 'system', content: STATUS_INSTRUCTIONS },
      {
        role: 'user',
        content: `The payment: ${verdict.what} (bank payee "${c.payee}"), every ${verdict.every ?? 'so often'}, last paid ${dayOf(lastPaid)}.\n\nMail since then that mentions cancelling or not renewing:\n${listed(found.total, found.mails)}`,
      },
    ],
    STATUS_TOOLS,
    'status',
    STATUS_TURNS,
    chat,
    mail,
    shown,
    note,
  );
  const quote = String(ended.args.quote ?? '');
  const wanted = plain(quote);
  const proven =
    ended.args.cancelled === true &&
    wanted.length > 0 &&
    ENDS.test(quote) &&
    (shown.texts.get(String(ended.args.mail_id ?? '')) ?? []).some((text) =>
      text.includes(wanted),
    );
  if (proven) {
    verdict.evidence.push({
      mailId: String(ended.args.mail_id),
      quote,
      found: true,
    });
    note(`cancelled: "${quote}"`);
  }
  return !proven;
}

function settle(
  c: Candidate,
  args: Record<string, unknown>,
  shown: Shown,
  run: { forced: boolean; turns: number; trail: string[] },
): Verdict {
  const seen = shown.texts;
  const claimed =
    typeof args.company_mail === 'string' ? hostOf(args.company_mail) : null;
  const sender =
    claimed &&
    [...shown.senders.values()].some((from) => hostOf(from) === claimed)
      ? claimed
      : null;
  const given = Array.isArray(args.evidence) ? args.evidence : [];
  const evidence: Evidence[] = given.map((e: Record<string, unknown>) => {
    const mailId = String(e?.mail_id ?? '');
    const quote = String(e?.quote ?? '');
    const wanted = plain(quote);
    return {
      mailId,
      quote,
      found:
        wanted.length > 0 &&
        (seen.get(mailId) ?? []).some((text) => text.includes(wanted)),
    };
  });
  const proven = evidence.some((e) => e.found && PROVES.test(e.quote));
  const ended = evidence.some((e) => e.found && ENDS.test(e.quote));
  const silent = Object.keys(args).length === 0;
  const recurring = args.recurring === true || (silent && c.steady);
  const said = args.status;
  return {
    recurring,
    what: String(args.what ?? (silent ? c.payee : '')),
    every:
      typeof args.every === 'string' && EVERY.includes(args.every)
        ? args.every
        : null,
    amount: typeof args.amount === 'string' ? args.amount : null,
    status:
      said === 'cancelled' && ended
        ? 'cancelled'
        : said === 'active' || (silent && recurring)
          ? 'active'
          : 'unknown',
    reason: String(args.reason ?? ''),
    evidence,
    grounded: !recurring || proven || c.steady,
    mails: [],
    sender,
    ...run,
  };
}
