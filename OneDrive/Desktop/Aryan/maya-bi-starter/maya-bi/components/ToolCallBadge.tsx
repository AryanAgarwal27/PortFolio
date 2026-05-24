const RUNNING_LABEL: Record<string, string> = {
  query_pipeline: 'Querying CRM',
  query_inventory: 'Checking inventory',
  query_purchase_orders: 'Looking up POs',
  query_supplier_history: 'Pulling supplier history',
  query_sales_performance: 'Reading sales performance',
  diagnose_stockout: 'Diagnosing stockout',
};

const DONE_LABEL: Record<string, string> = {
  query_pipeline: 'Pipeline',
  query_inventory: 'Inventory',
  query_purchase_orders: 'Purchase orders',
  query_supplier_history: 'Supplier history',
  query_sales_performance: 'Sales performance',
  diagnose_stockout: 'Stockout diagnosis',
};

interface ToolCallBadgeProps {
  name: string;
  status: 'running' | 'done' | 'failed';
  elapsedMs?: number;
}

export function ToolCallBadge({ name, status, elapsedMs }: ToolCallBadgeProps) {
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs rounded-full bg-maya-50 text-maya-700 px-2.5 py-1 border border-maya-100">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-maya-500 animate-pulse-soft" />
        <span className="font-medium">{RUNNING_LABEL[name] ?? name}…</span>
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs rounded-full bg-red-50 text-red-700 px-2.5 py-1 border border-red-100">
        <span aria-hidden>✕</span>
        <span className="font-medium">{DONE_LABEL[name] ?? name} failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs rounded-full bg-emerald-50 text-emerald-700 px-2.5 py-1 border border-emerald-100">
      <span aria-hidden>✓</span>
      <span className="font-medium">{DONE_LABEL[name] ?? name}</span>
      {elapsedMs !== undefined && (
        <span className="text-emerald-600">· {(elapsedMs / 1000).toFixed(1)}s</span>
      )}
    </span>
  );
}
