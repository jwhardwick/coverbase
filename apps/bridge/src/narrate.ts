export type Say = (line: string) => void;

export const seconds = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`;

export const stamped =
  (print: (line: string) => void): Say =>
  (line) =>
    print(`${new Date().toTimeString().slice(0, 8)} ${line}`);

type Chat = { messages?: { role?: string; content?: unknown }[] };

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((p) => (p && typeof p.text === 'string' ? p.text : ''))
          .join('\n')
      : '';

const answerOf = (reply: string): Record<string, unknown> | null => {
  try {
    const content = JSON.parse(reply)?.choices?.[0]?.message?.content;
    const parsed = typeof content === 'string' ? JSON.parse(content) : null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

const nameOf = (from: string): string =>
  from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || from;

const short = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text;

export function modelLine(
  request: Chat,
  status: number,
  reply: string,
  ms: number,
): string {
  const system = textOf(
    request.messages?.find((m) => m.role === 'system')?.content,
  );
  const user = textOf(
    request.messages?.find((m) => m.role === 'user')?.content,
  );
  const took = `(${seconds(ms)})`;
  if (status >= 400) return `Model: failed with ${status} ${took}`;
  const answer = answerOf(reply);
  if (system.startsWith('You skim')) {
    const count = user.match(/^\d+\. From /gm)?.length ?? 0;
    const keep = Array.isArray(answer?.keep) ? answer.keep.length : 0;
    return `Model: skimmed ${count} emails, kept ${keep} to read in full ${took}`;
  }
  if (system.startsWith('You read')) {
    const subject = user.match(/^Subject: (.*)$/m)?.[1] ?? '';
    const from = nameOf(user.match(/^From: (.*)$/m)?.[1] ?? '');
    const kind = typeof answer?.kind === 'string' ? answer.kind : '?';
    const company =
      typeof answer?.company === 'string' && answer.company
        ? `, ${answer.company}`
        : '';
    return `Model: read "${short(subject, 60)}" from ${short(from, 30)}: ${kind}${company} ${took}`;
  }
  if (system.startsWith('You decide whether')) {
    const about =
      user.match(/^Payee on the bank statement: (.*)$/m)?.[1] ??
      user.match(/^The payment: (.*?)(,| \(|$)/m)?.[1] ??
      'a payment';
    return `Model: ${short(about, 40)}: ${stepOf(reply)} ${took}`;
  }
  return `Model: answered a question ${took}`;
}

function stepOf(reply: string): string {
  let call: { name?: string; arguments?: string } | undefined;
  let args: Record<string, unknown> = {};
  try {
    call = JSON.parse(reply)?.choices?.[0]?.message?.tool_calls?.[0]?.function;
    args = JSON.parse(call?.arguments || '{}');
  } catch {}
  if (call?.name === 'search_mail')
    return `searches the mail for ${short(String(args.query ?? ''), 80)}`;
  if (call?.name === 'read_mail') return 'reads one mail';
  if (call?.name === 'status')
    return args.cancelled === true ? 'has been cancelled' : 'is still going';
  if (call?.name === 'verdict')
    return args.recurring === true
      ? `comes again, ${args.what ?? ''}, every ${args.every ?? '?'}`
      : `does not come again, ${args.what ?? ''}`;
  return 'thinks';
}

export function searchLine(q: string, count: number, ms: number): string {
  return `Gmail: searched for ${short(q, 70)}, ${count} found (${seconds(ms)})`;
}

export function bankLine(path: string, body: unknown, ms: number): string {
  const data = (body as { data?: unknown })?.data;
  const what = path.startsWith('/transactions')
    ? Array.isArray(data)
      ? `${data.length} payments`
      : 'a payment'
    : path.split('?')[0]!.replace(/^\//, '') || 'the account';
  return `Up: fetched ${what} (${seconds(ms)})`;
}
