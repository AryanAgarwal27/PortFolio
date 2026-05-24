/**
 * Maya orchestrator: provider-agnostic tool-use loop.
 *
 * - Gemini 2.5 Flash is primary, OpenAI GPT-4o is the fallback.
 * - The fallback only activates if Gemini fails BEFORE the first event has
 *   been yielded. Mid-turn failures surface to the user as an error event
 *   rather than producing a half-Gemini / half-OpenAI response.
 * - The schema converter (Anthropic-shape TOOL_SCHEMAS -> Gemini Type enum)
 *   lives here as a private detail. OpenAI's shape is a near-passthrough.
 */
import {
  FunctionCallingConfigMode,
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Schema,
  type Tool,
} from '@google/genai';
import OpenAI from 'openai';
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';

import { SYSTEM_PROMPT } from './system-prompt';
import { TOOL_SCHEMAS, callTool, type ToolName } from './tools';

// ─── Public types ──────────────────────────────────────────────────────

export type Provider = 'gemini' | 'openai';

export type MayaEvent =
  | {
      type: 'tool_call';
      id: string;
      name: ToolName;
      args: Record<string, unknown>;
    }
  | {
      type: 'tool_result';
      id: string;
      name: ToolName;
      data: unknown;
      elapsed_ms: number;
      ok: boolean;
      rows_returned?: number;
    }
  | { type: 'text_chunk'; text: string }
  | { type: 'done'; total_elapsed_ms: number; provider: Provider }
  | { type: 'error'; message: string; provider?: Provider };

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type Language = 'en' | 'he';

export interface RunOptions {
  /** Session-level language toggle. Appended to the system prompt as an
   *  explicit per-turn directive that overrides Maya's auto-detect. */
  language?: Language;
}

// Runtime additions to the saved system prompt. Kept here so the SYSTEM_PROMPT
// file stays the canonical persona and these stay reversible per turn.
const VISUALIZATION_DIRECTIVE = `When the user asks to see, visualize, chart, graph, plot, or show data, you call render_visualization after pulling the underlying numbers with the relevant query tool. Choose the chart type that fits: bar for category comparisons, line for time series, donut for share-of-total (max 5 slices), table for listings of items with multiple attributes, KPI tile for a single headline number with a delta. If a chart wouldn't help, just answer in prose — don't force a visualization.

When you call render_visualization, the UI renders the chart, table, or KPI tile automatically from the tool result. Around the visualization, write a one-sentence headline insight first — the observation a senior analyst would say while pointing at it. Optionally close with a one-line recommendation if there's a clear next action. Example shape: 'Proposal stage carries the quarter at ₪30M, more than 2× any other bucket.' [chart] 'Worth pushing those into negotiation.' Don't restate row-by-row data the visualization already shows.

The values in the visualization must come exclusively from a prior tool result in this conversation. Do not summarize, infer, paraphrase, or interpolate values. If the underlying query returned 1 row, the table has 1 row. If it returned 0 rows, do not call render_visualization at all — answer in prose that no records matched.`;

const LANGUAGE_DIRECTIVE: Record<Language, string> = {
  en: 'Respond in English only.',
  he: 'השב בעברית בלבד.',
};

// Short prefix prepended to the last user message inside the LLM call only.
// This is the load-bearing language fix — placing the directive adjacent to
// the user turn beats the system-prompt placement because conversation
// history can dominate the system message but cannot override a directive
// inside the message the model is actively responding to.
const USER_TURN_PREFIX: Record<Language, string> = {
  en: '[Respond in English.] ',
  he: '[השב בעברית.] ',
};

function buildSystemPrompt(language?: Language): string {
  const parts = [SYSTEM_PROMPT, VISUALIZATION_DIRECTIVE];
  if (language) parts.push(LANGUAGE_DIRECTIVE[language]);
  return parts.join('\n\n');
}

