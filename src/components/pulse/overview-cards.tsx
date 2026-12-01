import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { CountUp, DeltaBadge, Dot } from "@/components/pulse/primitives";
import { useCardRange, type CardPreset } from "@/components/pulse/card-range";
import {
  channelAccent,
  delta,
  getChannelPerformance,
  getFunnel,
  getInsights,
  getReplyRate,
  getSeries,
  getTotalOutreach,
  money,
  number as fmtNumber,
  pct,
} from "@/lib/pulse/analytics";
import { useFilters } from "@/lib/pulse/filters";
import {
  getStoredAmethystFinance,
  syncAmethystFinanceSummary,
  type AmethystFinanceSummary,
} from "@/lib/pulse/notion";
import type { Channel } from "@/lib/pulse/types";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ shell */

export function OverviewCard({
  title,
  action,
  children,
  footer,
  className,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("panel flex flex-col", className)}>
      <header className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2">
        <h2 className="text-[12px] font-semibold tracking-[0.08em] text-foreground uppercase">
          {title}
        </h2>
        {action}
      </header>
      <div className="flex-1 px-4 pb-3">{children}</div>
      {footer ? <div className="border-t border-border px-4 py-2.5 text-xs">{footer}</div> : null}
    </section>
  );
}

function CardLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
    >
      {children}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

function granularityFor(preset: CardPreset) {
  return preset === "ytd" ? "month" : preset === "90d" ? "week" : "day";
}

/* --------------------------------------------------------- outreach volume */

export function OutreachVolumeCard() {
  const { totals, previousTotals, control, label } = useCardRange("30d");
  const sent = getTotalOutreach(totals);
  const prev = getTotalOutreach(previousTotals);
  const max = Math.max(totals.dms, totals.emails, 1);

  return (
    <OverviewCard
      title="Outreach volume"
      action={control}
      footer={<CardLink to="/analytics/outreach">See outreach report</CardLink>}
    >
      <p className="stat text-[1.75rem]">
        <CountUp value={sent} />
      </p>
      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
        <DeltaBadge value={delta(sent, prev)} />
        <span>messages sent · {label.toLowerCase()}</span>
      </div>

      <div className="mt-4 space-y-3">
        {[
          { key: "DMs", value: totals.dms, color: "var(--chart-1)" },
          { key: "Emails", value: totals.emails, color: "var(--chart-2)" },
        ].map((row) => (
          <div key={row.key} className="grid grid-cols-[64px_1fr_auto] items-center gap-3">
            <span className="text-xs text-muted-foreground">{row.key}</span>
            <span className="h-2.5 overflow-hidden rounded-sm bg-muted">
              <span
                className="block h-full rounded-sm transition-[width] duration-500"
                style={{ width: `${(row.value / max) * 100}%`, background: row.color }}
              />
            </span>
            <span className="num text-xs font-medium">{fmtNumber(row.value)}</span>
          </div>
        ))}
      </div>
    </OverviewCard>
  );
}

/* ------------------------------------------------------------ channel mix */

export function ChannelMixCard() {
  const { facts, control } = useCardRange("30d");
  const { toggle, filters } = useFilters();
  const rows = getChannelPerformance(facts);
  const total = rows.reduce((s, r) => s + r.sent, 0);

  return (
    <OverviewCard
      title="Channel mix"
      action={control}
      footer={<CardLink to="/analytics/outreach">Compare channels</CardLink>}
    >
      <div className="flex items-center gap-4">
        <div className="h-[132px] w-[132px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={rows}
                dataKey="sent"
                nameKey="label"
                innerRadius={38}
                outerRadius={62}
                paddingAngle={2}
                stroke="none"
                isAnimationActive
              >
                {rows.map((r) => (
                  <Cell key={r.id} fill={channelAccent(r.label as Channel)} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 12,
                  color: "var(--popover-foreground)",
                }}
                formatter={(v: number, n) => [fmtNumber(v), n as string]}
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5">
          {rows.map((r) => {
            const active = filters.channels.includes(r.label as Channel);
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => toggle("channels", r.label as Channel)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-xs transition-colors hover:bg-accent",
                    active && "bg-primary-soft",
                  )}
                  title="Filter the whole workspace by this channel"
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ background: channelAccent(r.label as Channel) }}
                  />
                  <span className="min-w-0 flex-1 truncate">{r.label}</span>
                  <span className="num text-muted-foreground">
                    {total ? pct(r.sent / total, 0) : "0%"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </OverviewCard>
  );
}

/* --------------------------------------------------------------- pipeline */

export function PipelineCard() {
  const { totals, previousTotals, control } = useCardRange("30d");
  const rows = [
    { label: "Replies", value: totals.replies, prev: previousTotals.replies },
    { label: "Positive replies", value: totals.positive, prev: previousTotals.positive },
    { label: "Interested", value: totals.interested, prev: previousTotals.interested },
    { label: "Calls booked", value: totals.calls, prev: previousTotals.calls },
    { label: "Deals closed", value: totals.deals, prev: previousTotals.deals },
  ];

  return (
    <OverviewCard
      title="Pipeline"
      action={control}
      footer={<CardLink to="/leads">Go to leads</CardLink>}
    >
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-3 py-2.5 first:pt-0">
            <span className="text-sm">{row.label}</span>
            <span className="flex items-center gap-3">
              <DeltaBadge value={delta(row.value, row.prev)} />
              <span className="num text-sm font-semibold">{fmtNumber(row.value)}</span>
            </span>
          </li>
        ))}
      </ul>
    </OverviewCard>
  );
}

