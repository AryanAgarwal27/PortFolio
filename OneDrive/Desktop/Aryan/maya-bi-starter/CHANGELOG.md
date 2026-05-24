# Changelog

Build history for the Maya BI demo. One line per meaningful change, grouped
by version. Versions correspond to user-driven build prompts during the
project session — not semver.

## v5 — close-out fixes (2026-05-24)

- Visualization directive flipped to do-first framing with a concrete one-shot example (`'Proposal stage carries the quarter at ₪30M, more than 2× any other bucket.' [chart] 'Worth pushing those into negotiation.'`)
- Strict no-fabrication clause appended to the directive: values must come from prior tool results; zero-row queries skip the visualization entirely
- `render_visualization` tool now accepts a `RenderVizContext` carrying `priorResults` from earlier turns; recursively walks them to build a "known string values" set and warns on >30% unknown labels in the spec
- Orchestrator threads `priorResults` through `callTool` in both Gemini and OpenAI provider paths; only successful non-`render_visualization` results are accumulated
- OpenAI path's `tool_result` event now propagates `rows_returned` (regression fix; Gemini path was already correct)
- Q7 hallucination eliminated — 3/3 production runs returned the two real late POs (PO-22918 / PO-22933) with zero fabrication
- Q6 prose still missing across both runs — third directive iteration did not land. Documented; not iterating further. Likely an OpenAI tool-call-as-final-action behavior, not a prompt-solvable issue.
- Demo build frozen at this point pending Agentalent interview.

## v4 — production deploy + cosmetic fixes (2026-05-23)

- Anti-duplication directive added to `VISUALIZATION_DIRECTIVE`: stops markdown image/table syntax leaking into prose above the rendered chart
- `TableViz` tightened: `text-xs` cells, `text-[11px] uppercase tracking-wide` headers, `px-2` padding, right-edge fade gradient (24px linear-gradient overlay anchored outside the scroll container)
- `TableViz` column collapse: when `columns.length > 6`, defaults to first 6 columns with `Show all N columns (+M hidden)` toggle (local `useState`)
- Deployed to Vercel CLI as `aryanagarwal27s-projects/maya-bi`; URL aliased to `https://maya-bi.vercel.app`
- Deploy issue: `data/maya.db` not in serverless function bundle — fixed via `experimental.outputFileTracingIncludes['/api/chat'] = ['./data/maya.db']`
- Deploy issue: SQLite `journal_mode = WAL` pragma threw on Vercel's read-only filesystem — removed pragma from `lib/db.ts`, added `fileMustExist: true`; seed script now ends with `wal_checkpoint(TRUNCATE)` + `journal_mode = DELETE` so the DB is a single self-contained file
- Deploy issue: 4-iteration tool-call cap was too tight for chart flows — bumped `MAX_ITERATIONS` to 6 in `lib/orchestrator.ts`; warn threshold stays at 3
- `data/maya.db` line lifted from `.gitignore` so the seeded file ships with the repo

## v3 — language toggle + chart rendering (2026-05-23)

