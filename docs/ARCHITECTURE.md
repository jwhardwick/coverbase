# Architecture

CoverBase is an on-device Electron application that tracks recurring bills, renewals, and subscriptions from bank transactions, mail, and local PDFs. It ships alongside a deterministic simulated world (`apps/simulator`) and a read-only Up/Gmail bridge (`apps/bridge`).

## System boundaries

```
apps/simulator  ──(HTTP + local folder)──┐
apps/bridge     ──(HTTP)─────────────────┴──▶ apps/desktop (main process)
                                                  ├── core/      SQLite store, connectors, queue, loop, domain model
                                                  ├── present/   Pure DOM-free view models, formatting, copy, drafts
                                                  ├── shared/    Typed IPC contract (ipc.ts)
                                                  ├── preload/   Context-isolated bridge
                                                  └── renderer/  React UI (state, hooks, ui, features, CSS Modules)
```

Process boundaries are enforced statically via separate TypeScript projects (`tsconfig.node.json` without `DOM`, `tsconfig.renderer.json` without `node`, and `tsconfig.e2e.json`). The main process and renderer share pure presentation logic from `apps/desktop/src/present/`, so menu-bar counts, headlines, and notifications always agree with the window without importing React or DOM code into Node.

---

## Key design decisions

### 1. The model quotes; deterministic code verifies and decides
Small local/on-device models extract structured facts from emails and PDFs (`core/reader.ts`), but the model is never trusted to make financial or state-transition decisions:
- **Quote-first extraction**: Every extracted fact includes a verbatim quote from the source. `core/commitments/facts.ts` checks that the quote actually exists in the item, validates payment numbers character-for-character, parses dates and integer money amounts (`{ amount, currency }` in hundredths of a unit — never floats), and drops unverifiable claims rather than surfacing guesses.
- **Deterministic state rebuild**: Commitments, rhythms, price changes, findings, snooze wake conditions, and available actions (`core/commitments/`) are derived purely from stored evidence and user choices. The same evidence produces the same board regardless of arrival order.
- **Human-in-the-loop outbound mail**: Sending a challenge or reply always requires explicit user approval (`core/commitments/keeper.ts`). Recipient, subject, and conversation thread are derived server-side from the commitment so the renderer only supplies the draft body. Outbound sends carry a stable `clientId` for idempotency, and deterministic code evaluates replies (lower price offered, refusal, or no reply after a wake deadline) by matching the email conversation thread.

### 2. Bank-first discovery loop instead of bulk inbox ingestion
Reading an entire mailbox with a small model does not scale on real accounts (thousands of historical emails trigger throttling and produce false-positive commitments from one-off receipts). Instead:
- `core/loop/candidates.ts` inspects 13 months of bank transactions to find repeating payees, repeating amounts inside busy payees, and annual charges (excluding transfers and refunds).
- `core/loop/agent.ts` investigates each candidate with a bounded tool loop (search mail metadata, read specific emails) to decide whether it is recurring and identify the company's address. Verdicts are checked in code against quoted evidence or steady bank rhythm and cached for 30 days.
- Mail sync (`core/sorter.ts`) only reads recent bill-like mail and mail from known companies, skipping unrelated bulk mail. On a real account this reduced work from ~20,000 emails to ~64 reads (~$0.08 in model calls).

### 3. Single clock & deterministic simulated world
Time and world resets flow through one clock abstraction (`apps/desktop/src/core/clock.ts`). A guard script (`npm run check:guards`) rejects any `Date.now()`, `new Date()`, `setTimeout`, or `setInterval` outside `core/clock.ts`, as well as any simulator/demo references inside `apps/desktop/src`.
- The desktop app talks to `apps/simulator` over the exact same HTTP/folder interfaces it uses for real Gmail and Up.
- `apps/simulator` derives its entire state from a deterministic seed plus an ordered log of control-panel actions, making time jumps, service outages, and E2E scenarios repeatable.

### 4. Failure isolation & atomic persistence
- **Model outage vs. bad item**: `core/queue.ts` distinguishes unreachable model endpoints from genuinely unreadable items. Suspect items wait behind other work and only count as failed once unrelated items succeed, preventing a transient outage from poisoning the queue.
- **Resumable sync**: Connectors persist pagination/history cursors in the same SQLite transaction as the items they ingest (`core/store.ts`), and `before-quit` drains in-flight sends so work is neither duplicated nor half-saved.
- **Debounced IPC**: During initial backlog reads, main-to-renderer board updates are paced (`core/pace.ts`), while direct user actions flush immediately.

### 5. Renderer architecture & design tokens
- **State & navigation**: `renderer/state/desk.tsx` separates stable action dispatchers from reactive `board`, `view`, and `unsent` slices; selection and timeline navigation rules live in pure unit-tested functions (`renderer/state/navigation.ts`).
- **Layered keyboard control**: `renderer/hooks/useKeybindings.ts` dispatches global shortcuts through explicit priority layers (`overlay > panel > page > timeline`), so `Escape` closes the topmost control without leaking to the page underneath.
- **Tokens & scoped styles**: Light ("Paper") and dark palettes, typography, and spacing live in `src/tokens/tokens.css` (driven by `prefers-color-scheme` and `nativeTheme.themeSource`), consumed by co-located `*.module.css` files across `renderer/ui/` primitives and `renderer/features/`.
