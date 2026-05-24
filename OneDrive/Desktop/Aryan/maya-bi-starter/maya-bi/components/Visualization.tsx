'use client';

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

// ─── Spec type (mirrors what the LLM provides via render_visualization) ──

interface BaseSpec {
  title: string;
  subtitle?: string;
}

interface ChartDatum {
  label: string;
  value: number;
  color?: string;
}

export type VisualizationSpec =
  | (BaseSpec & { type: 'bar'; data: ChartDatum[] })
  | (BaseSpec & { type: 'line'; data: ChartDatum[] })
  | (BaseSpec & { type: 'donut'; data: ChartDatum[] })
  | (BaseSpec & {
      type: 'table';
      columns: string[];
      rows: Array<Record<string, unknown>>;
    })
  | (BaseSpec & {
      type: 'kpi';
      primary_value: string;
      primary_label: string;
      delta?: string;
      delta_direction?: 'up' | 'down' | 'flat';
    });

// ─── Palette ────────────────────────────────────────────────────────────

const MAYA_ORANGE = '#F26C32';
const DONUT_PALETTE = ['#F26C32', '#F58A5C', '#F8A988', '#FBC9B4', '#FDE5D9'];
const GRID = '#E2E8F0';
const AXIS_LABEL = '#64748B';

// ─── Main component ────────────────────────────────────────────────────

export function Visualization({ spec }: { spec: VisualizationSpec }) {
  return (
    <div
      dir="ltr"
      className="mt-3 rounded-lg border border-ink-200 bg-white p-3 not-prose"
    >
      <div className="mb-2 px-1">
        <div className="font-display text-sm font-semibold text-ink-900">
          {spec.title}
        </div>
        {spec.subtitle && (
          <div className="text-xs text-ink-500 mt-0.5">{spec.subtitle}</div>
        )}
      </div>
      <div>
        {spec.type === 'bar' && <BarViz data={spec.data} />}
        {spec.type === 'line' && <LineViz data={spec.data} />}
        {spec.type === 'donut' && <DonutViz data={spec.data} />}
        {spec.type === 'table' && (
          <TableViz columns={spec.columns} rows={spec.rows} />
        )}
        {spec.type === 'kpi' && (
          <KpiTile
            primaryValue={spec.primary_value}
            primaryLabel={spec.primary_label}
            delta={spec.delta}
            deltaDirection={spec.delta_direction}
          />
        )}
      </div>
    </div>
  );
}

// ─── Bar ───────────────────────────────────────────────────────────────

