# Maya — Teams BI Analyst (Demo)

A working browser demo of **Maya**, a Microsoft Teams BI analyst verified on
[agentalent.ai](https://agentalent.ai) with a Silver Handshake badge. Maya
answers questions about sales, inventory, suppliers, and procurement in
Hebrew or English by querying mock Israeli BI data.

**Live demo:** <https://maya-bi.vercel.app>

The production version is a Teams bot wired into real CRM/ERP/inventory
systems. This demo reproduces Maya's reasoning loop and tool design against
deterministic seeded data, so the behaviour you see here is the behaviour
the production agent ships with.

## What's inside

- **Next.js 14.2.35 (App Router) + TypeScript**, deployed to Vercel
- **SQLite (better-sqlite3)** seeded with Israeli accounts (Bank Leumi, Teva,
  Check Point, Clalit, Mobileye, Wix, etc.), 200 deals, 12 SKUs, 8 suppliers,
  31 POs, 30 days of stock movements
- **7 tools**: `query_pipeline`, `query_inventory`, `query_purchase_orders`,
  `query_supplier_history`, `query_sales_performance`, `diagnose_stockout`,
  `render_visualization` (bar / line / donut / table / KPI tile via Recharts)
- **Gemini 2.5 Flash primary, OpenAI GPT-4o fallback** — the orchestrator
  switches providers when Gemini hard-fails (429 / 503 / RESOURCE_EXHAUSTED
  / missing key), up to the first user-visible text chunk; after that mid-
  turn switches would risk inconsistent output so an error surfaces instead.
- **Session-level language toggle** (EN / עב) in the header. Maya's reply
  language follows the toggle, not auto-detection of conversation history.
  The orchestrator injects a per-turn `[Respond in English.]` /
  `[השב בעברית.]` prefix on the last user message inside the LLM call only.
- **Bilingual Hebrew + English** with per-message RTL detection and
  Heebo / Inter font switching. Hebrew responses keep SKUs in Latin
  characters and translate status enums into Hebrew prose.
- **Live audit panel** showing every tool call with args, latency, row
  counts, and the provider that answered the turn
- **Provenance check** in `render_visualization` — warns if >30% of the
  labels in a chart spec weren't present in earlier tool results in the
  same session (catches the model fabricating rows)

## Try these questions

Five preset suggestion pills on the empty chat, plus two visualization
prompts:

**English**
- *What's Dana Cohen's pipeline this quarter?* → `query_pipeline`
- *Why are we out of AR-4421?* → `diagnose_stockout` (not just `query_inventory`)
- *How is BlueParts as a supplier?* → `query_supplier_history`
- *Show me my pipeline by stage as a chart.* → `query_pipeline` + `render_visualization(bar)`
- *Give me a table of all late POs.* → `query_purchase_orders` + `render_visualization(table)`

**Hebrew** (toggle to עב first)
- *מה במלאי הנמוך?* → `query_inventory(low_stock_only=true)`
- *מי מוביל ברבעון הזה?* → `query_sales_performance`

## Run locally

```bash
npm install
cp .env.local.example .env.local
# Fill in GEMINI_API_KEY and OPENAI_API_KEY in .env.local

npm run seed   # creates data/maya.db with deterministic mock data
npm run dev
```

Open <http://localhost:3000>. (If port 3000 is in use, Next falls back to
3001 — check the dev-server output.)

### Environment variables

Both keys go in `.env.local` (which is gitignored):

```
GEMINI_API_KEY=AIza...       # free, from https://aistudio.google.com/apikey
OPENAI_API_KEY=sk-proj-...   # from https://platform.openai.com/api-keys
```

Gemini's free tier is 5 requests/minute, 1500/day — enough for the
interview demo. OpenAI is the safety net for the 503/429 cases.

If only one key is present, the orchestrator still works: the missing-key
case is treated as a hard-fail of that provider and the other one takes
over automatically.

## Deploy

The production deployment lives at <https://maya-bi.vercel.app>. To
redeploy from your local working copy:

```bash
npx vercel --prod
```

The Vercel project (`aryanagarwal27s-projects/maya-bi`) already has both
env vars set. The seeded `data/maya.db` ships with the deployment via
`experimental.outputFileTracingIncludes` in `next.config.js` — Next's file
tracer wouldn't otherwise include files that aren't imported by JS.

## Architecture

```
Browser (Teams-style chat UI, NDJSON stream reader)
    │
    │ POST /api/chat   { messages: [...], language: 'en' | 'he' }
    ▼
Next.js Route Handler (app/api/chat/route.ts)
    │  NDJSON stream out: one event per line, flushed per write,
    │  5-second heartbeats during long tool calls, X-Accel-Buffering: no
    ▼
Maya orchestrator (lib/orchestrator.ts)
    │  AsyncGenerator<MayaEvent> — tool_call / tool_result / text_chunk
    │  / done / error events. Gemini 2.5 Flash primary, OpenAI GPT-4o
    │  fallback (only before the first yielded text chunk).
    │  Injects [Respond in <lang>.] prefix to the last user message;
    │  appends visualization + language directives to the system prompt.
    ▼
7 typed tools (lib/tools.ts)
    │  6 read-only SQLite tools + render_visualization (validates spec,
    │  echoes back to UI, runs provenance check against priorResults).
    ▼
SQLite (data/maya.db, read-only at runtime)
```

See [`CLAUDE.md`](./CLAUDE.md) for the full architectural notes, the
system prompt design, the orchestrator's failure-handling rules, and the
project's hard rules. See [`../DEMO_TEST_RESULTS.md`](../DEMO_TEST_RESULTS.md)
for the end-to-end test results across v3 (local), v4 (cosmetic), and
v5 (close-out smoke test on production). See
[`../CHANGELOG.md`](../CHANGELOG.md) for the build history.

## Project layout

```
maya-bi/
├── CLAUDE.md              project memory & build directives
├── README.md              this file
├── data/maya.db           seeded SQLite (committed; ships with deploy)
├── scripts/
│   ├── schema.sql         table definitions
│   └── seed.ts            deterministic seed (seed=42) + WAL collapse
├── lib/
│   ├── db.ts              SQLite connection + DEMO_DATE constant
│   ├── tools.ts           7 tools + TOOL_SCHEMAS (Anthropic shape)
│   ├── system-prompt.ts   Maya's persona (v2 — wit directive)
│   └── orchestrator.ts    provider-agnostic tool-use loop
├── app/
│   ├── layout.tsx         Inter / Manrope / Heebo via next/font/google
│   ├── globals.css        Tailwind + base styles
│   ├── page.tsx           live chat UI (client component, toggle, charts)
│   └── api/chat/route.ts  POST /api/chat — NDJSON stream
└── components/
    ├── MayaAvatar.tsx
    ├── ChatBubble.tsx      (lang prop drives direction; content fallback)
    ├── ToolCallBadge.tsx
    ├── SuggestionPill.tsx
    ├── AuditPanel.tsx
    └── Visualization.tsx   bar/line/donut/table/KPI via Recharts
```

## License

MIT. Built for the Agentalent.ai interview process.
