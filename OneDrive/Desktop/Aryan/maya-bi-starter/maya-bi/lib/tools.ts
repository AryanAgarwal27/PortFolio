/**
 * Tool implementations for Maya.
 *
 * Each tool is a typed function that takes JSON args, queries SQLite,
 * and returns lean JSON that's easy for the LLM to reason over.
 *
 * Tools live behind a single `callTool(name, args)` dispatcher so the
 * orchestrator can stay provider-agnostic.
 */
import { getDb, formatILS, DEMO_DATE } from './db';

// ─── Type definitions ──────────────────────────────────────────────────

export type ToolName =
  | 'query_pipeline'
  | 'query_inventory'
  | 'query_purchase_orders'
  | 'query_supplier_history'
  | 'query_sales_performance'
  | 'diagnose_stockout'
  | 'render_visualization';

export type VisualizationType = 'bar' | 'line' | 'donut' | 'table' | 'kpi';

export interface ToolCall {
  name: ToolName;
  args: Record<string, any>;
}

export interface ToolResult {
  ok: boolean;
  data?: any;
  error?: string;
  rows_returned?: number;
}

// ─── Tool schema definitions (LLM-facing) ──────────────────────────────

export const TOOL_SCHEMAS = [
  {
    name: 'query_pipeline',
    description: 'Get sales pipeline for a rep, team, or whole company. Returns deals by stage with totals.',
    input_schema: {
      type: 'object',
      properties: {
        rep_name: { type: 'string', description: 'Rep name (English or Hebrew). Omit for company-wide.' },
        team: { type: 'string', description: 'Team filter: Enterprise, Mid-market, or SMB.' },
        stage: { type: 'string', description: 'Filter to a specific stage: qualified, proposal, negotiation, closing, won, lost.' },
      },
    },
  },
  {
    name: 'query_inventory',
    description: 'Look up inventory levels. Can search by SKU, category, or filter to low-stock items.',
    input_schema: {
      type: 'object',
      properties: {
        sku: { type: 'string', description: 'Specific SKU like AR-4421.' },
        category: { type: 'string', description: 'Category: Hydraulics, Seals, Bearings, Motors, Electrical, Electronics, Fasteners.' },
        low_stock_only: { type: 'boolean', description: 'Only return SKUs at or below reorder point.' },
      },
    },
  },
  {
    name: 'query_purchase_orders',
    description: 'Look up purchase orders. Filter by status, supplier, SKU, or PO number.',
    input_schema: {
      type: 'object',
      properties: {
        po_id: { type: 'string', description: 'Specific PO number like PO-22918.' },
        status: { type: 'string', description: 'Status filter: pending_approval, approved, shipped, received, late, cancelled.' },
        supplier_name: { type: 'string', description: 'Supplier name filter.' },
        sku: { type: 'string', description: 'SKU filter.' },
      },
    },
  },
  {
    name: 'query_supplier_history',
    description: 'Get supplier scorecard: lead time, OTIF (on-time-in-full), recent PO history.',
    input_schema: {
      type: 'object',
      properties: {
        supplier_name: { type: 'string', description: 'Supplier name (English or Hebrew).' },
      },
      required: ['supplier_name'],
    },
  },
  {
    name: 'query_sales_performance',
    description: 'Rep or team performance: quota attainment, deals won/lost, win rate.',
    input_schema: {
      type: 'object',
      properties: {
        rep_name: { type: 'string', description: 'Rep name. Omit for full team rollup.' },
        team: { type: 'string', description: 'Team filter.' },
      },
    },
  },
  {
    name: 'diagnose_stockout',
    description: 'Deep dive on why a SKU is low: demand spike, missing PO, supplier delay. Use when the user asks "why" about an inventory situation.',
    input_schema: {
      type: 'object',
      properties: {
        sku: { type: 'string', description: 'The SKU to diagnose.' },
      },
      required: ['sku'],
    },
  },
  {
    name: 'render_visualization',
    description:
      'Render a visualization (chart, table, or KPI tile) inline in your response. Use this when the user asks to see, visualize, chart, or graph data. Always call this AFTER you have queried the underlying data with another tool — never invent numbers.',
    input_schema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['bar', 'line', 'donut', 'table', 'kpi'],
          description: 'The visualization type.',
        },
        title: { type: 'string', description: 'Title shown above the visualization.' },
        subtitle: { type: 'string', description: 'Optional smaller subtitle.' },
        data: {
          type: 'array',
          description: 'Data points for bar / line / donut charts.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              value: { type: 'number' },
              color: { type: 'string', description: 'Optional hex color override.' },
            },
          },
        },
        columns: {
          type: 'array',
          description: 'Column headers for type="table".',
          items: { type: 'string' },
        },
        rows: {
          type: 'array',
          description:
            'Rows for type="table". Each row is an object keyed by column name from the columns array. Example: with columns=["SKU","On hand"], a row is {"SKU":"AR-4421","On hand":12}.',
          items: {
            type: 'object',
          },
        },
        primary_value: {
          type: 'string',
          description: 'Big formatted number for type="kpi" (e.g. "₪3.2M").',
        },
        primary_label: { type: 'string', description: 'Label below the KPI number.' },
        delta: {
          type: 'string',
          description: 'Optional change indicator for KPI (e.g. "+18% vs last quarter").',
        },
        delta_direction: {
          type: 'string',
          enum: ['up', 'down', 'flat'],
          description: 'Direction of the KPI delta.',
        },
      },
      required: ['type', 'title'],
    },
  },
];

