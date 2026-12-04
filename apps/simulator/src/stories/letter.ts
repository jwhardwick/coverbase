import { PERSONA } from '../persona.ts';
import type { Instant } from '../time.ts';
import { type Mail, stableId } from '../world.ts';
import type { Letter } from './types.ts';

export function letter(
  key: string,
  at: Instant,
  from: string,
  l: Letter,
): Mail {
  const id = stableId(key);
  return {
    id,
    threadId: id,
    at,
    from,
    to: [PERSONA.email],
    subject: l.subject,
    headers: l.headers ?? {},
    text: l.text === undefined ? l.paragraphs.join('\n\n') : l.text,
    html: l.html === undefined ? htmlOf(l.paragraphs) : l.html,
    attachments: l.attachments ?? [],
  };
}

export function htmlOf(paragraphs: string[]): string {
  return `<html><body>${paragraphs.map((p) => `<p>${linked(escapeHtml(p)).replaceAll('\n', '<br>')}</p>`).join('')}</body></html>`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const linked = (s: string) =>
  s.replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}">${u}</a>`);

export function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}
