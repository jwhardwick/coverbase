import { Gmail } from './gmail.ts';
import { stamped } from './narrate.ts';
import { buildBridge } from './server.ts';

function need(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return value;
}

const port = Number(process.env.BRIDGE_PORT) || 4820;
const say = stamped((line) => console.log(line));
const mail = new Gmail(
  {
    user: need('GMAIL_ADDRESS'),
    pass: need('GMAIL_APP_PASSWORD').replace(/\s+/g, ''),
  },
  say,
);
const model = {
  key: need('OPENROUTER_API_KEY'),
  name: process.env.OPENROUTER_MODEL,
};
const app = buildBridge({
  mail,
  upToken: need('UP_TOKEN'),
  model,
  log: say,
});
await app.listen({ host: '127.0.0.1', port });
console.log(`bridge on http://127.0.0.1:${port}`);
