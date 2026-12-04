import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Pattern } from '../apps/simulator/src/background.ts';

type UpTransaction = {
  attributes: { amount: { valueInBaseUnits: number }; createdAt: string };
  relationships: { category: { data: { id: string } | null } };
};

const ROUND = 1_000;
const MERCHANTS = 3;
const round = (cents: number) =>
  Math.max(ROUND, Math.round(cents / ROUND) * ROUND);

export function patternFrom(transactions: UpTransaction[]): Pattern {
  const groups = new Map<string, number[]>();
  const months = new Set<string>();
  for (const t of transactions) {
    const cents = t.attributes.amount.valueInBaseUnits;
    const name =
      cents > 0 ? 'income' : (t.relationships.category.data?.id ?? 'other');
    groups.set(name, [...(groups.get(name) ?? []), Math.abs(cents)]);
    months.add(t.attributes.createdAt.slice(0, 7));
  }
  const categories = [...groups]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, amounts]) => {
      const income = name === 'income';
      const perMonth = Math.max(1, Math.round(amounts.length / months.size));
      const count = income ? 1 : Math.min(MERCHANTS, perMonth);
      return {
        name,
        perMonth,
        cents: [round(Math.min(...amounts)), round(Math.max(...amounts))] as [
          number,
          number,
        ],
        merchants: Array.from(
          { length: count },
          (_, i) => `${income ? 'Payer' : name} ${i + 1}`,
        ),
        ...(income ? { income: true } : {}),
      };
    });
  return { categories };
}

export function outsideOnly(path: string, repo: string): string {
  const full = resolve(path);
  if (full === resolve(repo) || full.startsWith(resolve(repo) + sep))
    throw new Error('keep the export outside the repo');
  return full;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const path = process.argv[2];
  if (!path)
    throw new Error(
      'usage: import-pattern <export.json>, which prints a pattern to look over',
    );
  const { data } = JSON.parse(
    readFileSync(outsideOnly(path, process.cwd()), 'utf8'),
  ) as { data: UpTransaction[] };
  console.log(JSON.stringify(patternFrom(data), null, 2));
}
