import type { PageSpec, PdfSpec, Row } from './files.ts';
import type {
  Day,
  EvalCase,
  Expect,
  FileIn,
  ItemExpect,
  MailIn,
  Money,
  PaymentIn,
} from './types.ts';

export const NOW = '2026-03-02 09:00';

type Draft = Partial<
  Omit<EvalCase, 'id' | 'group' | 'title' | 'why' | 'expect'>
> & { expect: Expect };

export function group(name: string, common: string[] = []) {
  const cases: EvalCase[] = [];
  const add = (id: string, title: string, why: string, d: Draft): void => {
    cases.push({
      id: `${name}/${id}`,
      group: name,
      title,
      why,
      now: NOW,
      mails: [],
      payments: [],
      ...d,
      tags: [...common, ...(d.tags ?? [])],
    });
  };
  const one = (
    id: string,
    title: string,
    why: string,
    mail: Omit<MailIn, 'ref'>,
    it: ItemExpect,
    more: Omit<Draft, 'expect' | 'mails'> & { expect?: Expect } = {},
  ): void =>
    add(id, title, why, {
      ...more,
      mails: [{ ref: 'it', ...mail }],
      expect: { ...more.expect, items: { it } },
    });
  return { cases, add, one };
}

export const aud = (amount: string, as = `$${amount}`): Money => ({
  amount: amount.replaceAll(',', ''),
  currency: 'AUD',
  as,
});
export const cash = (amount: string, currency: string, as: string): Money => ({
  amount,
  currency,
  as,
});
export const day = (date: string, as: string): Day => ({ date, as });

export const pdf = (
  name: string,
  pages: PageSpec | PageSpec[],
  over: Omit<PdfSpec, 'pages'> & { mimeType?: string } = {},
): FileIn => {
  const { mimeType, ...spec } = over;
  return {
    name,
    ...(mimeType ? { mimeType } : {}),
    pdf: { pages: Array.isArray(pages) ? pages : [pages], ...spec },
  };
};
export const png = (
  name: string,
  page: PageSpec,
  look: PdfSpec['look'] = 'scan',
): FileIn => ({ name, mimeType: 'image/jpeg', png: { pages: [page], look } });

export const rows = (...r: Row[]): PageSpec => ({ rows: r });
export const bulk = { 'List-Unsubscribe': '<https://unsubscribe.example/x>' };
export const paid = (
  ref: string,
  on: string,
  merchant: string,
  aud: string,
  over: Partial<PaymentIn> = {},
): PaymentIn => ({ ref, on, merchant, aud, ...over });
export const monthly = (
  ref: string,
  months: string[],
  dayOfMonth: string,
  merchant: string,
  amount: string,
  over: Partial<PaymentIn> = {},
): PaymentIn[] =>
  months.map((m) =>
    paid(`${ref}-${m}`, `${m}-${dayOfMonth}`, merchant, amount, over),
  );

export const htmlTable = (r: Row[], before = '', after = ''): string =>
  `<html><body>${before}<table>${r.map(([a, b]) => `<tr><td>${a}</td><td align="right">${b}</td></tr>`).join('')}</table>${after}</body></html>`;