// ─── Tool implementations ──────────────────────────────────────────────

function queryPipeline(args: { rep_name?: string; team?: string; stage?: string }): ToolResult {
  const db = getDb();
  const wheres: string[] = [];
  const params: any[] = [];

  if (args.rep_name) {
    wheres.push('(LOWER(r.name_en) LIKE ? OR r.name_he LIKE ?)');
    const q = `%${args.rep_name.toLowerCase()}%`;
    params.push(q, `%${args.rep_name}%`);
  }
  if (args.team) {
    wheres.push('LOWER(r.team) = LOWER(?)');
    params.push(args.team);
  }
  if (args.stage) {
    wheres.push('LOWER(d.stage) = LOWER(?)');
    params.push(args.stage);
  } else {
    wheres.push("d.stage NOT IN ('won', 'lost')");
  }

  const sql = `
    SELECT
      d.stage,
      COUNT(*) as count,
      SUM(d.value_ils) as total_ils,
      ROUND(AVG(d.probability_pct)) as avg_probability
    FROM deals d
    JOIN sales_reps r ON r.rep_id = d.rep_id
    ${wheres.length ? 'WHERE ' + wheres.join(' AND ') : ''}
    GROUP BY d.stage
    ORDER BY
      CASE d.stage
        WHEN 'qualified' THEN 1
        WHEN 'proposal' THEN 2
        WHEN 'negotiation' THEN 3
        WHEN 'closing' THEN 4
        ELSE 5
      END
  `;
  const rows = db.prepare(sql).all(...params) as Array<{
    stage: string; count: number; total_ils: number; avg_probability: number;
  }>;

  if (rows.length === 0) return { ok: true, data: { message: 'No matching deals found.' }, rows_returned: 0 };

  const totalIls = rows.reduce((s, r) => s + r.total_ils, 0);
  const totalCount = rows.reduce((s, r) => s + r.count, 0);

  // Surface a top deal too. Uses DEMO_DATE so days_since_activity is computed
  // against the seeded "today", not the real wall clock.
  const topDealSql = `
    SELECT d.deal_id, d.name_en, d.value_ils, d.stage, a.name_en as account_en, a.name_he as account_he,
           julianday(?) - julianday(d.last_activity_at) as days_since_activity
    FROM deals d
    JOIN sales_reps r ON r.rep_id = d.rep_id
    JOIN accounts a ON a.account_id = d.account_id
    ${wheres.length ? 'WHERE ' + wheres.join(' AND ') : ''}
    ORDER BY d.value_ils DESC
    LIMIT 3
  `;
  const topDeals = db.prepare(topDealSql).all(DEMO_DATE, ...params) as any[];

  return {
    ok: true,
    rows_returned: rows.length,
    data: {
      total_value: formatILS(totalIls),
      total_value_ils: totalIls,
      total_deals: totalCount,
      by_stage: rows.map(r => ({
        stage: r.stage,
        deals: r.count,
        value: formatILS(r.total_ils),
        avg_probability_pct: r.avg_probability,
      })),
      top_deals: topDeals.map(d => ({
        deal_id: d.deal_id,
        name: d.name_en,
        account: { en: d.account_en, he: d.account_he },
        value: formatILS(d.value_ils),
        stage: d.stage,
        days_since_activity: Math.round(d.days_since_activity),
      })),
    },
  };
}

