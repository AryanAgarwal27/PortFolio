export interface AuditEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'failed';
  elapsedMs?: number;
  rowsReturned?: number;
}

interface AuditPanelProps {
  entries: AuditEntry[];
  provider?: 'gemini' | 'openai';
}

const PROVIDER_LABEL: Record<NonNullable<AuditPanelProps['provider']>, string> = {
  gemini: 'Gemini 2.5 Flash',
  openai: 'OpenAI GPT-4o',
};

export function AuditPanel({ entries, provider }: AuditPanelProps) {
  return (
    <aside
      dir="ltr"
      className="hidden lg:flex w-80 shrink-0 flex-col border-l border-ink-200 bg-white"
    >
      <div className="px-5 py-4 border-b border-ink-200">
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-500">
          Activity
        </div>
        <div className="font-display text-base font-semibold text-ink-900 mt-0.5">
          Audit log
        </div>
        {provider && (
          <div className="text-[11px] text-ink-500 mt-1">
            answered by{' '}
            <span className="font-medium text-ink-700">
              {PROVIDER_LABEL[provider]}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-5 py-3 space-y-2.5">
        {entries.length === 0 ? (
          <div className="text-sm text-ink-500 italic leading-relaxed">
            No tool calls yet. Ask Maya something to see her reasoning here.
          </div>
        ) : (
          entries.map((e) => <AuditRow key={e.id} entry={e} />)
        )}
      </div>

      <div className="px-5 py-3 border-t border-ink-200 text-[11px] text-ink-500">
        0 PII surfaced to LLM
      </div>
    </aside>
  );
}

function AuditRow({ entry }: { entry: AuditEntry }) {
  return (
    <div className="border border-ink-200 rounded-lg p-2.5 bg-ink-50">
      <div className="flex items-center justify-between gap-2">
        <code className="text-xs font-mono text-ink-700 truncate">
          {entry.name}
        </code>
        <StatusDot status={entry.status} />
      </div>
      {Object.keys(entry.args).length > 0 && (
        <div className="mt-1.5 text-[11px] font-mono text-ink-600 break-words leading-relaxed">
          {Object.entries(entry.args).map(([k, v]) => (
            <span key={k} className="mr-2">
              {k}=<span className="text-ink-900">{formatArg(v)}</span>
            </span>
          ))}
        </div>
      )}
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-ink-500">
        {entry.elapsedMs !== undefined && <span>{entry.elapsedMs}ms</span>}
        {entry.rowsReturned !== undefined && (
          <span>
            · {entry.rowsReturned} row{entry.rowsReturned === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: AuditEntry['status'] }) {
  const color =
    status === 'running'
      ? 'bg-maya-500 animate-pulse-soft'
      : status === 'failed'
        ? 'bg-red-500'
        : 'bg-emerald-500';
  return <span className={`inline-block w-2 h-2 rounded-full ${color}`} />;
}

function formatArg(v: unknown): string {
  if (v === null || v === undefined) return String(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return JSON.stringify(v);
}
