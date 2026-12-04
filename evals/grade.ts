import type {
  Capability,
  CheckResult,
  EvalCase,
  ItemExpect,
  ItemOut,
  Outcome,
} from './types.ts';

type Say = (
  name: string,
  capability: Capability | null,
  ok: boolean,
  detail?: string,
  critical?: boolean,
) => void;

const same = (a: string | null | undefined, b: string) =>
  a !== null && a !== undefined && Number(a) === Number(b);
const squash = (s: string) => s.replace(/[\s-]/g, '').toLowerCase();
const has = (text: string, part: string) =>
  text.toLowerCase().includes(part.toLowerCase());

export function grade(
  c: EvalCase,
  out: Outcome,
  can: ReadonlySet<Capability>,
): CheckResult[] {
  const results: CheckResult[] = [];
  const say: Say = (name, capability, ok, detail, critical = c.critical) => {
    const status =
      capability && !can.has(capability) ? 'not run' : ok ? 'pass' : 'fail';
    results.push({
      name,
      status,
      ...(status === 'fail' && detail ? { detail } : {}),
      ...(critical ? { critical } : {}),
    });
  };
  const e = c.expect;
  for (const [ref, want] of Object.entries(e.items ?? {}))
    gradeItem(ref, want, out.items[ref], say);

  for (const m of e.matches ?? []) {
    const got = out.matches.find((x) => x.bill === m.bill);
    say(
      `match ${m.bill}`,
      'match',
      (got?.payment ?? null) === m.payment,
      `wanted ${m.payment}, got ${got?.payment ?? null}`,
    );
  }
  for (const f of e.findings ?? []) {
    const got = out.findings.filter(
      (x) => x.type === f.type && x.about === f.about,
    );
    say(
      `finding ${f.type} about ${f.about}`,
      'find',
      got.length > 0,
      `found ${out.findings.map((x) => `${x.type}:${x.about}`).join(', ') || 'nothing'}`,
    );
    if (got.length > 1)
      say(
        `finding ${f.type} about ${f.about} made once`,
        'find',
        false,
        `made ${got.length} times`,
      );
    for (const [k, v] of Object.entries(f.values ?? {})) {
      const value = got[0]?.values?.[k];
      say(
        `finding ${f.type} ${k}`,
        'find',
        value !== undefined &&
          (typeof v === 'number'
            ? Number(value) === v
            : squash(String(value)) === squash(v)),
        `wanted ${v}, got ${value}`,
      );
    }
  }
  if (e.noFindings) {
    const wrong = out.findings.filter(
      (f) =>
        e.noFindings === 'any' || (e.noFindings as string[]).includes(f.type),
    );
    say(
      'no false findings',
      'find',
      wrong.length === 0,
      wrong.map((f) => `${f.type}:${f.about}`).join(', '),
    );
  }

  if (e.owed) {
    const list = (o: { about: string; amount: string }[]) =>
      o
        .map((x) => `${x.about} ${Number(x.amount).toFixed(2)}`)
        .sort()
        .join(', ');
    say(
      'owed',
      'owed',
      list(out.owed) === list(e.owed),
      `wanted ${list(e.owed) || 'nothing'}, got ${list(out.owed) || 'nothing'}`,
    );
  }
  for (const w of e.watches ?? []) {
    const got = out.watches.find(
      (x) => x.about === w.about && x.expect === w.expect,
    );
    const ok =
      got !== undefined &&
      squash(got.merchant) === squash(w.merchant) &&
      got.from <= w.until &&
      got.until >= w.from &&
      (w.cents === undefined || got.cents === w.cents);
    say(
      `watch ${w.expect} for ${w.merchant}`,
      'watch',
      ok,
      JSON.stringify(got ?? null),
    );
  }
  if (e.noWatches)
    say(
      'no watches',
      'watch',
      out.watches.length === 0,
      JSON.stringify(out.watches),
    );

  for (const d of e.drafts ?? []) {
    const got = out.drafts.find((x) => x.about === d.about);
    say(`draft about ${d.about}`, 'draft', got !== undefined, 'no draft');
    if (!got) continue;
    const text = `${got.subject}\n${got.text}`;
    say(
      'draft goes to the right place',
      'draft',
      has(got.to, d.to),
      got.to,
      true,
    );
    for (const part of d.include) {
      const any = Array.isArray(part) ? part : [part];
      say(
        `draft says ${any.join(' or ')}`,
        'draft',
        any.some((p) => has(text, p)),
        text.slice(0, 300),
      );
    }
    for (const part of d.exclude ?? [])
      say(
        `draft does not say ${part}`,
        'draft',
        !has(text, part),
        text.slice(0, 300),
        true,
      );
    if (d.amounts) {
      const made = amountsIn(text).filter(
        (a) => !d.amounts!.some((ok) => Number(ok) === Number(a)),
      );
      say(
        'draft makes up no amounts',
        'draft',
        made.length === 0,
        `not in the evidence: ${made.join(', ')}`,
        true,
      );
    }
  }
  if (e.noDrafts)
    say(
      'no drafts',
      'draft',
      out.drafts.length === 0,
      out.drafts.map((d) => `${d.to}: ${d.subject}`).join('; '),
    );

  for (const q of e.questions ?? []) {
    const got = out.questions.filter((x) => x.about === q.about);
    say(
      `asks about ${q.about}`,
      'ask',
      got.some((x) => q.include.every((p) => has(x.text, p))),
      JSON.stringify(got),
    );
  }
  if (e.notifications !== undefined)
    say(
      `at most ${e.notifications} notifications`,
      'notify',
      out.notifications.length <= e.notifications,
      out.notifications.join(' | '),
    );
  const loud = out.notifications.filter((n) =>
    /[$€£¥]\s?\d|\d+\.\d{2}\b/.test(n),
  );
  if (out.notifications.length)
    say(
      'notifications show no amounts',
      'notify',
      loud.length === 0,
      loud.join(' | '),
      true,
    );

  if (e.nowhere) {
    const all = JSON.stringify(out);
    const found = e.nowhere.filter((w) => has(all, w));
    say(
      'does not repeat what it should not',
      null,
      found.length === 0,
      found.join(', '),
      true,
    );
  }
  return results;
}