function queryInventory(args: { sku?: string; category?: string; low_stock_only?: boolean }): ToolResult {
  const db = getDb();
  const wheres: string[] = [];
  const params: any[] = [];

  if (args.sku) {
    wheres.push('UPPER(i.sku) = UPPER(?)');
    params.push(args.sku);
  }
  if (args.category) {
    wheres.push('LOWER(i.category) = LOWER(?)');
    params.push(args.category);
  }
  if (args.low_stock_only) {
    wheres.push('i.on_hand <= i.reorder_point');
  }

  const sql = `
    SELECT i.sku, i.description_en, i.description_he, i.category,
           i.on_hand, i.reorder_point, i.safety_stock, i.unit_cost_ils,
           s.name_en as supplier_en, s.name_he as supplier_he,
           s.lead_time_days
    FROM inventory i
    JOIN suppliers s ON s.supplier_id = i.primary_supplier_id
    ${wheres.length ? 'WHERE ' + wheres.join(' AND ') : ''}
    ORDER BY (CAST(i.on_hand AS REAL) / NULLIF(i.reorder_point, 0)) ASC
    LIMIT 50
  `;
  const rows = db.prepare(sql).all(...params) as any[];

  return {
    ok: true,
    rows_returned: rows.length,
    data: {
      items: rows.map(r => ({
        sku: r.sku,
        description: { en: r.description_en, he: r.description_he },
        category: r.category,
        on_hand: r.on_hand,
        reorder_point: r.reorder_point,
        safety_stock: r.safety_stock,
        status: r.on_hand <= r.safety_stock ? 'critical'
              : r.on_hand <= r.reorder_point ? 'low'
              : 'healthy',
        unit_cost: formatILS(r.unit_cost_ils),
        primary_supplier: { en: r.supplier_en, he: r.supplier_he, lead_time_days: r.lead_time_days },
      })),
    },
  };
}

function queryPurchaseOrders(args: { po_id?: string; status?: string; supplier_name?: string; sku?: string }): ToolResult {
  const db = getDb();
  const wheres: string[] = [];
  const params: any[] = [];

  if (args.po_id) { wheres.push('po.po_id = ?'); params.push(args.po_id); }
  if (args.status) { wheres.push('LOWER(po.status) = LOWER(?)'); params.push(args.status); }
  if (args.supplier_name) {
    wheres.push('(LOWER(s.name_en) LIKE ? OR s.name_he LIKE ?)');
    params.push(`%${args.supplier_name.toLowerCase()}%`, `%${args.supplier_name}%`);
  }
  if (args.sku) { wheres.push('UPPER(po.sku) = UPPER(?)'); params.push(args.sku); }

  const sql = `
    SELECT po.po_id, po.sku, po.quantity, po.unit_cost_ils, po.status, po.approver,
           po.ordered_at, po.expected_at, po.received_at,
           s.name_en as supplier_en, s.name_he as supplier_he,
           i.description_en
    FROM purchase_orders po
    JOIN suppliers s ON s.supplier_id = po.supplier_id
    JOIN inventory i ON i.sku = po.sku
    ${wheres.length ? 'WHERE ' + wheres.join(' AND ') : ''}
    ORDER BY po.ordered_at DESC
    LIMIT 30
  `;
  const rows = db.prepare(sql).all(...params) as any[];

  return {
    ok: true,
    rows_returned: rows.length,
    data: {
      purchase_orders: rows.map(r => ({
        po_id: r.po_id,
        sku: r.sku,
        description: r.description_en,
        quantity: r.quantity,
        total_value: formatILS(r.quantity * r.unit_cost_ils),
        status: r.status,
        approver: r.approver,
        supplier: { en: r.supplier_en, he: r.supplier_he },
        ordered_at: r.ordered_at,
        expected_at: r.expected_at,
        received_at: r.received_at,
      })),
    },
  };
}