/* ------------------------------------------------------------- conversion */

export function ConversionCard() {
  const { totals, previousTotals, control } = useCardRange("30d");
  const stages = getFunnel(totals, previousTotals);

  return (
    <OverviewCard
      title="Conversion"
      action={control}
      footer={<CardLink to="/analytics/conversion">Open funnel</CardLink>}
    >
      <p className="stat text-[1.75rem]">
        <CountUp value={getReplyRate(totals) * 100} format={(v) => `${v.toFixed(1)}%`} />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Reply rate across every channel</p>
      <ul className="mt-4 space-y-2.5">
        {stages.slice(1).map((stage) => (
          <li key={stage.id} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-muted-foreground">{stage.label}</span>
              <span className="num font-medium">{fmtNumber(stage.count)}</span>
            </div>
            <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-primary transition-[width] duration-500"
                style={{ width: `${Math.max(2, stage.share * 100)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </OverviewCard>
  );
}

/* ---------------------------------------------------------------- revenue */

export function RevenueCard() {
  const [finance, setFinance] = useState<AmethystFinanceSummary | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>("all");

  useEffect(() => {
    const cached = getStoredAmethystFinance();
    if (cached) {
      setFinance(cached);
      const ageMs = cached.lastSynced ? Date.now() - new Date(cached.lastSynced).getTime() : Infinity;
      if (ageMs < 60_000) return; // Skip auto-sync if synced within the last 60s
    }
    void syncAmethystFinanceSummary()
      .then((res) => setFinance(res))
      .catch(() => {});
  }, []);

  const months = finance?.months ?? [];
  const activeMonth =
    selectedMonth === "all" ? null : months.find((m) => m.month === selectedMonth) ?? null;

  const rev = activeMonth ? activeMonth.revenue : (finance?.totalRevenue ?? 0);
  const exp = activeMonth ? activeMonth.expenses : (finance?.totalExpenses ?? 0);
  const net = activeMonth ? activeMonth.net : (finance?.netProfit ?? 0);

  return (
    <OverviewCard
      title="Revenue & Expenses"
      action={
        <select
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          aria-label="Select month for revenue and expenses"
          className="h-7 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground focus:outline-none"
        >
          <option value="all">All Months</option>
          {months.map((m) => (
            <option key={m.month} value={m.month}>
              {m.month}
            </option>
          ))}
        </select>
      }
      footer={<CardLink to="/analytics/revenue">See revenue &amp; expenses report</CardLink>}
    >
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
          <p className="text-[10px] font-medium text-muted-foreground uppercase">Revenue</p>
          <p className="num mt-0.5 text-sm font-semibold text-positive">
            {money(rev, { compact: true })}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
          <p className="text-[10px] font-medium text-muted-foreground uppercase">Expenses</p>
          <p className="num mt-0.5 text-sm font-semibold text-negative">
            {money(exp, { compact: true })}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-surface px-2.5 py-2">
          <p className="text-[10px] font-medium text-muted-foreground uppercase">Net</p>
          <p className="num mt-0.5 text-sm font-semibold text-foreground">
            {money(net, { compact: true })}
          </p>
        </div>
      </div>

      <div className="mt-3 h-[96px]">
        {months.length > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={months} margin={{ top: 4, right: 2, bottom: 0, left: 2 }}>
              <XAxis
                dataKey="month"
                tick={{ fill: "var(--muted-foreground)", fontSize: 9 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: string) => v.slice(0, 3)}
              />
              <Tooltip
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  fontSize: 11,
                  color: "var(--popover-foreground)",
                }}
                formatter={(v: number, n: string) => [money(v), n]}
              />
              <Bar dataKey="revenue" name="Revenue" fill="#34d399" radius={[3, 3, 0, 0]} />
              <Bar dataKey="expenses" name="Expenses" fill="#fb7185" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            Click &ldquo;Sync Notion Finance&rdquo; in Revenue tab to load monthly data.
          </div>
        )}
      </div>
    </OverviewCard>
  );
}

/* --------------------------------------------------------------- insights */

export function InsightsCard() {
  const { filters } = useFilters();
  const [hidden, setHidden] = useState<string[]>([]);
  const insights = getInsights(filters).filter((i) => !hidden.includes(i.id));

  return (
    <OverviewCard
      title="AI insights"
      action={
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Sparkles className="size-3.5 text-primary" aria-hidden />
          Live
        </span>
      }
      footer={
        hidden.length > 0 ? (
          <button
            type="button"
            onClick={() => setHidden([])}
            className="font-medium text-primary hover:underline"
          >
            Restore {hidden.length} dismissed insight{hidden.length > 1 ? "s" : ""}
          </button>
        ) : (
          <CardLink to="/reports">Build a report</CardLink>
        )
      }
    >
      {insights.length === 0 ? (
        <p className="py-6 text-center text-xs text-muted-foreground">All insights reviewed.</p>
      ) : (
        <ul className="space-y-2.5">
          {insights.slice(0, 3).map((insight) => (
            <li key={insight.id} className="rounded-md border border-border bg-surface p-2.5">
              <div className="flex items-start justify-between gap-2">
                <p className="flex items-start gap-2 text-xs font-medium">
                  <span className="mt-1.5">
                    <Dot tone={insight.tone} />
                  </span>
                  {insight.title}
                </p>
                <button
                  type="button"
                  onClick={() => setHidden((h) => [...h, insight.id])}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Hide
                </button>
              </div>
              <p className="mt-1 pl-4 text-[11px] leading-relaxed text-muted-foreground">
                {insight.body}
              </p>
            </li>
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