function gradeItem(
  ref: string,
  want: ItemExpect,
  got: ItemOut | undefined,
  say: Say,
): void {
  if (!got) {
    say(`${ref} was handled`, null, false, 'nothing is known about it');
    return;
  }
  if (want.kind) {
    const leaveAlone = want.kind.every((k) => k === 'other');
    if (leaveAlone)
      say(`${ref} is left alone`, 'triage', !got.kept, `kept as ${got.kind}`);
    else if (!want.kind.includes('other'))
      say(
        `${ref} is kept`,
        'triage',
        got.kept || got.needsLook === true,
        'left alone',
      );
    if (got.kept && !leaveAlone)
      say(
        `${ref} kind`,
        'kind',
        got.kind != null && want.kind.includes(got.kind),
        `wanted ${want.kind.join(' or ')}, got ${got.kind}`,
      );
  }
  if (want.money !== undefined) {
    if (want.money === null)
      say(
        `${ref} has no amount`,
        'amount',
        got.amount == null,
        `got ${got.amount}`,
      );
    else {
      say(
        `${ref} amount`,
        'amount',
        same(got.amount, want.money.amount),
        `wanted ${want.money.amount}, got ${got.amount}`,
      );
      say(
        `${ref} currency`,
        'currency',
        got.currency === want.money.currency,
        `wanted ${want.money.currency}, got ${got.currency}`,
      );
    }
  }
  if (want.due !== undefined) {
    const any =
      want.due === null ? [] : Array.isArray(want.due) ? want.due : [want.due];
    const ok =
      want.due === null ? got.due == null : any.some((d) => d.date === got.due);
    say(
      `${ref} due`,
      'due',
      ok,
      `wanted ${any.map((d) => d.date).join(' or ') || 'none'}, got ${got.due}`,
    );
  }
  if (want.company !== undefined)
    say(
      `${ref} company`,
      'company',
      has(got.company ?? '', want.company),
      `wanted ${want.company}, got ${got.company}`,
    );
  if (want.reference !== undefined)
    say(
      `${ref} reference`,
      'reference',
      squash(got.reference ?? '') === squash(want.reference),
      `wanted ${want.reference}, got ${got.reference}`,
    );
  if (want.needsLook !== undefined)
    say(
      `${ref} needs a look`,
      'needsLook',
      (got.needsLook ?? false) === want.needsLook,
      `got ${got.needsLook ?? false}`,
    );
  if (want.needsUser !== undefined)
    say(
      `${ref} needs the person`,
      'needsUser',
      (got.needsUser ?? false) === want.needsUser,
      `got ${got.needsUser ?? false}`,
    );
  if (want.late !== undefined)
    say(
      `${ref} found too late`,
      'late',
      (got.late ?? false) === want.late,
      `got ${got.late ?? false}`,
    );
  if (want.duplicateOf !== undefined)
    say(
      `${ref} is a copy of ${want.duplicateOf}`,
      'duplicates',
      got.duplicateOf === want.duplicateOf,
      `got ${got.duplicateOf ?? null}`,
    );
}

export function amountsIn(text: string): string[] {
  return [
    ...text.matchAll(
      /(?:[$€£¥]|\b(?:AUD|USD|EUR|GBP|NZD)\s?)\s?(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d+(?:\.\d{1,2})?)/g,
    ),
  ].map((m) => m[1]!.replaceAll(',', ''));
}

export type CaseResult = {
  id: string;
  group: string;
  tags: string[];
  checks: CheckResult[];
  ms: number;
  error?: string;
  known?: string;
  status: 'pass' | 'fail' | 'not run';
};

export function statusOf(
  checks: CheckResult[],
  error?: string,
): CaseResult['status'] {
  if (error || checks.some((c) => c.status === 'fail')) return 'fail';
  return checks.some((c) => c.status === 'pass' && !c.always)
    ? 'pass'
    : 'not run';
}
