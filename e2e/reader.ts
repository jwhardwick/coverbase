import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dayName } from '../apps/desktop/src/core/dates.ts';
import { factsFor } from '../apps/desktop/test/commitments/seedFacts.ts';
import { KIND } from '../apps/desktop/test/commitments/seedKinds.ts';
import { agent } from '../apps/desktop/test/kit.ts';
import type { Mail, World } from '../apps/simulator/src/world.ts';

type Part = { type: string; text?: string };
type Asked = {
  messages: { role: string; content: string | Part[] }[];
  response_format: { json_schema: { schema: { properties: object } } };
};

const line = (s: string, limit: number) =>
  s.replace(/\s+/g, ' ').trim().slice(0, limit);
const ICON: Record<string, string> = {
  Fernlink: 'internet',
  'Northbank City Council': 'council',
};
const bodyOf = (m: Mail) => m.text ?? m.html ?? '';

export async function startReader(world: () => World): Promise<{
  url: string;
  close: () => Promise<void>;
  hold: () => void;
  release: () => void;
}> {
  let held: Promise<void> | null = null;
  let release = () => {};
  const answer = (asked: Asked): object => {
    const wants = Object.keys(
      asked.response_format.json_schema.schema.properties,
    );
    const content = asked.messages.findLast((m) => m.role === 'user')!.content;
    const text =
      typeof content === 'string'
        ? content
        : content.map((p) => p.text ?? '').join('');
    if (wants.includes('ok')) return { ok: true };
    if (wants.includes('same')) return { same: false };
    if (wants.includes('labels')) return { labels: labels(text) };
    if (wants.includes('keep')) return { keep: skim(text) };
    return read(text, typeof content !== 'string');
  };

  const skim = (text: string): number[] => {
    const known = new Set(
      world()
        .mails()
        .filter((m) => factsFor(m, bodyOf(m)))
        .map((m) => `From ${line(m.from, 80)} | ${line(m.subject, 120)} |`),
    );
    return text.split('\n').flatMap((l) => {
      const m = /^(\d+)\. (From .*)$/.exec(l);
      return m && [...known].some((k) => m[2]!.startsWith(k))
        ? [Number(m[1])]
        : [];
    });
  };

  const labels = (text: string) =>
    text.split('\n').map((l) => {
      const [, n, name] = /^(\d+)\. ([^|]*?)(?: \| .*)?$/.exec(l)!;
      return {
        n: Number(n),
        icon: ICON[name!] ?? 'other',
        kind: KIND[name!] ?? 'unsure',
      };
    });

  const read = (text: string, pictures: boolean): object => {
    const m = /From: (.*)\nSubject: (.*)\nDate: (.*)\n\n([\s\S]*)/.exec(text);
    const mail =
      m &&
      world()
        .mails()
        .find(
          (x) =>
            x.from === m[1] && x.subject === m[2] && dayName(x.at) === m[3],
        );
    const said = mail ? factsFor(mail, m[4]!.split('\n\n[')[0]!) : null;
    return {
      facts: said?.facts ?? [],
      summary: '',
      kind: said?.kind ?? 'other',
      company: null,
      amount: null,
      due_date: null,
      needs_decision: false,
      readable: said !== null || !pictures,
    };
  };

  const server = createServer(
    (req, res) =>
      void respond(req).then(
        (body) => res.setHeader('content-type', 'application/json').end(body),
        (e: Error) => {
          console.error(e);
          res.writeHead(500).end();
        },
      ),
  );
  const respond = async (req: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    await held;
    const asked = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Asked &
      Parameters<typeof agent>[0];
    if (asked.tools)
      return JSON.stringify({ choices: [{ message: await agent(asked) }] });
    const content = JSON.stringify(answer(asked));
    return JSON.stringify({ choices: [{ message: { content } }] });
  };
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((r) => {
        server.close(() => r());
        server.closeAllConnections();
      }),
    hold: () => {
      held ??= new Promise((r) => {
        release = r;
      });
    },
    release: () => {
      held = null;
      release();
    },
  };
}
