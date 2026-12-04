import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPdf } from './pdf.ts';

const SKIP = new Set([
  'node_modules',
  '.git',
  'out',
  'dist',
  '.data',
  'private',
]);

export async function findPrivateTerms(
  root: string,
  terms: string[],
): Promise<{ file: string; term: string }[]> {
  const wanted = terms.map((t) => t.trim()).filter(Boolean);
  const found: { file: string; term: string }[] = [];
  for (const path of files(root)) {
    const file = relative(root, path);
    const bytes = readFileSync(path);
    let text = `${file}\n${bytes.toString('utf8')}`;
    if (path.toLowerCase().endsWith('.pdf')) {
      try {
        const pdf = await readPdf(new Uint8Array(bytes));
        text += `\n${pdf.text}\n${pdf.metadata}`;
      } catch (e) {
        throw new Error(`cannot read ${file}: ${(e as Error).message}`);
      }
    }
    const lower = text.toLowerCase();
    for (const term of wanted)
      if (lower.includes(term.toLowerCase())) found.push({ file, term });
  }
  return found;
}

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (entry.isFile()) yield path;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const list = process.env.PRIVATE_TERMS;
  if (!list) {
    console.log(
      'private-term check skipped (set PRIVATE_TERMS to a file outside the repo)',
    );
  } else if (!existsSync(list)) {
    console.error(`no such file: ${list}`);
    process.exit(1);
  } else {
    const found = await findPrivateTerms(
      process.cwd(),
      readFileSync(list, 'utf8').split('\n'),
    );
    for (const f of found) console.error(`private term in ${f.file}`);
    if (found.length) process.exit(1);
    console.log('no private terms found');
  }
}
