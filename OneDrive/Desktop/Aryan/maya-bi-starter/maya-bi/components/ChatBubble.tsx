import type { ReactNode } from 'react';

import { MayaAvatar } from './MayaAvatar';

const HEBREW_RE = /[֐-׿]/;

/** Auto-detect helper — exported for fallback use only. The bubble itself
 *  prefers the explicit `lang` prop and ignores this when `lang` is set. */
export function containsHebrew(text: string): boolean {
  return HEBREW_RE.test(text);
}

interface ChatBubbleProps {
  role: 'user' | 'maya';
  children: ReactNode;
  /** Explicit language for this bubble. Takes precedence over `text`-based
   *  detection — this is what the session toggle drives for Maya bubbles. */
  lang?: 'en' | 'he';
  /** Fallback text used to auto-detect language ONLY when `lang` is not
   *  provided. Use for user bubbles where the toggle doesn't apply, or for
   *  any pre-toggle messages. */
  text?: string;
  /** Audit footer — renders for Maya bubbles when at least one prop is set. */
  auditId?: string;
  toolCallCount?: number;
}

export function ChatBubble({
  role,
  children,
  lang,
  text,
  auditId,
  toolCallCount,
}: ChatBubbleProps) {
  const isHebrew = lang
    ? lang === 'he'
    : text
      ? containsHebrew(text)
      : false;
  const langClass = isHebrew ? 'font-hebrew' : 'font-sans';
  const dir = isHebrew ? 'rtl' : 'ltr';

  if (role === 'user') {
    return (
      <div className="flex justify-end mb-3 animate-slide-up">
        <div
          dir={dir}
          className={`max-w-[75%] rounded-2xl rounded-tr-sm bg-maya-500 text-white px-4 py-2.5 shadow-sm leading-relaxed ${langClass}`}
        >
          {children}
        </div>
      </div>
    );
  }

  const showAudit = auditId !== undefined || toolCallCount !== undefined;

  return (
    <div className="flex items-start gap-3 mb-3 animate-slide-up">
      <MayaAvatar size="md" />
      <div className="max-w-[75%] min-w-0 flex-1">
        <div
          dir={dir}
          className={`rounded-2xl rounded-tl-sm bg-white text-ink-900 px-4 py-3 shadow-sm border border-ink-100 leading-relaxed ${langClass}`}
        >
          {children}
        </div>
        {showAudit && (
          <div
            dir="ltr"
            className="flex flex-wrap items-center gap-x-2 mt-1.5 text-[11px] text-ink-500 px-1"
          >
            <span className="inline-flex items-center gap-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Logged
            </span>
            {auditId && <span>· audit_id={auditId}</span>}
            {toolCallCount !== undefined && (
              <span>
                · {toolCallCount} system call{toolCallCount === 1 ? '' : 's'}
              </span>
            )}
            <span>· 0 PII surfaced to LLM</span>
          </div>
        )}
      </div>
    </div>
  );
}