- `LanguageToggle` segmented control added to the header (EN / עב), pill state via `aria-pressed`
- `SystemNoteRow` component for thin gray "Switched to Hebrew" / "עברתי לאנגלית" separator lines (banner phrased in the language being left)
- Page-level `language: 'en' | 'he'` state; each Maya bubble stores the language it was sent with; `ChatBubble` takes an explicit `lang` prop (auto-detect via content preserved as fallback)
- Route handler accepts `language` from request body; orchestrator builds `buildSystemPrompt(language)` appending `VISUALIZATION_DIRECTIVE` + `LANGUAGE_DIRECTIVE`
- **Load-bearing language fix:** `injectUserTurnDirective` in `lib/orchestrator.ts` prepends `[Respond in English.] ` / `[השב בעברית.] ` to the last user message inside the LLM call only; UI conversation history stays clean. Resolved Q3 language drift that the system-prompt-level directive could not fix.
- Mid-turn fallback rule relaxed: hand off to OpenAI any time before the first text chunk (was: before first event)
- New `render_visualization` tool with bar / line / donut / table / KPI tile types; per-type validation; echoes validated spec back as data
- Schema converter compatibility: `rows` field on table viz is `array<object>` (column-keyed), not `array<array>` — Gemini's strict OpenAPI validator rejected the nested-array shape
- New `components/Visualization.tsx` using Recharts 3.8.1: horizontal bar with right-labelled values, line with monotone curve, donut with absolute-positioned center total, table with auto-detected numeric columns, KPI tile with up/down/flat delta colors
- Maya orange (#F26C32) primary chart color; donut palette progressively desaturated; charts always render LTR inside RTL containers via explicit `dir="ltr"` wrapper
- `tool_result` event now propagates `rows_returned` from the tool result through to the UI's audit panel
- Full 7-question demo passed locally on the OpenAI fallback path

## v2 — UI build (2026-05-23)

- `app/layout.tsx` with `next/font/google` loading Inter / Manrope / Heebo as CSS variables; `tailwind.config.js` fontFamily switched to `var(--font-*)` references
- `app/globals.css` with Tailwind directives, scrollbar styling, base background `#F5F5F7`
- 5 components built: `MayaAvatar` (orange M circle), `ChatBubble` (user + maya variants with audit footer + Hebrew detection), `ToolCallBadge` (running/done/failed states with per-tool labels), `SuggestionPill` (client component for onClick), `AuditPanel` (sidebar with provider label, per-call args/elapsed/rows)
- `app/page.tsx` live chat: conversation state machine, async-iterator NDJSON parser, MarkdownLite (bold + bullets), Composer with Enter-to-send, Hebrew-aware textarea direction
- `app/api/chat/route.ts` POST handler returning a `ReadableStream<Uint8Array>` of NDJSON with per-line flush, 5s heartbeat, `X-Accel-Buffering: no` for proxy buffering
- Static preview at `app/page.tsx` (later replaced by live chat) used for v2 verification — confirmed English bubbles render LTR/Inter and Hebrew bubbles render RTL/Heebo via `getComputedStyle` in a real browser

## v1 — tools + orchestrator (2026-05-23)

- `lib/system-prompt.ts`: Maya persona v2 with explicit wit directive, three voice-by-example pairs ("a spike is a spike", "a late supplier is late", "a rep at 38% of quota is behind"), Hebrew safety rail against pasted English status enums
- `lib/orchestrator.ts`: `AsyncGenerator<MayaEvent>` emitting `tool_call` / `tool_result` / `text_chunk` / `done` / `error`. Gemini 2.5 Flash primary, OpenAI GPT-4o fallback before first event (relaxed in v3). 4-iteration safety cap with warn at iteration ≥3. Private Anthropic→Gemini schema converter using the `Type` enum.
- API surface verified against `@google/genai@0.3.1` typings before writing — `GoogleGenAI`, `Tool`, `FunctionDeclaration`, `Type`, `FunctionCallingConfigMode`, `generateContentStream` shape
- Next.js bumped from 14.2.18 to 14.2.35 for the CVE patch
- `npm install recharts` (3.8.1)

## v0 — scaffold + pre-existing fixes (2026-05-23)

- Read CLAUDE.md and project files; aligned on architecture and 13-step build order
- `DEMO_DATE = '2026-05-23'` constant extracted into `lib/db.ts`; all `date('now')` / `julianday('now')` calls in `lib/tools.ts` reparameterized against it so demand windows don't drift off the seeded data after the real wall clock moves
- `mkdirSync(dataDir, { recursive: true })` added to `scripts/seed.ts` (better-sqlite3 creates the .db file but not the parent directory)
- `npm install` (467 packages); `npm run seed` (25 accounts, 200 deals, 12 inventory, 8 suppliers, 31 POs, 372 movements)
