import type { FastifyInstance } from 'fastify';
import type { Deps } from '../server.ts';
import { pageOf, StalePage } from '../stories/engine.ts';
import { escapeHtml } from '../stories/letter.ts';
import type { PageView, Story } from '../stories/types.ts';

type Params = { company: string; button: string };

export function pageRoutes(
  app: FastifyInstance,
  { world, clock, stories }: Deps,
): void {
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    },
  );

  const show = (slug: string) => {
    const story = stories.find((s) => s.slug === slug);
    const view = pageOf(world(), stories, slug);
    return story && view ? { story, view } : null;
  };

  for (const url of ['/pages/:company', '/pages/:company/*']) {
    app.get<{ Params: Params }>(url, async (req, reply) => {
      const found = show(req.params.company);
      if (!found) return reply.code(404).type('text/html').send('Not found');
      return reply.type('text/html').send(render(found.story, found.view));
    });
  }

  app.post<{ Params: Params; Body: { formVersion?: string } }>(
    '/pages/:company/:button',
    async (req, reply) => {
      const { company, button } = req.params;
      const w = world();
      if (!show(company))
        return reply.code(404).type('text/html').send('Not found');
      let message: string;
      let code = 200;
      try {
        w.apply({
          type: 'page',
          at: w.now,
          company,
          button,
          formVersion: Number(req.body?.formVersion),
        });
        message = w.notice;
        clock.nudge();
      } catch (e) {
        if (!(e instanceof StalePage)) throw e;
        code = 409;
        message = `${e.message}. Here is how things stand now.`;
      }
      const { story, view } = show(company)!;
      return reply
        .code(code)
        .type('text/html')
        .send(render(story, view, message));
    },
  );
}

function render(story: Story, view: PageView, message = ''): string {
  const e = escapeHtml;
  const buttons = view.buttons
    .map(
      (b) => `
    <form method="post" action="/pages/${story.slug}/${b.id}">
      <input type="hidden" name="formVersion" value="${view.formVersion}">
      <button>${e(b.label)}</button>
    </form>`,
    )
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${e(story.company)}: your account</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; background: #f4f4f1; color: #222; }
  header { background: #2c4a52; color: #fff; padding: 16px 24px; font-weight: 600; }
  main { max-width: 560px; margin: 32px auto; padding: 24px; background: #fff; border: 1px solid #ddd; }
  dl { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 16px; } dt { color: #666; } dd { margin: 0; }
  form { display: inline-block; margin: 8px 8px 0 0; } button { font: inherit; padding: 8px 16px; }
  .message { background: #eef4e8; padding: 12px; } .warning { background: #fdf1dc; padding: 12px; }
</style>
<header>${e(story.company)}</header>
<main>
  ${message ? `<p class="message">${e(message)}</p>` : ''}
  <h1>${e(view.title)}</h1>
  <dl>${view.rows.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl>
  ${view.warning ? `<p class="warning">${e(view.warning)}</p>` : ''}
  ${buttons}
</main></html>`;
}
