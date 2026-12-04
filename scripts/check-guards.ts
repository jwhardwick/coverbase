import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

const CLOCK = 'core/clock.ts';
const TIME =
  /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bsetTimeout\s*\(|\bsetInterval\s*\(/;
const WORDS = /\b(simulat\w*|fake\w*|mock\w*|demo|demos)\b/i;

export function findGuardBreaks(root: string): string[] {
  const breaks: string[] = [];
  for (const entry of readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile() || !/\.(tsx?|html|css)$/.test(entry.name)) continue;
    const path = join(entry.parentPath, entry.name);
    const file = relative(root, path);
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (file !== CLOCK && TIME.test(line))
          breaks.push(`${file}:${i + 1} reads the time outside ${CLOCK}`);
        if (WORDS.test(line))
          breaks.push(`${file}:${i + 1} says "${WORDS.exec(line)![0]}"`);
      });
  }
  return breaks;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const breaks = findGuardBreaks(join(process.cwd(), 'apps/desktop/src'));
  for (const b of breaks) console.error(b);
  if (breaks.length) process.exit(1);
  console.log('guards hold');
}
