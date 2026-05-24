'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { AuditPanel, type AuditEntry } from '@/components/AuditPanel';
import { ChatBubble, containsHebrew } from '@/components/ChatBubble';
import { MayaAvatar } from '@/components/MayaAvatar';
import { SuggestionPill } from '@/components/SuggestionPill';
import { ToolCallBadge } from '@/components/ToolCallBadge';
import { Visualization, type VisualizationSpec } from '@/components/Visualization';

// ─── Types ─────────────────────────────────────────────────────────────

type Language = 'en' | 'he';
type Provider = 'gemini' | 'openai';

interface UserMessage {
  id: string;
  role: 'user';
  text: string;
  lang: Language;
}

interface ToolCallState {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'failed';
  elapsedMs?: number;
  rowsReturned?: number;
  /** Echoed back from `render_visualization` so the UI can render the chart. */
  data?: unknown;
}

interface MayaMessage {
  id: string;
  role: 'maya';
  text: string;
  lang: Language;
  toolCalls: ToolCallState[];
  done: boolean;
  provider?: Provider;
  totalElapsedMs?: number;
  errored?: string | null;
}

interface SystemNote {
  id: string;
  role: 'system';
  text: string;
}

type ConversationMessage = UserMessage | MayaMessage | SystemNote;

type ServerEvent =
  | { type: 'tool_call'; id: string; name: string; args: Record<string, unknown> }
  | {
      type: 'tool_result';
      id: string;
      name: string;
      data: unknown;
      elapsed_ms: number;
      ok: boolean;
      rows_returned?: number;
    }
  | { type: 'text_chunk'; text: string }
  | { type: 'done'; total_elapsed_ms: number; provider: Provider }
  | { type: 'error'; message: string; provider?: Provider }
  | { type: 'heartbeat' };

const SUGGESTIONS = [
  "What's Dana Cohen's pipeline this quarter?",
  'Why are we out of AR-4421?',
  'How is BlueParts as a supplier?',
  'מה במלאי הנמוך?',
  'מי מוביל ברבעון הזה?',
];

// Switch banner copy. Phrased in the language being LEFT, so the user reads
// the note in the language they were just in before the toggle.
const SWITCH_NOTE: Record<Language, string> = {
  en: 'Switched to Hebrew',
  he: 'עברתי לאנגלית',
};

// ─── Page ─────────────────────────────────────────────────────────────

