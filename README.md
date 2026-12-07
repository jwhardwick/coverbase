<img src="assets/icon.svg" width="64" height="64" alt="">

# CoverBase

An on-device agent that watches bills, renewals and subscriptions, with a simulated world to run it in: an inbox, a bank feed, a documents folder, company websites and a clock you control.

It finds what you pay again and again from the bank, looks each one up in your mail, and shows what changed beside the words that say so. When you approve a letter it sends it, waits, and finds the reply by its conversation, also after a restart. Code then works out what came of it: a lower price, a reply for you to read, or no answer yet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshot-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="assets/screenshot-light.png">
  <img src="assets/screenshot-light.png" alt="CoverBase timeline and inspector card">
</picture>

## Run it

Needs Node 24 or newer. The first start downloads Electron.

```sh
cp .env.example .env   # then add BASECOMPUTE_API_KEY
npm install
npm start
```

This opens the app and starts the simulated world. The control panel is at <http://127.0.0.1:4810/panel>.

Without a key, `npm run ui` opens the interface immediately in a browser over a saved run (with a day slider), and `npm test` / `npm run test:e2e` run the full unit and Electron smoke suites. With `npm start` and no key, everything runs except reading: new items are fetched and wait.

## Run it on your own Up and Gmail

`npm run real` starts the app on your real bank and inbox instead of the simulated world. A small bridge (`apps/bridge`) answers where the simulator would, from the Up API and from Gmail over IMAP. Time is real. Nothing is ever sent: the bridge refuses to send mail and only reads from Up.

Model calls go to the same models on OpenRouter, not the Basecompute endpoint, and only to providers that keep no data (`zdr`, `data_collection: deny`). The loop that looks into each payee uses `qwen/qwen3.6-35b-a3b`; reading a mail uses `qwen/qwen3.5-9b`, and `OPENROUTER_MODEL` in the settings file picks another for that.

The first run creates `~/.basecompute-real/real.env`. Fill in:

- `UP_TOKEN`: a personal access token from <https://api.up.com.au/getting_started>
- `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD`: an app password from <https://myaccount.google.com/apppasswords>. This needs 2-Step Verification. In Gmail's settings, All Mail must be ticked "Show in IMAP"
- `OPENROUTER_API_KEY`: from <https://openrouter.ai/settings/keys>

The app's data and documents folder live beside that file, apart from the simulated runs. Delete `~/.basecompute-real/app` to start over. Your payments, and the mail that is looked at, go to OpenRouter and the provider it picks.

The first run takes a few minutes: it imports the bank, looks into each payee that seems to recur, and reads only that company's recent bills (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

The terminal says what is happening: each Gmail download, each payment page from Up, each email the model skims or reads and what it found, and each step of the loop: what it searched the mail for and what it decided. Every 30 seconds a line beginning `──` sums up how many emails are done and how many wait.

## Using the control panel

- **Live, Play, Skip:** let time pass normally, roll through days while the app keeps up, or jump as if the laptop was closed.
- **Reset to:** put the world and the app back to a starting point.
- **Replies, Choices, Pay a bill:** decide what companies answer, and pay bills.
- **Add, Break something:** drop in an email, payment or PDF, or make a service fail.

Each `npm start` begins a new world on 2 February 2026 with empty app data. `npm run prepare-points` plays through the story once with real model calls, so that later resets start with mail already read. It takes a while.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Like `npm start`, with developer tools on for both (see below) |
| `npm run test:e2e` | Builds the app and walks its main paths in the window against the simulated world: a smoke set of 17 tests, a few minutes in all. The window is not shown, so it takes neither the screen nor the keyboard; `SHOW=1` shows it. A small local server stands in for the model, so no key is needed |
| `npm run ui` | Opens the window in a browser over one saved run, with a day slider. No model or key needed |
| `npm run ui:world` | Saves that run again from `.data/prepared` |
| `npm test` | Runs the tests. No model or key needed |
| `npm run eval:skim` | Scores the skim on mail it was not written for. Needs a key |
| `npm run eval:icons` | Asks for the icon and kind of each invented bill and scores them. Needs a key |
| `npm run check` | Types, lint and format, guards, and the private-term search if `PRIVATE_TERMS` is set |
| `npm run format` | Formats the code and fixes what Biome can fix |
| `npm run lint` | Lints without formatting |
| `npm run commitments -- <folder> <YYYY-MM-DD>` | Prints the commitments in the app's data; by default the running app's, at its last bank check |
| `npm run eval:agent -- <text>` | Runs the eval cases whose id holds the text, with real model calls. Needs a key |
| `npm run real:headless` | Runs the app on your own Up and Gmail with no window, and prints the commitments it finds |
| `npm run real:loop -- --data <folder>` | Runs only the loop over saved bank data, and scores it against `labels.json` in that folder |
| `npm run seed:pdfs` | Rebuilds the PDFs in `seed/pdf` |
| `npm run seed:pattern -- <export.json>` | Prints a background pattern from an Up export kept outside the repo |

### Developer tools

`npm run dev` opens DevTools for the app window. To debug the Node side of either, open `chrome://inspect` in Chrome and add these under Configure:

- `127.0.0.1:9229`: the app's main process (connectors, queue, model calls)
- `127.0.0.1:9230`: the simulated world

Mail, bank and model requests are made by the main process, so they show in the Network tab of the inspector on 9229, not in the window's DevTools. Open the inspector first: it only shows requests made while it is open.

The control panel and the company pages are ordinary web pages, so use your browser's own tools. With plain `npm start`, View, Toggle Developer Tools still opens them for the window.

## The seed data

Every person, company, reference and amount is invented, and every address ends in `.example`. The stories follow things that really happen: a renewal price rise, a missed council notice, a trial with an early cut-off. Around them are two years of everyday payments and mail, generated from a fixed number so every run is identical.

PDFs are built from scratch by `scripts/build-pdfs.ts`. `PRIVATE_TERMS` names a file, kept outside the repo, with one private term per line. `npm run check` fails if any appears in a file, a PDF's text or its metadata.

## How it fits together

- `apps/simulator`: the world. Its state is the seed plus an ordered list of actions, so a run can be repeated exactly.
- `apps/bridge`: read-only bridge to Up and Gmail over IMAP for `npm run real`.
- `apps/desktop`: the Electron app. It reaches the world only through HTTP, files and its settings in `local.env`, as it would reach Gmail and Up:
  - `src/core/`: evidence store, connectors, reading queue, bank-driven commitment loop, and domain model.
  - `src/shared/`: typed IPC contract (`ipc.ts`) between main, preload, and renderer.
  - `src/present/`: pure, DOM-free presentation helpers (timeline rows, facts, formatting, copy, status, and letter drafts) shared by the main process menu and the renderer.
  - `src/tokens/`: light/dark design tokens exported from Figma (`tokens.css`, `tokens.ts`).
  - `src/renderer/`: React UI organised into `state/`, `hooks/`, `ui/` primitives, `features/` (`first-read`, `timeline`, `inspector`, `commitment`, `connections`), and co-located CSS Modules.
- `docs/ARCHITECTURE.md`: [system boundaries and key design decisions](docs/ARCHITECTURE.md).
- `docs/model-timings.md`: [measured model latencies, prompt-shape experiments, and eval scores](docs/model-timings.md).
- `docs/demo-script.md`: [step-by-step walkthrough](docs/demo-script.md) of the simulated world stories.
