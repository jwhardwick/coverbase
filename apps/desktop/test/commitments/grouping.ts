import type { Choice } from '../../src/core/commitments/actions.ts';
import type { Post } from '../../src/core/commitments/asked.ts';
import { assemble, type Built } from '../../src/core/commitments/build.ts';
import { first, paidAs, statedIn } from '../../src/core/commitments/charges.ts';
import {
  accounts,
  addressOf,
  byId,
  type Group,
  type Grouped,
  made,
  type Outsider,
  type Part,
  siteOf,
  starts,
  tidy,
} from '../../src/core/commitments/group.ts';
import type { Kind } from '../../src/core/commitments/kinds.ts';
import type { Subject } from '../../src/core/commitments/logos.ts';
import { isRegular, outgoing } from '../../src/core/commitments/rhythm.ts';
import type { Evidence } from '../../src/core/commitments/types.ts';
import { dayOf, daysBetween, ZONE } from '../../src/core/dates.ts';
import type { Payment } from '../../src/core/types.ts';

export type Ask = { company: string; merchant: string };
type Same = (company: string, merchant: string) => boolean | null;

const NEAR_DAYS = 5;
const SHORTEST = 3;
const SHARED = new Set([
  'gmail',
  'googlemail',
  'outlook',
  'hotmail',
  'live',
  'icloud',
  'me',
  'yahoo',
  'bigpond',
  'optusnet',
  'proton',
  'protonmail',
]);

export function build({
  evidence,
  same = () => null,
  ...rest
}: {
  evidence: Evidence[];
  payments: Payment[];
  choices: Choice[];
  same?: Same;
  kind?: (s: Subject) => Kind | null;
  conversation?: (id: string) => Post[];
  nowIs?: (id: string) => string;
  now: number;
  bankSeenTo: number;
}): Built & { ask: Ask[] } {
  const { ask, ...grouped } = groupAll(evidence, rest.payments, same);
  return { ...assemble(grouped, evidence, rest), ask };
}

export function groupAll(
  evidence: Evidence[],
  payments: Payment[],
  same: Same,
): Grouped & { ask: Ask[] } {
  const items = [...evidence].sort(
    (a, b) => a.at - b.at || byId(a.itemId, b.itemId),
  );
  const paid = outgoing(payments).sort(
    (a, b) => a.createdAt - b.createdAt || byId(a.id, b.id),
  );
  const outsiders: Outsider[] = [];
  const groups: Group[] = [];
  const loose: Payment[] = [];
  for (const company of companies(items, paid)) {
    const home = company.items.map(homeOf).find((d) => d !== null);
    const insiders = company.items.filter((i) => {
      const site = i.from === null ? null : siteOf(i.from);
      const ok = !home || i.from === null || site?.domain === home;
      if (!ok) outsiders.push({ itemId: i.itemId, why: 'other_sender' });
      return ok;
    });
    for (const part of accounts(insiders, company.payments, outsiders)) {
      if (isRegular(part.payments) || part.items.some(starts))
        groups.push(made(part.items, part.payments));
      else loose.push(...part.payments);
    }
  }
  const ask = adopt(groups, loose, same);
  groups.sort((a, b) => byId(a.id, b.id));
  return {
    groups,
    outsiders: outsiders.sort((a, b) => byId(a.itemId, b.itemId)),
    ask,
  };
}

function companies(items: Evidence[], payments: Payment[]): Part[] {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let root = k;
    while (parent.has(root) && parent.get(root) !== root)
      root = parent.get(root)!;
    return root;
  };
  const join = (keys: string[]) => {
    for (const k of keys) if (!parent.has(k)) parent.set(k, k);
    const roots = keys.map(find);
    for (const r of roots) parent.set(r, roots[0]!);
  };
  const itemKeys = items.map((i) => namesOf(i));
  const labels = new Set(itemKeys.flat().filter((k) => k.startsWith('l:')));
  const payKeys = payments.map((p) => {
    const name = tidy(p.description);
    return labels.has(`l:${name}`) ? [`n:${name}`, `l:${name}`] : [`n:${name}`];
  });
  for (const keys of [...itemKeys, ...payKeys]) join(keys);
  const parts = new Map<string, Part>();
  const at = (k: string) => {
    const root = find(k);
    if (!parts.has(root)) parts.set(root, { items: [], payments: [] });
    return parts.get(root)!;
  };
  items.forEach((i, n) => {
    at(itemKeys[n]![0]!).items.push(i);
  });
  payments.forEach((p, n) => {
    at(payKeys[n]![0]!).payments.push(p);
  });
  return [...parts.values()];
}

function namesOf(i: Evidence): string[] {
  const company = tidy(first(i, 'company')?.text ?? '');
  const display = tidy((i.from ?? '').replace(/<.*$/, '').replaceAll('"', ''));
  const site = i.from === null ? null : siteOf(i.from);
  const own =
    site !== null && site.label.length >= SHORTEST && !SHARED.has(site.label);
  const keys: string[] = [];
  if (company.length >= SHORTEST) {
    keys.push(`n:${company}`);
    const theirs = own && company.includes(site.label);
    if (
      display.length >= SHORTEST &&
      (company.includes(display) ||
        display.includes(company) ||
        (theirs && display.includes(site.label)))
    )
      keys.push(`n:${display}`);
    if (theirs) keys.push(`d:${site.domain}`, `l:${site.label}`);
  } else if (site) {
    keys.push(`a:${addressOf(i.from!).toLowerCase()}`);
    if (own) keys.push(`d:${site.domain}`, `l:${site.label}`);
    if (own && display.includes(site.label)) keys.push(`n:${display}`);
  } else if (display.length >= SHORTEST) keys.push(`n:${display}`);
  return keys.length ? keys : [`i:${i.itemId}`];
}

function homeOf(i: Evidence): string | null {
  const site = i.from === null ? null : siteOf(i.from);
  const name = tidy(
    first(i, 'company')?.text ?? (i.from ?? '').replace(/<.*$/, ''),
  );
  return site &&
    site.label.length >= SHORTEST &&
    !SHARED.has(site.label) &&
    name.includes(site.label)
    ? site.domain
    : null;
}

function adopt(groups: Group[], loose: Payment[], same: Same): Ask[] {
  const ask: Ask[] = [];
  const claimed = new Set<string>();
  for (const g of [...groups].sort((a, b) => byId(a.id, b.id))) {
    if (g.payments.length > 0) continue;
    const found = new Set<string>();
    for (const i of g.items) {
      const s = statedIn(i);
      if (!s?.money || s.date === null) continue;
      const close = loose.filter(
        (p) =>
          !claimed.has(p.description) &&
          paidAs(p, s.money!.currency) === s.money!.cents &&
          Math.abs(daysBetween(s.date!, dayOf(p.createdAt, ZONE))) <= NEAR_DAYS,
      );
      if (close.length === 1) found.add(close[0]!.description);
    }
    for (const merchant of [...found].sort()) {
      const answer = same(g.company, merchant);
      if (answer === null) ask.push({ company: g.company, merchant });
      if (!answer) continue;
      claimed.add(merchant);
      const theirs = loose.filter((p) => p.description === merchant);
      const at = groups.indexOf(g);
      groups[at] = { ...made(g.items, theirs), company: g.company };
      break;
    }
  }
  return ask;
}