function BarViz({ data }: { data: ChartDatum[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 36 + 32)}>
      <BarChart
        data={data}
        layout="vertical"
        margin={{ top: 4, right: 48, bottom: 4, left: 4 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} horizontal={false} />
        <XAxis
          type="number"
          tick={{ fontSize: 11, fill: AXIS_LABEL }}
          axisLine={{ stroke: GRID }}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="label"
          tick={{ fontSize: 12, fill: '#0F172A' }}
          width={110}
          axisLine={{ stroke: GRID }}
          tickLine={false}
        />
        <Tooltip
          cursor={{ fill: '#F5F5F7' }}
          contentStyle={{ borderRadius: 6, fontSize: 12 }}
        />
        <Bar dataKey="value" radius={[0, 4, 4, 0]}>
          {data.map((d, i) => (
            <Cell key={i} fill={d.color ?? MAYA_ORANGE} />
          ))}
          <LabelList
            dataKey="value"
            position="right"
            style={{ fontSize: 11, fill: '#334155', fontVariantNumeric: 'tabular-nums' }}
            formatter={(v) => (v == null ? '' : formatNumber(Number(v)))}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ─── Line ──────────────────────────────────────────────────────────────

function LineViz({ data }: { data: ChartDatum[] }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ top: 16, right: 24, bottom: 4, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 11, fill: AXIS_LABEL }}
          axisLine={{ stroke: GRID }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: AXIS_LABEL }}
          axisLine={{ stroke: GRID }}
          tickLine={false}
          tickFormatter={(v: number) => formatNumber(v)}
        />
        <Tooltip contentStyle={{ borderRadius: 6, fontSize: 12 }} />
        <Line
          type="monotone"
          dataKey="value"
          stroke={MAYA_ORANGE}
          strokeWidth={2}
          dot={{ r: 3, fill: MAYA_ORANGE, strokeWidth: 0 }}
          activeDot={{ r: 5, fill: MAYA_ORANGE, strokeWidth: 0 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

// ─── Donut ─────────────────────────────────────────────────────────────

function DonutViz({ data }: { data: ChartDatum[] }) {
  const slices = data.slice(0, 5);
  const total = useMemo(
    () => slices.reduce((s, d) => s + (Number(d.value) || 0), 0),
    [slices],
  );
  return (
    <div className="flex flex-col items-center sm:flex-row sm:items-center gap-3">
      <div className="relative flex-shrink-0" style={{ width: 200, height: 200 }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius={60}
              outerRadius={90}
              paddingAngle={2}
              isAnimationActive={false}
              stroke="none"
            >
              {slices.map((d, i) => (
                <Cell
                  key={i}
                  fill={d.color ?? DONUT_PALETTE[i % DONUT_PALETTE.length]}
                />
              ))}
            </Pie>
            <Tooltip contentStyle={{ borderRadius: 6, fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="font-display text-lg font-bold text-ink-900 tabular-nums">
            {formatNumber(total)}
          </div>
          <div className="text-[10px] uppercase tracking-wider text-ink-500">
            Total
          </div>
        </div>
      </div>
      <ul className="flex-1 space-y-1 text-xs w-full">
        {slices.map((d, i) => {
          const pct = total > 0 ? (d.value / total) * 100 : 0;
          return (
            <li key={d.label} className="flex items-center gap-2">
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm flex-shrink-0"
                style={{
                  background:
                    d.color ?? DONUT_PALETTE[i % DONUT_PALETTE.length],
                }}
              />
              <span className="flex-1 truncate text-ink-700">{d.label}</span>
              <span className="tabular-nums text-ink-500">
                {formatNumber(d.value)}
              </span>
              <span className="tabular-nums text-ink-400 w-10 text-right">
                {pct.toFixed(0)}%
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ─── Table ─────────────────────────────────────────────────────────────

const TABLE_COLLAPSE_THRESHOLD = 6;

function TableViz({
  columns,
  rows,
}: {
  columns: string[];
  rows: Array<Record<string, unknown>>;
}) {
  const overflowed = columns.length > TABLE_COLLAPSE_THRESHOLD;
  const [showAll, setShowAll] = useState(false);
  const visibleColumns = useMemo(
    () =>
      overflowed && !showAll
        ? columns.slice(0, TABLE_COLLAPSE_THRESHOLD)
        : columns,
    [columns, overflowed, showAll],
  );
  const numericCols = useMemo(
    () => visibleColumns.map((col) => isNumericColumn(rows, col)),
    [visibleColumns, rows],
  );

  if (rows.length === 0) {
    return (
      <div className="text-sm text-ink-500 italic py-4 px-2">
        No rows matched.
      </div>
    );
  }

  const hiddenCount = columns.length - visibleColumns.length;

  return (
    <div>
      <div className="relative">
        <div className="overflow-auto max-h-[320px] border border-ink-200 rounded-md">
          <table className="w-full text-xs">
            <thead className="sticky top-0">
              <tr className="bg-ink-50">
                {visibleColumns.map((c, i) => (
                  <th
                    key={i}
                    className={`px-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-ink-600 border-b border-ink-200 whitespace-nowrap ${
                      numericCols[i] ? 'text-right' : 'text-left'
                    }`}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr
                  key={r}
                  className={r % 2 === 1 ? 'bg-[#FAFBFD]' : 'bg-white'}
                >
                  {visibleColumns.map((col, c) => (
                    <td
                      key={c}
                      className={`px-2 py-1.5 border-b border-ink-100 text-ink-800 whitespace-nowrap ${
                        numericCols[c] ? 'text-right tabular-nums' : 'text-left'
                      }`}
                    >
                      {formatCell(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Right-edge fade overlay — sits outside the scroll container so it
            stays anchored to the rendered viewport, not the table content. */}
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 right-0 bottom-0 w-6 rounded-r-md"
          style={{
            background:
              'linear-gradient(to left, rgba(255,255,255,1) 0%, rgba(255,255,255,0) 100%)',
          }}
        />
      </div>
      {overflowed && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          className="mt-1.5 text-[11px] text-maya-600 hover:text-maya-700 hover:underline underline-offset-2"
        >
          {showAll
            ? `Hide ${columns.length - TABLE_COLLAPSE_THRESHOLD} extra column${columns.length - TABLE_COLLAPSE_THRESHOLD === 1 ? '' : 's'}`
            : `Show all ${columns.length} columns${hiddenCount > 0 ? ` (+${hiddenCount} hidden)` : ''}`}
        </button>
      )}
    </div>
  );
}

// ─── KPI tile ──────────────────────────────────────────────────────────

function KpiTile({
  primaryValue,
  primaryLabel,
  delta,
  deltaDirection,
}: {
  primaryValue: string;
  primaryLabel: string;
  delta?: string;
  deltaDirection?: 'up' | 'down' | 'flat';
}) {
  const deltaColor =
    deltaDirection === 'up'
      ? 'text-emerald-600'
      : deltaDirection === 'down'
        ? 'text-red-600'
        : 'text-ink-500';
  const deltaArrow =
    deltaDirection === 'up' ? '▲' : deltaDirection === 'down' ? '▼' : '—';
  return (
    <div className="px-2 py-3">
      <div className="font-display text-3xl font-bold text-ink-900 tabular-nums leading-tight">
        {primaryValue}
      </div>
      <div className="text-sm text-ink-500 mt-1">{primaryLabel}</div>
      {delta && (
        <div
          className={`mt-2 text-xs font-medium flex items-center gap-1 ${deltaColor}`}
        >
          <span>{deltaArrow}</span>
          <span>{delta}</span>
        </div>
      )}
    </div>
  );
}

// ─── Helpers ───────────────────────────────────────────────────────────

function isNumericColumn(
  rows: Array<Record<string, unknown>>,
  col: string,
): boolean {
  if (rows.length === 0) return false;
  return rows.every((row) => {
    const v = row[col];
    if (v === null || v === undefined || v === '') return true;
    if (typeof v === 'number') return true;
    if (typeof v === 'string') {
      const t = v.trim();
      return /^[\s₪$€£¥]*-?\d{1,3}(,\d{3})*(\.\d+)?\s*[KMB]?%?\s*$/.test(t);
    }
    return false;
  });
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function formatCell(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return v.toLocaleString('en-US');
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return JSON.stringify(v);
}