/** Returns a NEW messages array with the directive prepended to the last
 *  user message. The directive lives only inside the LLM call; the UI's
 *  conversation history (which the caller still owns) is untouched. */
function injectUserTurnDirective(
  messages: ChatMessage[],
  language?: Language,
): ChatMessage[] {
  if (!language) return messages;
  const out = messages.slice();
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].role === 'user') {
      out[i] = {
        ...out[i],
        content: USER_TURN_PREFIX[language] + out[i].content,
      };
      return out;
    }
  }
  return out;
}

// ─── Tuning ────────────────────────────────────────────────────────────

const GEMINI_MODEL = 'gemini-2.5-flash';
const OPENAI_MODEL = 'gpt-4o';
// Bumped from 4 to 6 after adding render_visualization. Worst expected case
// is now query → render → final text (3 iterations), plus a buffer for
// Gemini's tendency to re-check itself. Warn threshold stays at 3 — if Maya
// is routinely past it, the prompt or tooling needs investigation.
const MAX_ITERATIONS = 6;
const ITERATION_WARN_THRESHOLD = 3;

// ─── Public entry point ────────────────────────────────────────────────

export async function* runMayaTurn(
  messages: ChatMessage[],
  options: RunOptions = {},
): AsyncGenerator<MayaEvent, void, void> {
  const startedAt = Date.now();
  const systemPrompt = buildSystemPrompt(options.language);
  // Prepend a [Respond in English.] / [השב בעברית.] prefix to the last user
  // turn going INTO the LLM. The UI's conversation state is untouched —
  // bubbles still show what the user typed.
  const messagesForLLM = injectUserTurnDirective(messages, options.language);
  // Fallback rule: hand off to OpenAI on a Gemini hard-fail UP TO the point
  // where Gemini has streamed user-visible text. Tool-only events are
  // recoverable (OpenAI re-runs the turn fresh; the UI keeps Gemini's
  // already-emitted tool badges, which is an honest record of what
  // happened). Once text is mid-stream, we can't switch cleanly so we
  // surface the error.
  let yieldedText = false;

  try {
    for await (const ev of runWithGemini(messagesForLLM, systemPrompt)) {
      if (ev.type === 'text_chunk') yieldedText = true;
      yield ev;
    }
    yield {
      type: 'done',
      total_elapsed_ms: Date.now() - startedAt,
      provider: 'gemini',
    };
    return;
  } catch (err) {
    if (!yieldedText && isHardFail(err)) {
      console.warn(
        '[orchestrator] Gemini hard-failed before text stream; falling back to OpenAI:',
        errorMessage(err),
      );
      try {
        for await (const ev of runWithOpenAI(messagesForLLM, systemPrompt)) {
          yield ev;
        }
        yield {
          type: 'done',
          total_elapsed_ms: Date.now() - startedAt,
          provider: 'openai',
        };
        return;
      } catch (err2) {
        yield {
          type: 'error',
          message: `OpenAI fallback also failed: ${errorMessage(err2)}`,
          provider: 'openai',
        };
        return;
      }
    }
    yield {
      type: 'error',
      message: errorMessage(err),
      provider: 'gemini',
    };
  }
}

// ─── Provider: Gemini 2.5 Flash ────────────────────────────────────────