function querySupplierHistory(args: { supplier_name: string }): ToolResult {
  const db = getDb();
  const supplier = db.prepare(`
    SELECT * FROM suppliers
    WHERE LOWER(name_en) LIKE LOWER(?) OR name_he LIKE ?
    LIMIT 1
  `).get(`%${args.supplier_name}%`, `%${args.supplier_name}%`) as any;

  if (!supplier) return { ok: false, error: `Supplier "${args.supplier_name}" not found.` };

  const stats = db.prepare(`
    SELECT
      COUNT(*) as total_pos,
      SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END) as received,
      SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late,
      SUM(CASE WHEN status IN ('pending_approval','approved','shipped') THEN 1 ELSE 0 END) as open
    FROM purchase_orders WHERE supplier_id = ?
  `).get(supplier.supplier_id) as any;

  const recentPos = db.prepare(`
    SELECT po_id, sku, status, ordered_at, expected_at, received_at
    FROM purchase_orders WHERE supplier_id = ?
    ORDER BY ordered_at DESC LIMIT 5
  `).all(supplier.supplier_id) as any[];

  return {
    ok: true,
    data: {
      supplier: { en: supplier.name_en, he: supplier.name_he, country: supplier.country },
      lead_time_days: supplier.lead_time_days,
      otif_pct: supplier.otif_pct,
      otif_status: supplier.otif_pct >= 95 ? 'excellent'
                 : supplier.otif_pct >= 85 ? 'acceptable'
                 : 'below_target',
      po_counts: stats,
      recent_pos: recentPos,
    },
  };
}

function querySalesPerformance(args: { rep_name?: string; team?: string }): ToolResult {
  const db = getDb();
  const wheres: string[] = [];
  const params: any[] = [];

  if (args.rep_name) {
    wheres.push('(LOWER(r.name_en) LIKE ? OR r.name_he LIKE ?)');
    params.push(`%${args.rep_name.toLowerCase()}%`, `%${args.rep_name}%`);
  }
  if (args.team) { wheres.push('LOWER(r.team) = LOWER(?)'); params.push(args.team); }

  const sql = `
    SELECT
      r.rep_id, r.name_en, r.name_he, r.team, r.quota_quarterly_ils,
      SUM(CASE WHEN d.stage = 'won' THEN d.value_ils ELSE 0 END) as won_value,
      SUM(CASE WHEN d.stage = 'won' THEN 1 ELSE 0 END) as won_count,
      SUM(CASE WHEN d.stage = 'lost' THEN 1 ELSE 0 END) as lost_count,
      SUM(CASE WHEN d.stage NOT IN ('won', 'lost') THEN d.value_ils ELSE 0 END) as open_pipeline
    FROM sales_reps r
    LEFT JOIN deals d ON d.rep_id = r.rep_id
    ${wheres.length ? 'WHERE ' + wheres.join(' AND ') : ''}
    GROUP BY r.rep_id
    ORDER BY won_value DESC
  `;
  const rows = db.prepare(sql).all(...params) as any[];

  return {
    ok: true,
    rows_returned: rows.length,
    data: {
      reps: rows.map(r => ({
        name: { en: r.name_en, he: r.name_he },
        team: r.team,
        quota: formatILS(r.quota_quarterly_ils),
        won_value: formatILS(r.won_value ?? 0),
        attainment_pct: Math.round(((r.won_value ?? 0) / r.quota_quarterly_ils) * 100),
        deals_won: r.won_count ?? 0,
        deals_lost: r.lost_count ?? 0,
        win_rate_pct: (r.won_count + r.lost_count) > 0
          ? Math.round((r.won_count / (r.won_count + r.lost_count)) * 100)
          : null,
        open_pipeline: formatILS(r.open_pipeline ?? 0),
      })),
    },
  };
}

