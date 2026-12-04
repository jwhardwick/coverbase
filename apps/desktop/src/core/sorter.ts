export type Known = { senders: Set<string>; watched: Set<string> };
export type Heading = {
  from: string;
  subject: string;
  headers: Record<string, string>;
  hasAttachment: boolean;
};

export const BULK = 6;

const WORTH_A_LOOK =
  /\b(invoice|e?-?bill|billing|due|overdue|renew\w*|premium|rates|trial|receipt|payment|charged?|price|subscription|membership|levy|direct debit|cancel\w*|refund|action (needed|required)|expir\w*|final notice|reminder|statement)\b|\$\s?\d/i;
export const LOOKED_FOR = [
  'invoice',
  'bill',
  'ebill',
  'billing',
  'due',
  'overdue',
  'renew',
  'renewal',
  'renews',
  'premium',
  'rates',
  'trial',
  'receipt',
  'payment',
  'charge',
  'charged',
  'price',
  'subscription',
  'membership',
  'levy',
  '"direct debit"',
  'cancel',
  'cancelled',
  'cancellation',
  'refund',
  'expires',
  'expired',
  'expiring',
  'reminder',
  'statement',
];

export function addressOf(from: string): string {
  return (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
}

export function worthALook(h: Heading): boolean {
  return WORTH_A_LOOK.test(h.subject);
}

export function priorityOf(h: Heading, known: Known): number {
  const address = addressOf(h.from);
  const domain = address.split('@')[1] ?? '';
  for (const w of known.watched)
    if (domain === w || domain.endsWith(`.${w}`)) return 1;
  if (known.senders.has(address)) return 2;
  if (
    Object.keys(h.headers).some((k) => k.toLowerCase() === 'list-unsubscribe')
  )
    return BULK;
  if (WORTH_A_LOOK.test(h.subject)) return 3;
  return h.hasAttachment ? 4 : 5;
}
