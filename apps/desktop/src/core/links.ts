import type { Config } from './config.ts';

export function resolveLink(url: string, map: Record<string, string>): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`cannot open ${url}`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:')
    throw new Error(`cannot open ${url}`);
  const base = Object.hasOwn(map, u.host) ? map[u.host] : undefined;
  if (!base) return url;
  return base + (u.pathname === '/' ? '' : u.pathname) + u.search;
}

export async function loadLinkMap(
  config: Config,
): Promise<Record<string, string>> {
  if (!config.linkMapUrl) return {};
  const r = await fetch(config.linkMapUrl);
  if (!r.ok) throw new Error(`links: ${r.status}`);
  return (await r.json()) as Record<string, string>;
}