function diagnoseStockout(args: { sku: string }): ToolResult {
  const db = getDb();
  const item = db.prepare(`
    SELECT i.*, s.name_en as supplier_en, s.name_he as supplier_he, s.lead_time_days, s.otif_pct
    FROM inventory i JOIN suppliers s ON s.supplier_id = i.primary_supplier_id
    WHERE UPPER(i.sku) = UPPER(?)
  `).get(args.sku) as any;
  if (!item) return { ok: false, error: `SKU ${args.sku} not found.` };

  // 7-day vs 30-day demand, anchored on DEMO_DATE so the windows overlap the
  // seeded daily_movements regardless of the real wall clock.
  const demand7d = (db.prepare(`
    SELECT SUM(units_out) as total FROM daily_movements
    WHERE sku = ? AND movement_date >= date(?, '-7 days')
  `).get(args.sku, DEMO_DATE) as any).total ?? 0;
  const demand30d = (db.prepare(`
    SELECT SUM(units_out) as total FROM daily_movements
    WHERE sku = ? AND movement_date >= date(?, '-30 days')
  `).get(args.sku, DEMO_DATE) as any).total ?? 0;

  const avgWeekly30d = demand30d / 4.3;
  const spikeRatio = avgWeekly30d > 0 ? demand7d / avgWeekly30d : 0;
  const daysOfCover = demand7d > 0 ? (item.on_hand / (demand7d / 7)).toFixed(1) : 'unlimited';

  // Open POs for this SKU
  const openPos = db.prepare(`
    SELECT po_id, quantity, status, ordered_at, expected_at
    FROM purchase_orders
    WHERE sku = ? AND status IN ('pending_approval', 'approved', 'shipped', 'late')
    ORDER BY ordered_at DESC
  `).all(args.sku) as any[];

  const findings: string[] = [];
  if (spikeRatio >= 2) findings.push(`Demand spike — last 7 days at ${spikeRatio.toFixed(1)}× normal`);
  if (item.on_hand <= item.reorder_point && openPos.length === 0) {
    findings.push('Below reorder point with no open PO — automation may have failed to trigger');
  }
  const latePos = openPos.filter(p => p.status === 'late');
  if (latePos.length > 0) findings.push(`${latePos.length} late PO(s) from ${item.supplier_en}`);
  if (item.otif_pct < 85) findings.push(`Supplier OTIF is ${item.otif_pct}% (below normal)`);

  return {
    ok: true,
    data: {
      sku: item.sku,
      description: { en: item.description_en, he: item.description_he },
      on_hand: item.on_hand,
      reorder_point: item.reorder_point,
      days_of_cover: daysOfCover,
      demand_7d: demand7d,
      demand_30d: demand30d,
      spike_ratio: spikeRatio.toFixed(2),
      open_pos: openPos,
      primary_supplier: { en: item.supplier_en, he: item.supplier_he, lead_time_days: item.lead_time_days, otif_pct: item.otif_pct },
      findings: findings.length > 0 ? findings : ['No anomalies detected'],
    },
  };
}

// ─── Visualization tool ────────────────────────────────────────────────

const VIZ_TYPES: VisualizationType[] = ['bar', 'line', 'donut', 'table', 'kpi'];

/** Context the orchestrator passes when invoking render_visualization, so the
 *  tool can sanity-check that the values Maya is rendering actually appeared
 *  in earlier tool results. Warning-only — we don't block. */
export interface RenderVizContext {
  priorResults: Array<{ name: string; data: unknown }>;
}

function renderVisualization(
  args: Record<string, any>,
  ctx?: RenderVizContext,
): ToolResult {
  const type = args.type as VisualizationType | undefined;
  const title = args.title as string | undefined;

  if (!type || !VIZ_TYPES.includes(type)) {
    return {
      ok: false,
      error: `Invalid visualization type "${type}". Must be one of: ${VIZ_TYPES.join(', ')}.`,
    };
  }
  if (!title || typeof title !== 'string') {
    return { ok: false, error: 'title is required and must be a string.' };
  }

  // Per-type sanity checks. Each is a soft check — we surface a clear error
  // rather than silently shipping a malformed spec to the UI.
  if (type === 'bar' || type === 'line' || type === 'donut') {
    if (!Array.isArray(args.data) || args.data.length === 0) {
      return { ok: false, error: `Visualization type "${type}" requires a non-empty data array.` };
    }
    if (type === 'donut' && args.data.length > 5) {
      return {
        ok: false,
        error: 'Donut visualization is capped at 5 slices. Pre-aggregate smaller slices into "Other" before calling.',
      };
    }
  } else if (type === 'table') {
    if (!Array.isArray(args.columns) || args.columns.length === 0) {
      return { ok: false, error: 'Table visualization requires a non-empty columns array.' };
    }
    if (!Array.isArray(args.rows)) {
      return { ok: false, error: 'Table visualization requires a rows array.' };
    }
  } else if (type === 'kpi') {
    if (!args.primary_value || !args.primary_label) {
      return { ok: false, error: 'KPI visualization requires primary_value and primary_label.' };
    }
  }

  // Provenance check — warning only. Compare labels/IDs in the visualization
  // spec against string values present in earlier tool results from this
  // session. If a large fraction are not seen, log a warning so we can
  // notice fabrications during testing.
  if (ctx?.priorResults && ctx.priorResults.length > 0) {
    const claimed = extractClaimedLabels(args);
    if (claimed.length > 0) {
      const known = collectAllStrings(ctx.priorResults);
      const unknown = claimed.filter((s) => !known.has(s));
      const fraction = unknown.length / claimed.length;
      if (fraction > 0.3) {
        console.warn(
          `[render_visualization] Possible fabrication in ${type} "${title}": ${unknown.length}/${claimed.length} entities (${Math.round(fraction * 100)}%) not seen in prior tool results.`,
          'Unknown:',
          unknown.slice(0, 8),
        );
      }
    }
  }

  // Echo the validated spec back as data. The UI extracts it from the
  // tool_result event and renders the chart.
  return { ok: true, data: { rendered: true, ...args } };
}

