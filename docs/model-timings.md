# Model timings

Measured on 29 November 2026 from Sydney against the take-home endpoint. All four model ids answer: `basecompute/qwen3.5-9b`, `basecompute/qwen3.6-35b-a3b`, `basecompute/qwen3.8-flash-next`, `basecompute/qwen3-embedding-4b`. Qwen3.8-Flash-Next was listed but not timed.

| Call | Time |
|---|---|
| No model, warm connection | about 75 ms |
| 9B, one-word answer | about 0.55 s |
| 9B, full reading (about 240 tokens in, 70 out) | about 0.75 s |
| 35B, one-word answer, thinking off | about 0.4 s |
| Embeddings, 64 at a time, 4 at once | about 88 a second |

| Reading one email per call, 9B | Emails a second |
|---|---|
| 2 at once | 2.5 |
| 8 at once | 7 |

- **Every call costs about half a second**, so the number of calls matters most.
- **Thinking:** `chat_template_kwargs.enable_thinking: false` does not reliably stop it. The 35B ignored it and the 9B did about once in 48, using all its tokens and answering nothing. `reasoning_effort: "none"` works. Of about 1,000 calls since, one came back empty, and that was a 502.

## The whole app

Three runs, 8 at once, with the skim:

| | Emails | Time | Model calls | Story emails skipped |
|---|---|---|---|---|
| First launch | 446 | 19 to 20 s | 174 | 0 of 60 |
| Skip to 12 April | 1,023 | 15 to 18 s | 156 to 158 | 0 of 21 |

Story emails were done in the first 9 to 11 seconds of the skip. In earlier runs, when mail about money could still be skimmed out, an invoice was skipped once in two runs. That is why such mail is now always read.

These speeds come from a server. A laptop gains less from running calls side by side, so the smaller number of calls is the part that carries over.

## Reading facts

Measured on 30 November 2026, from Sydney, after the reader began to return quoted facts. Three runs of the whole app.

| | Before | After |
|---|---|---|
| First launch, 446 emails | 19 to 20 s | 32 to 38 s, with 174 to 186 model calls |
| Skip to 12 April, 1,021 more emails | 15 to 18 s | 24 to 26 s, with 156 to 159 calls |
| One reading, 8 at once | not measured | 1.2 to 1.7 s |
| Tokens out, first launch | not measured | about 38,000, or 200 a reading |
| Working out every commitment | | 5 to 12 ms |

Shapes tried for the answer, on 81 story emails:

| Shape | What happened |
|---|---|
| Kind of item, then a list of facts | Long letters came back as "other", with no facts |
| A list of facts (kind, value, label, quote), then the kind of item | Kinds right; some lists called every fact "company" |
| A fixed key for each kind of fact | Kinds right; most keys came back empty |
| **A list of facts (quote, kind, value, label), then the kind of item** | Kinds right on all 81, and the facts are used |

`npm run eval:agent`, two runs after the fixes from review, the same both times:

| Group | Pass |
|---|---|
| commitments (each finding right, and nearly right) | 15 of 15 |
| currency | 35 of 39 |
| formats | 35 of 42 (2 of the failures were known) |
| pdfs | 33 of 41 (6 of the failures were known) |

Failures that were not already known:

- **The skim left it out:** `formats/facts-last`, `forward-chain`, `no-subject`, `voice-note`.
- **Read as not about money:** `currency/fx-refund`, `formats/link-only`, `pdfs/instalments`, `pdfs/big-booklet-first`.
- **Not a whole number of cents:** `currency/bhd`, `currency/crypto`.
- Once in a run of about 190 readings, an email came back unreadable. It is listed as needing a look.

## Choosing icons

Measured on 1 December 2026, from Sydney. `npm run eval:icons`: one call for 14 companies, three runs of each prompt. Which icons are right was settled from the seed before the first run.

| Prompt | Right of 14 | Time | Tokens in | Tokens out |
|---|---|---|---|---|
| The icons by name alone | 10, 10, 10 | 3.21 s, 1.20 s, 1.13 s | 366 | 327 |
| **With what five of them cover, and "other" held back (used)** | 11, 12, 11 | 0.99 s, 0.86 s, 2.48 s | 428 | 327 |

- The second prompt was written after seeing the first one fail on these same companies, so its score flatters it.
- Wrong every time: Fernlink (an internet company, drawn as a phone) and TrailPing (a tracker, drawn with initials or as software). Quillon Plus was wrong in two of three. Their names and latest subjects hardly say what they sell.
- Framewell counts as right with "software" or with initials, as nothing in its mail says what it sells.

## Choosing kinds

Measured on 1 December 2026, from Sydney. `npm run eval:icons`: one call for the same 14 companies, now also saying what kind of bill each is, three runs. Which kinds are right was settled from the owner's board before the first run.

| Icons right of 14 | Kinds right of 14 | Time | Tokens in | Tokens out |
|---|---|---|---|---|
| 12, 12, 12 | 13, 11, 11 | 2.56 s, 2.61 s, 3.97 s | 923 | 334, 341, 346 |

- The home loan and the council were locked in on every run. Nothing was ever offered Cancel that should not be.
- Framewell and Marlo Office were free to change and not optional in two of three. Both kinds offer Cancel; the biggest thing on the card differs.
- Quillon Plus was not sure once and free to change twice. Its one mail is that it will not renew.