export default function ChatPage() {
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [language, setLanguage] = useState<Language>('en');
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const updateMaya = useCallback(
    (id: string, updater: (m: MayaMessage) => MayaMessage) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === id && m.role === 'maya' ? updater(m) : m)),
      );
    },
    [],
  );

  const applyEvent = useCallback(
    (mayaId: string, ev: ServerEvent) => {
      switch (ev.type) {
        case 'tool_call':
          updateMaya(mayaId, (m) => ({
            ...m,
            toolCalls: [
              ...m.toolCalls,
              {
                id: ev.id,
                name: ev.name,
                args: ev.args ?? {},
                status: 'running',
              },
            ],
          }));
          return;
        case 'tool_result':
          updateMaya(mayaId, (m) => ({
            ...m,
            toolCalls: m.toolCalls.map((tc) =>
              tc.id === ev.id
                ? {
                    ...tc,
                    status: ev.ok ? 'done' : 'failed',
                    elapsedMs: ev.elapsed_ms,
                    rowsReturned: ev.rows_returned,
                    data: ev.data,
                  }
                : tc,
            ),
          }));
          return;
        case 'text_chunk':
          updateMaya(mayaId, (m) => ({ ...m, text: m.text + ev.text }));
          return;
        case 'done':
          updateMaya(mayaId, (m) => ({
            ...m,
            done: true,
            provider: ev.provider,
            totalElapsedMs: ev.total_elapsed_ms,
          }));
          return;
        case 'error':
          updateMaya(mayaId, (m) => ({
            ...m,
            errored: ev.message,
            done: true,
            provider: ev.provider ?? m.provider,
          }));
          return;
        case 'heartbeat':
          return;
      }
    },
    [updateMaya],
  );

  const send = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) return;

      setSending(true);
      setInput('');

      const now = Date.now();
      const userMsg: UserMessage = {
        id: `u_${now.toString(36)}`,
        role: 'user',
        text,
        lang: containsHebrew(text) ? 'he' : 'en',
      };
      const mayaId = `m_${now.toString(36)}`;
      const mayaMsg: MayaMessage = {
        id: mayaId,
        role: 'maya',
        text: '',
        lang: language,
        toolCalls: [],
        done: false,
      };

      // History sent to the server: only completed prior turns + this user turn.
      const historyForApi: { role: 'user' | 'assistant'; content: string }[] =
        [];
      for (const m of messages) {
        if (m.role === 'user') {
          historyForApi.push({ role: 'user', content: m.text });
        } else if (
          m.role === 'maya' &&
          m.done &&
          !m.errored &&
          m.text.length > 0
        ) {
          historyForApi.push({ role: 'assistant', content: m.text });
        }
        // system notes are UI-only; do not send to the model
      }
      historyForApi.push({ role: 'user', content: text });

      setMessages((prev) => [...prev, userMsg, mayaMsg]);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: historyForApi, language }),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          updateMaya(mayaId, (m) => ({
            ...m,
            errored: `HTTP ${res.status}${errText ? `: ${errText}` : ''}`,
            done: true,
          }));
          return;
        }

        for await (const ev of readNdjson(res)) {
          applyEvent(mayaId, ev);
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        updateMaya(mayaId, (m) => ({
          ...m,
          errored: message,
          done: true,
        }));
      } finally {
        setSending(false);
      }
    },
    [messages, sending, language, applyEvent, updateMaya],
  );

  const onLanguageChange = (next: Language) => {
    if (next === language) return;
    // Banner is rendered in the language the user is LEAVING.
    const noteText = SWITCH_NOTE[language];
    setMessages((prev) => [
      ...prev,
      { id: `s_${Date.now().toString(36)}`, role: 'system', text: noteText },
    ]);
    setLanguage(next);
  };

  const auditEntries: AuditEntry[] = useMemo(
    () =>
      messages.flatMap((m) =>
        m.role === 'maya'
          ? m.toolCalls.map((tc) => ({
              id: tc.id,
              name: tc.name,
              args: tc.args,
              status: tc.status,
              elapsedMs: tc.elapsedMs,
              rowsReturned: tc.rowsReturned,
            }))
          : [],
      ),
    [messages],
  );

  const provider = useMemo<Provider | undefined>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'maya' && m.provider) return m.provider;
    }
    return undefined;
  }, [messages]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(input);
    }
  };

  return (
    <div className="flex h-screen flex-col">
      <TopBar language={language} onLanguageChange={onLanguageChange} />
      <div className="flex flex-1 overflow-hidden">
        <main className="flex flex-1 flex-col overflow-hidden">
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-6">
            <div className="mx-auto max-w-3xl">
              {messages.length === 0 ? (
                <EmptyState onPick={send} />
              ) : (
                messages.map((m) => {
                  if (m.role === 'user') {
                    return (
                      <ChatBubble key={m.id} role="user" lang={m.lang}>
                        {m.text}
                      </ChatBubble>
                    );
                  }
                  if (m.role === 'system') {
                    return <SystemNoteRow key={m.id} text={m.text} />;
                  }
                  return <MayaBubble key={m.id} message={m} />;
                })
              )}
            </div>
          </div>
          <Composer
            value={input}
            onChange={setInput}
            onKeyDown={onKeyDown}
            onSubmit={() => send(input)}
            sending={sending}
            textareaRef={textareaRef}
          />
        </main>
        <AuditPanel entries={auditEntries} provider={provider} />
      </div>
    </div>
  );
}

// ─── Composite components ──────────────────────────────────────────────