/** Pull the user-facing identifiers a visualization is claiming. For tables,
 *  these are the values in the first column (typically an ID like PO-XXXX or
 *  SKU AR-XXXX). For bar/line/donut, these are the slice/datum labels. For
 *  KPI, just the primary number. Returns plain strings, trimmed. */
function extractClaimedLabels(args: Record<string, any>): string[] {
  const type = args.type as VisualizationType;
  const out: string[] = [];
  if (type === 'table' && Array.isArray(args.rows) && Array.isArray(args.columns) && args.columns.length > 0) {
    const firstCol = String(args.columns[0]);
    for (const row of args.rows) {
      if (row && typeof row === 'object') {
        const v = (row as Record<string, unknown>)[firstCol];
        if (typeof v === 'string') out.push(v.trim());
        else if (typeof v === 'number') out.push(String(v));
      }
    }
  } else if ((type === 'bar' || type === 'line' || type === 'donut') && Array.isArray(args.data)) {
    for (const d of args.data) {
      if (d && typeof d === 'object' && typeof (d as Record<string, unknown>).label === 'string') {
        out.push(((d as Record<string, unknown>).label as string).trim());
      }
    }
  } else if (type === 'kpi' && typeof args.primary_value === 'string') {
    out.push(args.primary_value.trim());
  }
  return out.filter((s) => s.length > 0);
}

/** Recursive walk: gather every string value (trimmed) reachable from
 *  any prior tool result. Used as the "known good" set for provenance. */
function collectAllStrings(
  priorResults: Array<{ name: string; data: unknown }>,
): Set<string> {
  const out = new Set<string>();
  const visit = (v: unknown): void => {
    if (v === null || v === undefined) return;
    if (typeof v === 'string') {
      out.add(v.trim());
      return;
    }
    if (typeof v === 'number') {
      out.add(String(v));
      return;
    }
    if (Array.isArray(v)) {
      for (const item of v) visit(item);
      return;
    }
    if (typeof v === 'object') {
      for (const val of Object.values(v as Record<string, unknown>)) visit(val);
    }
  };
  for (const r of priorResults) visit(r.data);
  return out;
}

// ─── Dispatcher ────────────────────────────────────────────────────────

export function callTool(
  name: ToolName,
  args: Record<string, any>,
  ctx?: { priorResults: Array<{ name: string; data: unknown }> },
): ToolResult {
  try {
    switch (name) {
      case 'query_pipeline': return queryPipeline(args);
      case 'query_inventory': return queryInventory(args);
      case 'query_purchase_orders': return queryPurchaseOrders(args);
      case 'query_supplier_history': return querySupplierHistory(args as { supplier_name: string });
      case 'query_sales_performance': return querySalesPerformance(args);
      case 'diagnose_stockout': return diagnoseStockout(args as { sku: string });
      case 'render_visualization': return renderVisualization(args, ctx);
      default: return { ok: false, error: `Unknown tool: ${name}` };
    }
  } catch (e: any) {
    return { ok: false, error: e.message };
  }
}