async function* runWithGemini(
  messages: ChatMessage[],
  systemPrompt: string,
): AsyncGenerator<MayaEvent> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw makeHardFail('GEMINI_API_KEY not set in environment');

  const ai = new GoogleGenAI({ apiKey });
  const tools = toGeminiTools();

  const contents: Content[] = messages.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content }],
  }));

  // Track successful non-visualization tool results so render_visualization
  // can sanity-check provenance of the values Maya plans to render.
  const priorResults: Array<{ name: string; data: unknown }> = [];

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    if (iter + 1 >= ITERATION_WARN_THRESHOLD) {
      console.warn(
        `[orchestrator] Maya at iteration ${iter + 1}/${MAX_ITERATIONS} (gemini) — over-using tools?`,
      );
    }

    const stream = await ai.models.generateContentStream({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction: systemPrompt,
        tools,
        toolConfig: {
          functionCallingConfig: { mode: FunctionCallingConfigMode.AUTO },
        },
      },
    });

    const pending: Array<{
      id: string;
      name: ToolName;
      args: Record<string, unknown>;
    }> = [];

    for await (const chunk of stream) {
      const calls = chunk.functionCalls;
      if (calls && calls.length > 0) {
        for (const fc of calls) {
          if (!fc.name) continue;
          const id = fc.id ?? freshId();
          const call = {
            id,
            name: fc.name as ToolName,
            args: (fc.args ?? {}) as Record<string, unknown>,
          };
          pending.push(call);
          yield {
            type: 'tool_call',
            id: call.id,
            name: call.name,
            args: call.args,
          };
        }
      }
      const text = chunk.text;
      if (text) yield { type: 'text_chunk', text };
    }

    if (pending.length === 0) return;

    contents.push({
      role: 'model',
      parts: pending.map((c) => ({
        functionCall: { id: c.id, name: c.name, args: c.args },
      })),
    });

    const responseParts: Content['parts'] = [];
    for (const c of pending) {
      const t0 = Date.now();
      const result = callTool(c.name, c.args, { priorResults });
      const elapsed = Date.now() - t0;
      yield {
        type: 'tool_result',
        id: c.id,
        name: c.name,
        data: result.ok ? result.data : { error: result.error },
        elapsed_ms: elapsed,
        ok: result.ok,
        rows_returned: result.rows_returned,
      };
      if (result.ok && c.name !== 'render_visualization') {
        priorResults.push({ name: c.name, data: result.data });
      }
      responseParts!.push({
        functionResponse: {
          id: c.id,
          name: c.name,
          response: result.ok
            ? { output: result.data }
            : { error: result.error ?? 'Tool failed' },
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  yield {
    type: 'error',
    message: `Tool-call loop exceeded ${MAX_ITERATIONS} iterations`,
    provider: 'gemini',
  };
}

// ─── Provider: OpenAI GPT-4o ───────────────────────────────────────────

async function* runWithOpenAI(
  messages: ChatMessage[],
  systemPrompt: string,
): AsyncGenerator<MayaEvent> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw makeHardFail('OPENAI_API_KEY not set in environment');

  const client = new OpenAI({ apiKey });
  const tools = toOpenAITools();

  const history: ChatCompletionMessageParam[] = [
    { role: 'system', content: systemPrompt },
    ...messages.map(
      (m) =>
        ({ role: m.role, content: m.content }) as ChatCompletionMessageParam,
    ),
  ];

  const priorResults: Array<{ name: string; data: unknown }> = [];

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    if (iter + 1 >= ITERATION_WARN_THRESHOLD) {
      console.warn(
        `[orchestrator] Maya at iteration ${iter + 1}/${MAX_ITERATIONS} (openai) — over-using tools?`,
      );
    }

    const stream = await client.chat.completions.create({
      model: OPENAI_MODEL,
      messages: history,
      tools,
      tool_choice: 'auto',
      stream: true,
    });

    let assistantText = '';
    const accum: Record<number, { id: string; name: string; argsRaw: string }> =
      {};

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (!delta) continue;

      if (typeof delta.content === 'string' && delta.content.length > 0) {
        assistantText += delta.content;
        yield { type: 'text_chunk', text: delta.content };
      }

      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index;
          if (!(idx in accum)) {
            accum[idx] = { id: '', name: '', argsRaw: '' };
          }
          if (tc.id) accum[idx].id = tc.id;
          if (tc.function?.name) accum[idx].name = tc.function.name;
          if (tc.function?.arguments) accum[idx].argsRaw += tc.function.arguments;
        }
      }
    }

    const completed = Object.values(accum).filter((c) => c.name);
    if (completed.length === 0) return;

    history.push({
      role: 'assistant',
      content: assistantText.length > 0 ? assistantText : null,
      tool_calls: completed.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.argsRaw || '{}' },
      })),
    });

    for (const c of completed) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = c.argsRaw ? JSON.parse(c.argsRaw) : {};
      } catch {
        parsedArgs = {};
      }
      yield {
        type: 'tool_call',
        id: c.id,
        name: c.name as ToolName,
        args: parsedArgs,
      };
      const t0 = Date.now();
      const result = callTool(c.name as ToolName, parsedArgs, { priorResults });
      const elapsed = Date.now() - t0;
      yield {
        type: 'tool_result',
        id: c.id,
        name: c.name as ToolName,
        data: result.ok ? result.data : { error: result.error },
        elapsed_ms: elapsed,
        ok: result.ok,
        rows_returned: result.rows_returned,
      };
      if (result.ok && c.name !== 'render_visualization') {
        priorResults.push({ name: c.name, data: result.data });
      }
      history.push({
        role: 'tool',
        tool_call_id: c.id,
        content: JSON.stringify(
          result.ok ? result.data : { error: result.error },
        ),
      });
    }
  }

  yield {
    type: 'error',
    message: `Tool-call loop exceeded ${MAX_ITERATIONS} iterations`,
    provider: 'openai',
  };
}

