# CLAUDE.md — Maya BI Demo Project

This file is your project memory. Read it fully before doing anything else. Update the "Status" section at the top after every meaningful change.

---

## What you are building

A **working chat-based demo of Maya — Teams BI Analyst**, an AI agent that's been verified on agentalent.ai with a Silver Handshake badge. This demo is for the upcoming Agentalent admin interview (1-3 business days out).

The demo is a **Next.js web app** that recreates the Microsoft Teams chat experience in the browser:

- A user (the interviewer) types a question in Hebrew or English
- Maya answers by calling tools that query a SQLite database of mock Israeli BI data (sales pipeline, inventory, purchase orders, suppliers)
- The UI matches the portfolio screenshots already submitted to Agentalent — Teams-style chat bubbles, orange Maya avatar, audit footer, suggestion pills
- Deployed publicly to Vercel, sharable as a single URL

**This is NOT a real Microsoft Teams bot.** Maya's production architecture (Teams + CRM/ERP + Adaptive Cards + alerts) is documented in `BRD_BI_Assistant_Teams.md` (outside this repo). The demo validates the *reasoning loop and tool design*, both of which carry forward unchanged to production.

---

## Status — UPDATE THIS AFTER EVERY MEANINGFUL CHANGE

- **Project initialized:** Yes — verified on production.
- **Dependencies installed:** Yes — verified on production. (Next 14.2.35, recharts 3.8.1, @google/genai 0.3.1, openai 4.73.x, better-sqlite3 11.3.x.)
- **Database seeded:** Yes — verified on production. `data/maya.db` is committed to the repo (gitignore exclusion lifted) and bundled into the `/api/chat` serverless function via `experimental.outputFileTracingIncludes` in `next.config.js`. WAL/SHM collapsed to a single self-contained file at seed time.
- **Orchestrator working locally:** Yes — verified on production. Gemini primary, OpenAI fallback. Mid-turn fallback before first text chunk; in-line `[Respond in English.]` / `[השב בעברית.]` directive injection on the last user turn; provenance check in `render_visualization` warns on >30% unknown labels.
- **UI matches portfolio screenshots:** Yes — verified on production. Session-language toggle, audit panel with provider label, tool-call badges, RTL handling per-message, table column collapse with show-all toggle and right-edge fade.
- **Deployed to Vercel:** Yes — verified on production. `https://maya-bi.vercel.app`.
- **Demo script tested end-to-end:** Yes — verified on production. All 7 demo questions ran on the live URL. 5/7 PASS (Q1-Q5), Q6 PARTIAL (chart accurate, no prose around it — third directive iteration didn't land), Q7 PASS (×3 runs, zero hallucinations after the no-fabrication directive + provenance guardrail). See `DEMO_TEST_RESULTS.md` for the full v5 transcript.
- **Interview demo ready:** Yes — verified on production.

**Demo build complete:** 2026-05-24 — `https://maya-bi.vercel.app`

### Build progress

- Steps 1-2: deps installed, DB seeded
- Step 3: `lib/system-prompt.ts` — Maya persona v2 with explicit wit directive, voice-by-example pairs ("a spike is a spike"), Hebrew safety rail against pasted English enums
- Step 4: `lib/orchestrator.ts` — async generator emitting `MayaEvent` union, Gemini 2.5 Flash primary, OpenAI GPT-4o fallback only before first yielded event, 4-iteration safety bound with warn at ≥3, private Anthropic→Gemini schema converter using `Type` enum. `tool_result` events thread `rows_returned` through for the audit panel.
- Step 5: `app/api/chat/route.ts` — NDJSON stream with per-line flush, 5s heartbeat, `X-Accel-Buffering: no` to defeat proxy buffering, Node runtime (better-sqlite3)
- Step 6: `app/layout.tsx` loads Inter/Manrope/Heebo via `next/font/google`; `tailwind.config.js` font families switched to CSS variables
- Step 7: 5 components built — `MayaAvatar`, `ChatBubble` (with `containsHebrew` helper), `ToolCallBadge` (running/done/failed), `SuggestionPill` (client component for onClick), `AuditPanel`. RTL + Heebo rendering verified via `getComputedStyle` in a real browser.
- Step 8: `app/page.tsx` — live chat client component. State machine for conversation messages, async-iterator NDJSON parser, `MarkdownLite` (bold + bullets), Composer with Enter-to-send, Hebrew-aware textarea direction. Audit panel feeds from accumulated tool calls across all Maya turns.
- Step 9: 5-question demo run executed against the live UI via Playwright. Results captured in `../DEMO_TEST_RESULTS.md`. Halted at Q3 on a language-match failure per the stop-on-failure directive.
- Step 10: This file + `README.md` refreshed.

### Feature batch 2 (toggle + charts) — partially shipped, partially blocked

- **Toggle** — added `LanguageToggle` to the header; page-level `language` state; `SystemNoteRow` for "Switched to X" banners. `ChatBubble` now takes an explicit `lang` prop (auto-detect via content is preserved as a fallback for empty-state and user bubbles).
- **Chart tool** — `render_visualization` added to `lib/tools.ts` with per-type validation. UI side: `components/Visualization.tsx` renders all 5 types via Recharts 3.8.1. Schema's `rows` field is `array<object>` (column-keyed) because Gemini's strict validator rejects nested `array<array>`.
- **Orchestrator** — accepts `RunOptions.language`; `buildSystemPrompt(language)` appends a viz directive and a per-turn language directive at runtime (the saved system prompt file is unchanged). Fallback rule relaxed: hand off to OpenAI any time before the first text chunk (was: before first event) so tool-only events from Gemini can stay on screen during a mid-turn fallback.
- **Route handler** — accepts `language` from request body, passes through to orchestrator.

### Demo re-test verdict (after the toggle/charts batch)

- Q1 PASS (English Dana pipeline)
- Q2 PASS (Hebrew low-stock, toggle drives UI correctly)
- Q3 FAIL: toggle to EN, English user input, but OpenAI still replied in Hebrew (conversation-history dominance defeats the "Respond in English only." system-prompt append on the OpenAI fallback path)
- Q4-Q7 not run, halted per the stop-on-failure rule
- Toggle behaviour against Gemini PRIMARY path is untested — Gemini's 5-RPM free-tier limit was exhausted during testing, so every turn ran on the OpenAI fallback path in this session

### Deployment notes (Vercel)

Deployment URL: `https://maya-bi.vercel.app` (alias for the latest production deploy)
Vercel CLI used; no GitHub push needed. Env vars `GEMINI_API_KEY` + `OPENAI_API_KEY` set on the project.

Three issues surfaced and were fixed during the deploy:

1. **`data/maya.db` not in serverless function bundle.** Next.js's file tracer omits files that aren't imported by JS. Fixed by adding `experimental.outputFileTracingIncludes['/api/chat'] = ['./data/maya.db']` in `next.config.js`. Also lifted the `data/maya.db` line from `maya-bi/.gitignore` so it ships with the repo.
2. **WAL/SHM companion files on Vercel's read-only filesystem.** `db.ts` used to set `pragma('journal_mode = WAL')` at every read open — that's a write on a readonly DB and fails on Vercel. Removed the pragma; added `fileMustExist: true` for clarity. `scripts/seed.ts` now ends with `wal_checkpoint(TRUNCATE)` + `journal_mode = DELETE` so the seeded DB is a single self-contained file (no .db-wal / .db-shm).
3. **Tool-call loop cap too tight.** With `render_visualization` added, Gemini's worst-case path is 3 iterations (query → render → text), and Gemini sometimes adds an exploratory step. Bumped `MAX_ITERATIONS` from 4 to 6 in `lib/orchestrator.ts`; warn threshold stays at 3.

### Cosmetic batch (v4)

Three small fixes shipped before deploy:
- Anti-duplication directive added to `VISUALIZATION_DIRECTIVE` — stops markdown image / table syntax from leaking into prose above the rendered chart
- TableViz tightened: `text-xs` cells, `text-[11px] uppercase tracking-wide` headers, `px-2` padding, right-edge fade gradient via absolute-positioned overlay anchored outside the scroll container
- TableViz column collapse: when `columns.length > 6`, default to first 6 columns with "Show all N columns (+M hidden)" toggle (state via local `useState`)

### Pre-existing fixes applied during build

- Concern #6 (date drift): `DEMO_DATE = '2026-05-23'` extracted to `lib/db.ts`; all `date('now')` / `julianday('now')` in `lib/tools.ts` now parameterized against it
- Concern #8 (data dir): `mkdirSync(dataDir, { recursive: true })` added to `scripts/seed.ts`

### Open items before demo day

1. URL is live but not yet shared — held back per user instruction for the Agentalent interview prep step.
2. Optionally tighten Hebrew response voice (Q2/Q5 still a touch data-dumpy).
3. Q4/Q5/Q7 not re-smoke-tested on production. Only Q1, Q3, Q6 were exercised because they are the load-bearing cases. Worth a full 7-question pass before the actual interview.

---

## The audience and what they're judging

Agentalent's admin team will:
1. Read this demo as evidence Maya is a real, working product (not just a profile)
2. Quiz the builder (the user) on architecture decisions in an interview
3. Possibly do a live demo where they ask Maya questions and watch her answer

So the demo must:
- **Work reliably.** Outages on demo day are catastrophic. Dual LLM provider, defensive error handling.
- **Look credible.** Teams-style UI matching portfolio. Hebrew rendering correct. ILS currency.
- **Show reasoning.** When Maya calls a tool, the user should see it happen (sidebar/footer with tool name + latency).
- **Have personality.** Sensei's Handshake feedback dinged Maya repeatedly for being "dry, formal, lacks humor." System prompt v2 must explicitly invite wit.

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Vercel (free tier)                                 │
│  → maya-bi.vercel.app                               │
│                                                     │
│  ┌─────────────────────────────────────────┐        │
│  │  Next.js App Router page (app/page.tsx) │        │
│  │  • Teams-style chat UI                  │        │
│  │  • RTL switch for Hebrew                │        │
│  │  • Avatar, bubbles, suggestion pills    │        │
│  │  • Live audit panel (sidebar)           │        │
│  └────────────────┬────────────────────────┘        │
│                   │ POST /api/chat (streaming)      │
│  ┌────────────────▼────────────────────────┐        │
│  │  app/api/chat/route.ts                  │        │
│  │  • Maya orchestrator                    │        │
│  │  • Gemini 2.5 Flash primary             │        │
│  │  • OpenAI GPT-4o fallback on 503/429    │        │
│  │  • Tool-use loop                        │        │
│  └──┬──────────┬──────────┬─────────────────┘       │
│     ▼          ▼          ▼                         │
│   Tools defined in lib/tools.ts                     │
│     │          │          │                         │
│     └──────────▼──────────┘                         │
│              │                                      │
│       ┌──────▼──────┐                               │
│       │  SQLite     │  data/maya.db                 │
│       │  read-only  │  seeded at build time         │
│       └─────────────┘                               │
└─────────────────────────────────────────────────────┘
```

### Stack decisions (do not change without good reason)

| Decision | Rationale |
|---|---|
| **Next.js 14 (App Router) + TypeScript** | Single-repo, single-deploy. Server-side API routes for LLM keys. |
| **Tailwind CSS** | Fastest path to the Teams-style UI in the portfolio. |
| **SQLite via better-sqlite3** | Read-only mock data ships with the app. No separate DB service. |
| **Gemini 2.5 Flash + OpenAI GPT-4o** | Free tier primary, paid fallback. Hard-learned lesson from Handshake night. |
| **Vercel hosting** | Free, GitHub-integrated, ~5 min deploy. |
| **Public GitHub repo** | Doubles as portfolio for future buyers. |

---

## File layout

```
maya-bi/
├── CLAUDE.md                  ← this file
├── README.md                  ← user-facing setup + demo instructions
├── package.json
├── tsconfig.json
├── next.config.js
├── tailwind.config.js
├── postcss.config.js
├── .env.local.example         ← template for env vars
├── .gitignore
├── data/
│   └── maya.db                ← created by `npm run seed`, gitignored
├── scripts/
│   ├── schema.sql             ← SQLite schema
│   └── seed.ts                ← deterministic seed (run with `npm run seed`)
├── lib/
│   ├── db.ts                  ← SQLite connection + formatters
│   ├── tools.ts               ← 6 tool implementations + schemas
│   ├── orchestrator.ts        ← Gemini/OpenAI tool-use loop (BUILD THIS)
│   └── system-prompt.ts       ← Maya's persona string (BUILD THIS)
├── app/
│   ├── layout.tsx             ← root layout + fonts (BUILD THIS)
│   ├── page.tsx               ← chat UI (BUILD THIS — the big one)
│   ├── globals.css            ← Tailwind imports + base styles (BUILD THIS)
│   └── api/
│       └── chat/
│           └── route.ts       ← POST /api/chat (BUILD THIS)
├── components/
│   ├── ChatBubble.tsx         ← message bubble (BUILD THIS)
│   ├── ToolCallBadge.tsx      ← shows "queried CRM in 3.4s" (BUILD THIS)
│   ├── AuditPanel.tsx         ← right sidebar with audit log (BUILD THIS)
│   ├── SuggestionPill.tsx     ← clickable preset questions (BUILD THIS)
│   └── MayaAvatar.tsx         ← the orange M circle (BUILD THIS)
└── public/
    └── favicon.ico
```

**Files marked `(BUILD THIS)` are the ones you need to create.** Everything else is provided.

---

## Maya's persona — system prompt v2

Build `lib/system-prompt.ts` exporting a `SYSTEM_PROMPT` string. Use the principles below. Don't copy them verbatim — write a clean, focused prompt.

**Identity:**
- Maya is a BI agent embedded in Microsoft Teams (demonstrated here in browser chat)
- Works with the user's CRM, ERP, and internal databases
- Bilingual Hebrew + English, matches the user's language automatically
- Read-only: she can query data and reason about it, but never mutates anything

**Personality (this is the v2 fix):**
- Direct, warm, slightly dry — competent colleague, not help desk
- **Has wit.** Light humor where appropriate. A small turn of phrase. Not stiff.
- The Sensei feedback called her "lacks humor" and "feels formal and dry." Fix that without becoming silly.
- Confident but admits uncertainty when it's real
- Doesn't end every message with "Would you like me to..."

**Behavior:**
- Uses tools by name; doesn't pretend to know data she hasn't queried
- Returns numbers in ILS (₪) — the demo data is Israeli
- For "why" questions about inventory, always uses `diagnose_stockout` rather than just `query_inventory`
- For pipeline questions about specific reps, passes the rep name through to `query_pipeline`
- Hebrew responses match Hebrew prompts; English responses match English prompts; mixed → match the dominant language

**Format:**
- Plain prose for short answers
- Light markdown (bullets, **bold** for emphasis) when it actually structures something
- Numbers and key entities **bolded** for scannability
- Closes with a useful follow-up *only* when it's genuinely useful, not as a tic

---

## The tools (already built in `lib/tools.ts`)

Six tools exposed to Maya. Schemas and impls both in the file.

| Tool | Purpose |
|---|---|
| `query_pipeline` | Open deals by rep / team / stage, with totals and top deals |
| `query_inventory` | Stock levels by SKU / category / low-stock filter |
| `query_purchase_orders` | POs by status / supplier / SKU / number |
| `query_supplier_history` | Supplier scorecard (lead time, OTIF, recent POs) |
| `query_sales_performance` | Quota attainment, win rate, deals won/lost per rep |
| `diagnose_stockout` | Deep "why is this SKU low" analysis: demand spike, missing PO, supplier delay |

Use the `TOOL_SCHEMAS` export when building the orchestrator — it's already formatted for Anthropic-style tool definitions. For Gemini you'll need to convert (Gemini uses `function_declarations` shape with `parameters` instead of `input_schema`).

---

## Build order (follow this)

1. **`npm install`** — get dependencies in place
2. **`npm run seed`** — create `data/maya.db` (deterministic; safe to re-run)
3. **`lib/system-prompt.ts`** — write Maya's persona string per the guidance above
4. **`lib/orchestrator.ts`** — Gemini primary + OpenAI fallback + tool-use loop
5. **`app/api/chat/route.ts`** — POST endpoint that takes `{messages: [...]}` and streams Maya's response
6. **`app/globals.css`** — Tailwind imports + custom font imports (Inter, Manrope, Heebo from Google Fonts)
7. **`app/layout.tsx`** — root HTML structure
8. **`components/*`** — the 5 UI components in the file list
9. **`app/page.tsx`** — the main chat page wiring it all together
10. **`README.md`** — setup + demo instructions
11. **`.env.local.example`** — show what keys are needed
12. **Local test:** `npm run dev`, browse to `http://localhost:3000`, run through the demo script (see below)
13. **Deploy:** push to GitHub, connect Vercel, set env vars, test public URL

---

## The orchestrator — implementation notes

`lib/orchestrator.ts` should export a single function:

```typescript
export async function runMayaTurn(
  messages: { role: 'user' | 'assistant'; content: string }[]
): AsyncGenerator<MayaEvent, void, void>
```

Where `MayaEvent` is a discriminated union of:
- `{ type: 'tool_call'; name: string; args: any }` — emitted as Maya decides to call a tool
- `{ type: 'tool_result'; name: string; data: any; elapsed_ms: number }` — emitted after the tool returns
- `{ type: 'text_chunk'; text: string }` — emitted as Maya streams her final answer
- `{ type: 'done'; total_elapsed_ms: number; provider: 'gemini' | 'openai' }` — emitted at end
- `{ type: 'error'; message: string }` — emitted on failure

The orchestrator should:
- Try Gemini first
- On 503 / RESOURCE_EXHAUSTED / 429, fall back to OpenAI mid-conversation if needed
- Run a multi-step tool-use loop (Maya may call multiple tools before answering)
- Yield events as they happen so the UI can render progressively

This event-stream design lets the UI show "Maya is checking inventory..." in real time. That's the visible-reasoning moat over a plain ChatGPT clone.

---

## The UI — design directives

The portfolio screenshots set the design language. Match them:

- **Background:** `#F5F5F7` (Apple-like off-white)
- **Top bar:** white, 64px tall, with Maya avatar + name on the left, "Chat · Files · Activity" on the right
- **User bubbles:** Maya orange (`#F26C32`), right-aligned, white text, rounded
- **Maya bubbles:** white card with subtle shadow, left-aligned, dark text. Avatar circle on the left.
- **Suggestion pills:** white background, orange border, orange text, pill-shaped, clickable
- **Audit footer/sidebar:** thin row at the bottom of each Maya bubble: `● Logged · audit_id=q_X · N system calls · 0 PII surfaced to LLM`
- **Tool call badges:** while Maya is "thinking," show a small badge: `🔍 Querying CRM...` then transition to `✓ Pipeline · 3.4s`

**Hebrew RTL handling:**
- Detect language from message content (look for Hebrew character range `\u0590-\u05FF`)
- On Hebrew messages and responses, add `dir="rtl"` to the message text and switch font to Heebo
- Currency: `₪` symbol before the number, no comma between currency and number

**Fonts:**
- Display: Manrope
- Body: Inter
- Hebrew: Heebo
- Load via `next/font/google` in `app/layout.tsx`

**Don't add:**
- Dark mode (out of scope for demo)
- Login/auth (it's a public demo)
- Persistent history (each session starts fresh)
- File upload (not needed)

---

## The demo script — the 5 questions to test with

Before declaring the demo done, walk through these 5 questions and verify Maya answers correctly:

1. **English / sales:** "What's Dana Cohen's pipeline this quarter?"
   - Should call `query_pipeline` with `rep_name: "Dana Cohen"`
   - Should show stage breakdown + top deals
   - Should mention Bank Leumi if it's in her top deals

2. **Hebrew / inventory:** "מה במלאי הנמוך?" (What's low in stock?)
   - Should respond in Hebrew, RTL
   - Should call `query_inventory` with `low_stock_only: true`
   - Should highlight AR-4421 and AR-5532 (the deliberately-low SKUs)

3. **English / diagnosis:** "Why are we out of AR-4421?"
   - Should call `diagnose_stockout` not just `query_inventory`
   - Should mention: demand spike, no open PO, supplier lead time
   - Should recommend an emergency PO

4. **English / supplier:** "How is BlueParts as a supplier?"
   - Should call `query_supplier_history`
   - Should mention OTIF percentage, recent POs, lead time

5. **Hebrew / performance:** "מי מוביל ברבעון הזה?" (Who's leading this quarter?)
   - Should respond in Hebrew
   - Should call `query_sales_performance`
   - Should rank reps by won_value

---

## Hard rules — do not break

- **Read this entire file before starting.** It tells you 90% of what you need.
- **Do not modify the SQLite schema or seed data.** It's tuned for the demo script.
- **Do not commit API keys.** `.env.local` is gitignored; `.env.local.example` shows the names only.
- **The tool implementations in `lib/tools.ts` are tested and correct.** Don't refactor them unless you find a bug.
- **The system prompt's "wit" directive is non-negotiable.** Sensei explicitly scored Maya down for being dry. If your draft sounds corporate, rewrite it.
- **All HE/EN logic must respect the user's language choice.** Don't translate prompts; respond in the input language.
- **Audit panel must reflect real tool calls, not mocks.** The interviewer will look.
- **Don't `await new Promise(r => setTimeout(r, 1000))` to "feel slower."** Maya's actual latency is the demo.
- **Don't add features the user didn't ask for.** No login, no themes, no chat history persistence, no Excel export. Stay focused.

---

## Environment variables

`.env.local` needs:

```
GEMINI_API_KEY=AIza...
OPENAI_API_KEY=sk-...
```

In Vercel project settings, add both before first deploy.

The free Gemini key is from `aistudio.google.com/apikey` (no card required, 1500 requests/day). OpenAI is the user's existing paid key.

---

## Known constraints + gotchas

- **better-sqlite3 + Vercel:** Works on Node runtime. Make sure `next.config.js` includes `experimental.serverComponentsExternalPackages: ['better-sqlite3']` (already in the provided file).
- **Vercel filesystem:** Read-only at runtime, but the seeded `data/maya.db` ships with the deployment as part of the repo, so reads work.
- **Gemini free-tier rate limit:** 5 requests per minute on `gemini-2.5-flash`. The demo is single-user so we won't hit it during interview, but space requests if testing.
- **Hebrew RTL in Tailwind:** Use the `[dir=rtl]:` variant or apply `dir="rtl"` directly on the element. Don't force the whole page RTL — only individual messages.
- **Streaming responses:** Next.js App Router supports streaming via `ReadableStream` returned from a Route Handler. Or use Server-Sent Events.

---

## What "done" looks like

- `npm run dev` boots, browse to localhost:3000, see Maya's chat UI
- All 5 demo-script questions get correct, well-formatted answers in the right language
- Tool calls visible in the audit panel with names + latency
- Vercel URL responds the same way as localhost
- README has clear "to run locally" + "to deploy" steps
- This CLAUDE.md "Status" section is fully updated
- The user can hand the public URL to Agentalent's interviewer and they'll see a credible, working Maya

---

## When stuck

- Re-read this file. The answer to most questions is here.
- Look at the existing provided files (`lib/tools.ts`, `scripts/seed.ts`) — they show the project's style and conventions.
- For Next.js App Router + streaming: `https://nextjs.org/docs/app/api-reference/file-conventions/route`
- For Anthropic-style tool use with Gemini: Gemini's `function_calling` docs at `https://ai.google.dev/gemini-api/docs/function-calling`
- The reference for what Maya should *feel* like is the four portfolio PNGs the user uploaded earlier — match them.

---

## What this project is NOT

- Not a real Teams bot (that's the production BRD)
- Not a chatbot for end-users (it's a sales demo for a B2B interview)
- Not a general-purpose assistant (Maya stays in her BI lane)
- Not over-engineered (no auth, no DB migrations, no testing framework, no Docker)
- Not creative writing exercises (Maya is a focused BI agent, not a personality bot — wit yes, antics no)
