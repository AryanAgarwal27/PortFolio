import type { NextRequest } from 'next/server';

import {
  runMayaTurn,
  type ChatMessage,
  type Language,
  type MayaEvent,
} from '@/lib/orchestrator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEARTBEAT_INTERVAL_MS = 5000;

export async function POST(req: NextRequest): Promise<Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError(400, 'Invalid JSON body');
  }

  const messages = parseMessages(raw);
  if (!messages) {
    return jsonError(
      400,
      'Body must be { messages: [{ role: "user"|"assistant", content: string }, ...] }',
    );
  }
  const language = parseLanguage(raw);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (line: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(line));
        } catch {
          closed = true;
        }
      };
      const writeEvent = (ev: MayaEvent | { type: 'heartbeat' }) => {
        // One NDJSON line per event. Trailing newline is the delimiter; the
        // explicit enqueue call flushes immediately past any proxy buffer.
        safeEnqueue(JSON.stringify(ev) + '\n');
      };

      let lastActivity = Date.now();
      const heartbeat = setInterval(() => {
        if (closed) return;
        if (Date.now() - lastActivity >= HEARTBEAT_INTERVAL_MS) {
          writeEvent({ type: 'heartbeat' });
          lastActivity = Date.now();
        }
      }, HEARTBEAT_INTERVAL_MS);

      try {
        for await (const ev of runMayaTurn(messages, { language })) {
          writeEvent(ev);
          lastActivity = Date.now();
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        writeEvent({ type: 'error', message });
      } finally {
        clearInterval(heartbeat);
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      // Defeats nginx/Vercel proxy buffering so chunks reach the browser as
      // soon as they're enqueued.
      'X-Accel-Buffering': 'no',
    },
  });
}

function parseMessages(raw: unknown): ChatMessage[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = (raw as { messages?: unknown }).messages;
  if (!Array.isArray(candidate)) return null;

  const out: ChatMessage[] = [];
  for (const m of candidate) {
    if (!m || typeof m !== 'object') return null;
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    if ((role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
      return null;
    }
    out.push({ role, content });
  }
  return out;
}

function parseLanguage(raw: unknown): Language | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const lang = (raw as { language?: unknown }).language;
  return lang === 'en' || lang === 'he' ? lang : undefined;
}

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