// ─── Schema conversion ─────────────────────────────────────────────────

function toGeminiTools(): Tool[] {
  const declarations: FunctionDeclaration[] = TOOL_SCHEMAS.map((s) => ({
    name: s.name,
    description: s.description,
    parameters: jsonSchemaToGemini(s.input_schema) as Schema,
  }));
  return [{ functionDeclarations: declarations }];
}

function toOpenAITools(): ChatCompletionTool[] {
  return TOOL_SCHEMAS.map((s) => ({
    type: 'function' as const,
    function: {
      name: s.name,
      description: s.description,
      parameters: s.input_schema as Record<string, unknown>,
    },
  }));
}

// JSON Schema → Gemini's flavored Schema (uppercase Type enum, otherwise
// the same shape). Recursive so nested objects/arrays survive.
function jsonSchemaToGemini(node: unknown): unknown {
  if (!node || typeof node !== 'object') return node;
  const src = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'type' && typeof v === 'string') {
      out.type = jsonTypeToGeminiType(v);
    } else if (k === 'properties' && v && typeof v === 'object') {
      const props: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        props[pk] = jsonSchemaToGemini(pv);
      }
      out.properties = props;
    } else if (k === 'items') {
      out.items = jsonSchemaToGemini(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function jsonTypeToGeminiType(t: string): Type {
  switch (t.toLowerCase()) {
    case 'string':
      return Type.STRING;
    case 'integer':
      return Type.INTEGER;
    case 'number':
      return Type.NUMBER;
    case 'boolean':
      return Type.BOOLEAN;
    case 'array':
      return Type.ARRAY;
    case 'object':
      return Type.OBJECT;
    default:
      return Type.TYPE_UNSPECIFIED;
  }
}

// ─── Failure classification ────────────────────────────────────────────

class HardFail extends Error {
  readonly hard = true as const;
}

function makeHardFail(message: string): HardFail {
  return new HardFail(message);
}

function isHardFail(err: unknown): boolean {
  if (err instanceof HardFail) return true;
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: string | number; message?: string };
  if (
    e.status === 429 ||
    e.status === 500 ||
    e.status === 502 ||
    e.status === 503 ||
    e.status === 504
  ) {
    return true;
  }
  const code = String(e.code ?? '');
  if (code === 'RESOURCE_EXHAUSTED' || code === 'UNAVAILABLE') return true;
  const msg = String(e.message ?? '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('api key')
  );
}

function errorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

function freshId(): string {
  return `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