function TopBar({
  language,
  onLanguageChange,
}: {
  language: Language;
  onLanguageChange: (l: Language) => void;
}) {
  return (
    <header className="h-16 shrink-0 bg-white border-b border-ink-200 flex items-center justify-between px-6">
      <div className="flex items-center gap-3">
        <MayaAvatar size="md" />
        <div>
          <div className="font-display font-semibold text-ink-900 leading-tight">
            Maya
          </div>
          <div className="text-xs text-ink-500 leading-tight">
            BI Analyst · Teams
          </div>
        </div>
      </div>
      <div className="flex items-center gap-5">
        <LanguageToggle value={language} onChange={onLanguageChange} />
        <nav className="hidden md:flex items-center gap-5 text-sm text-ink-500">
          <span className="text-ink-900 font-medium">Chat</span>
          <span>Files</span>
          <span>Activity</span>
        </nav>
      </div>
    </header>
  );
}

function LanguageToggle({
  value,
  onChange,
}: {
  value: Language;
  onChange: (l: Language) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Response language"
      className="flex items-center bg-ink-100 rounded-full p-0.5 text-xs font-medium"
    >
      <button
        type="button"
        onClick={() => onChange('en')}
        aria-pressed={value === 'en'}
        className={`px-3 py-1 rounded-full transition-colors ${
          value === 'en'
            ? 'bg-maya-500 text-white shadow-sm'
            : 'text-ink-600 hover:text-ink-900'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => onChange('he')}
        aria-pressed={value === 'he'}
        className={`px-3 py-1 rounded-full transition-colors font-hebrew ${
          value === 'he'
            ? 'bg-maya-500 text-white shadow-sm'
            : 'text-ink-600 hover:text-ink-900'
        }`}
      >
        עב
      </button>
    </div>
  );
}

function SystemNoteRow({ text }: { text: string }) {
  const isHebrew = containsHebrew(text);
  return (
    <div
      dir={isHebrew ? 'rtl' : 'ltr'}
      className="my-3 flex items-center gap-3"
    >
      <div className="flex-1 h-px bg-ink-200" />
      <span
        className={`text-[11px] text-ink-500 whitespace-nowrap ${
          isHebrew ? 'font-hebrew' : 'font-sans'
        }`}
      >
        {text}
      </span>
      <div className="flex-1 h-px bg-ink-200" />
    </div>
  );
}

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="pt-12">
      <div className="flex flex-col items-center text-center">
        <MayaAvatar size="lg" />
        <h1 className="mt-4 font-display text-2xl font-semibold text-ink-900">
          Hi, I&apos;m Maya
        </h1>
        <p className="mt-1 max-w-md text-sm text-ink-500 leading-relaxed">
          Your BI analyst for sales, inventory, suppliers, and procurement. Ask
          me in English or Hebrew — I&apos;ll query the data and answer.
        </p>
      </div>
      <div className="mt-8 flex flex-wrap gap-2 justify-center">
        {SUGGESTIONS.map((s) => (
          <SuggestionPill key={s} text={s} onClick={onPick} />
        ))}
      </div>
    </div>
  );
}

function MayaBubble({ message }: { message: MayaMessage }) {
  const hasRunning = message.toolCalls.some((t) => t.status === 'running');
  const showThinking =
    !message.done && message.text.length === 0 && !message.errored;
  const auditId = `q_${message.id.slice(2, 8)}`;
  const toolCallCount = message.toolCalls.length;

  const visualizations = message.toolCalls
    .filter((tc) => tc.name === 'render_visualization' && tc.status === 'done')
    .map((tc) => extractVizSpec(tc.data))
    .filter((s): s is VisualizationSpec => s !== null);

  const nonVizBadges = message.toolCalls.filter(
    (tc) => tc.name !== 'render_visualization',
  );

  return (
    <ChatBubble
      role="maya"
      lang={message.lang}
      auditId={message.done ? auditId : undefined}
      toolCallCount={message.done && toolCallCount > 0 ? toolCallCount : undefined}
    >
      {message.errored ? (
        <p className="text-red-700 text-sm" dir="ltr">
          <strong>Error:</strong> {message.errored}
        </p>
      ) : (
        <>
          {showThinking && (
            <p className="text-ink-500 italic text-sm">
              {hasRunning ? 'Working on it…' : 'Thinking…'}
            </p>
          )}
          {message.text && <MarkdownLite text={message.text} />}
          {visualizations.map((spec, i) => (
            <Visualization key={i} spec={spec} />
          ))}
          {nonVizBadges.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {nonVizBadges.map((tc) => (
                <ToolCallBadge
                  key={tc.id}
                  name={tc.name}
                  status={tc.status}
                  elapsedMs={tc.elapsedMs}
                />
              ))}
            </div>
          )}
        </>
      )}
    </ChatBubble>
  );
}

function Composer({
  value,
  onChange,
  onKeyDown,
  onSubmit,
  sending,
  textareaRef,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmit: () => void;
  sending: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
}) {
  const isHebrew = containsHebrew(value);
  return (
    <div className="shrink-0 border-t border-ink-200 bg-white px-6 py-4">
      <div className="mx-auto max-w-3xl flex items-end gap-3">
        <textarea
          ref={textareaRef}
          dir={isHebrew ? 'rtl' : 'ltr'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask Maya about pipeline, inventory, or suppliers…"
          rows={1}
          disabled={sending}
          className={`flex-1 resize-none rounded-2xl border border-ink-200 px-4 py-2.5 text-sm leading-relaxed text-ink-900 placeholder-ink-400 focus:outline-none focus:border-maya-400 focus:ring-1 focus:ring-maya-400 disabled:bg-ink-50 disabled:text-ink-500 max-h-32 ${
            isHebrew ? 'font-hebrew' : 'font-sans'
          }`}
          style={{ minHeight: '42px' }}
        />
        <button
          type="button"
          onClick={onSubmit}
          disabled={sending || value.trim().length === 0}
          className="shrink-0 rounded-full bg-maya-500 hover:bg-maya-600 disabled:bg-ink-300 disabled:cursor-not-allowed text-white px-5 py-2.5 text-sm font-medium transition-colors shadow-sm"
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
    </div>
  );
}

// ─── Minimal markdown ──────────────────────────────────────────────────

function MarkdownLite({ text }: { text: string }) {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  return <>{blocks}</>;
}

function parseBlocks(text: string): ReactNode[] {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let listBuf: string[] = [];
  let key = 0;

  const flushList = () => {
    if (listBuf.length === 0) return;
    out.push(
      <ul
        key={`ul-${key++}`}
        className="list-disc list-inside space-y-0.5 my-1"
      >
        {listBuf.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listBuf = [];
  };

  for (const raw of lines) {
    const m = raw.match(/^\s*[-*]\s+(.*)$/);
    if (m) {
      listBuf.push(m[1]);
    } else if (raw.trim() === '') {
      flushList();
    } else {
      flushList();
      out.push(
        <p key={`p-${key++}`} className="my-1">
          {renderInline(raw)}
        </p>,
      );
    }
  }
  flushList();
  return out;
}

function renderInline(text: string): ReactNode[] {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments.map((seg, i) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length >= 4) {
      return <strong key={i}>{seg.slice(2, -2)}</strong>;
    }
    return <span key={i}>{seg}</span>;
  });
}

// ─── NDJSON reader ─────────────────────────────────────────────────────

async function* readNdjson(response: Response): AsyncGenerator<ServerEvent> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        try {
          yield JSON.parse(line) as ServerEvent;
        } catch {
          /* ignore malformed */
        }
      }
    }
    const tail = buffer.trim();
    if (tail) {
      try {
        yield JSON.parse(tail) as ServerEvent;
      } catch {
        /* ignore */
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ─── Visualization spec extraction ─────────────────────────────────────

function extractVizSpec(data: unknown): VisualizationSpec | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const type = d.type;
  if (
    type !== 'bar' &&
    type !== 'line' &&
    type !== 'donut' &&
    type !== 'table' &&
    type !== 'kpi'
  ) {
    return null;
  }
  if (typeof d.title !== 'string') return null;
  return d as unknown as VisualizationSpec;
}
