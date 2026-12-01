import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight, RefreshCw, TrendingUp, Wallet } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { BreakdownTable } from "@/components/pulse/breakdown-table";
import { KpiCard } from "@/components/pulse/kpi-card";
import { Chip, PageIntro, Panel, Reveal } from "@/components/pulse/primitives";
import { Button } from "@/components/ui/button";
import {
  delta,
  formatDayLabel,
  getAverageDealSize,
  getCampaignPerformance,
  getChannelPerformance,
  getRevenuePerMessage,
  getSeries,
  getTeamPerformance,
  money,
  number,
  type SeriesPoint,
} from "@/lib/pulse/analytics";
import { useAnalytics } from "@/lib/pulse/filters";
import {
  getStoredAmethystFinance,
  syncAmethystFinanceSummary,
  type AmethystFinanceSummary,
} from "@/lib/pulse/notion";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/analytics/revenue")({
  head: () => ({
    meta: [
      { title: "Revenue Analytics — PULSE" },
      {
        name: "description",
        content:
          "Revenue & expenses from Notion alongside outreach attribution, monthly profit, and ROI.",
      },
      { property: "og:title", content: "Revenue Analytics — PULSE" },
      {
        property: "og:description",
        content: "Track monthly revenue, expenses, and net profit from Notion.",
      },
    ],
  }),
  component: RevenueAnalytics,
});

function RevenueTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: SeriesPoint }[];
}) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-lg border border-border-strong bg-popover/95 p-3 text-xs shadow-lift backdrop-blur">
      <p className="font-medium">{formatDayLabel(p.date)}</p>
      <p className="num mt-1.5 font-medium text-positive">{money(p.revenue)}</p>
      <p className="num text-muted-foreground">{number(p.deals)} deals closed</p>
    </div>
  );
}

function RevenueAnalytics() {
  const { totals, previousTotals, facts, granularity } = useAnalytics();
  const series = getSeries(facts, granularity);

  const [finance, setFinance] = useState<AmethystFinanceSummary | null>(null);
  const [syncingFinance, setSyncingFinance] = useState(false);
  const [syncProgress, setSyncProgress] = useState<string>("");
  const [selectedMonth, setSelectedMonth] = useState<string>("all");
  const [kindFilter, setKindFilter] = useState<"all" | "revenue" | "expense">("all");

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

  const handleSyncFinance = async () => {
    setSyncingFinance(true);
    setSyncProgress("Connecting to Notion...");
    try {
      const res = await syncAmethystFinanceSummary(undefined, (msg) => setSyncProgress(msg));
      setFinance(res);
      toast.success(
        `Synced ${res.months.length} months (${res.items.length} revenue & expense items) from Notion`,
      );
    } catch (err: any) {
      toast.error(`Notion Finance Sync Failed: ${err.message || String(err)}`);
    } finally {
      setSyncingFinance(false);
      setSyncProgress("");
    }
  };

  const activeStats = useMemo(() => {
    if (!finance) return null;
    if (selectedMonth === "all") {
      return {
        label: `All ${finance.months.length} months`,
        revenue: finance.totalRevenue,
        expenses: finance.totalExpenses,
        net: finance.netProfit,
        count: finance.items.length,
      };
    }
    const m = finance.months.find((x) => x.month === selectedMonth);
    if (!m) {
      return {
        label: selectedMonth,
        revenue: 0,
        expenses: 0,
        net: 0,
        count: 0,
      };
    }
    return {
      label: m.month,
      revenue: m.revenue,
      expenses: m.expenses,
      net: m.net,
      count: m.count,
    };
  }, [finance, selectedMonth]);

  const selectedMonthData = useMemo(() => {
    if (!finance) return null;
    if (selectedMonth !== "all") {
      return finance.months.find((m) => m.month === selectedMonth) ?? null;
    }
    return finance.months.length > 0 ? finance.months[finance.months.length - 1]! : null;
  }, [finance, selectedMonth]);

  const filteredItems = useMemo(() => {
    if (!finance) return [];
    return finance.items.filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      if (selectedMonth !== "all" && item.month !== selectedMonth) return false;
      return true;
    });
  }, [finance, kindFilter, selectedMonth]);

  const revRatio =
    activeStats && activeStats.revenue + activeStats.expenses > 0
      ? Math.round((activeStats.revenue / (activeStats.revenue + activeStats.expenses)) * 100)
      : 50;

  const revenueCurveData = useMemo(() => {
    if (!finance) return [];
    return finance.months.map((m) => ({
      month: m.month,
      profit: m.net,
      revenue: m.revenue,
    }));
  }, [finance]);

  const latestRevGrowth = useMemo(() => {
    if (!finance || finance.months.length < 2) return null;
    const curr = finance.months[finance.months.length - 1]!.revenue;
    const prev = finance.months[finance.months.length - 2]!.revenue;
    if (prev <= 0) return null;
    return ((curr - prev) / prev) * 100;
  }, [finance]);

  return (
    <div className="space-y-6">
      <PageIntro
        title="Revenue & Expenses"
        subtitle="Live monthly revenue, expenses, and net profit synced from your Notion workspace."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {finance && finance.months.length > 0 ? (
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                aria-label="Filter by month"
                className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus:outline-none"
              >
                <option value="all">All Months ({finance.months.length})</option>
                {finance.months.map((m) => (
                  <option key={m.month} value={m.month}>
                    {m.month}
                  </option>
                ))}
              </select>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-border bg-surface text-xs"
              onClick={() => void handleSyncFinance()}
              disabled={syncingFinance}
            >
              <RefreshCw className={cn("size-3.5", syncingFinance && "animate-spin")} />
              {syncingFinance ? syncProgress || "Syncing Notion..." : "Sync Notion Finance"}
            </Button>
          </div>
        }
      />

      {/* Notion Finance Section */}
      {finance && activeStats ? (
        <div className="space-y-6">
          {/* Clean Matte Finance KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article className="panel p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  Total Revenue
                </span>
                <ArrowUpRight className="size-4 text-muted-foreground" />
              </div>
              <p className="stat mt-3 text-3xl font-bold tracking-tight text-foreground">
                {money(activeStats.revenue)}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">{activeStats.label}</p>
            </article>

            <article className="panel p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  Total Expenses
                </span>
                <ArrowDownRight className="size-4 text-muted-foreground" />
              </div>
              <p className="stat mt-3 text-3xl font-bold tracking-tight text-foreground">
                {money(activeStats.expenses)}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">{activeStats.label}</p>
            </article>

            <article className="panel p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  Net Profit
                </span>
                <Wallet className="size-4 text-muted-foreground" />
              </div>
              <p className="stat mt-3 text-3xl font-bold tracking-tight text-foreground">
                {money(activeStats.net)}
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">Revenue minus expenses</p>
            </article>

            <article className="panel p-5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                  Profit Margin
                </span>
                <TrendingUp className="size-4 text-muted-foreground" />
              </div>
              <p className="stat mt-3 text-3xl font-bold tracking-tight text-foreground">
                {activeStats.revenue > 0
                  ? `${((activeStats.net / activeStats.revenue) * 100).toFixed(1)}%`
                  : "0.0%"}
              </p>
              <div className="mt-2.5 space-y-1">
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-positive transition-all duration-300"
                    style={{ width: `${revRatio}%` }}
                  />
                </div>
                <p className="num text-[11px] text-muted-foreground">
                  {revRatio}% rev · {100 - revRatio}% exp · {activeStats.count} items
                </p>
              </div>
            </article>
          </div>

          {/* Revenue (solid) & Profit (dotted) Smooth Area Graph */}
          <Reveal>
            <Panel className="overflow-hidden">
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="inline-block border-b border-dotted border-muted-foreground/50 pb-0.5 text-xs font-medium text-muted-foreground">
                      Total revenue
                    </p>
                    <div className="mt-1.5 flex items-baseline gap-2.5">
                      <span className="stat text-3xl font-bold tracking-tight text-foreground">
                        {money(activeStats.revenue)}
                      </span>
                      {latestRevGrowth !== null ? (
                        <span
                          className={cn(
                            "num inline-flex items-center gap-0.5 text-xs font-semibold",
                            latestRevGrowth >= 0 ? "text-emerald-400" : "text-rose-400",
                          )}
                        >
                          {latestRevGrowth >= 0 ? "↗" : "↘"} {Math.abs(latestRevGrowth).toFixed(0)}%
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="text-[11px] text-muted-foreground">{activeStats.label}</span>
                </div>

                {revenueCurveData.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No Revenue data found inside your Notion months yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="h-[260px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart
                          data={revenueCurveData}
                          margin={{ top: 10, right: 12, bottom: 0, left: 4 }}
                          onClick={(state: any) => {
                            if (state?.activeLabel) {
                              setSelectedMonth(String(state.activeLabel));
                            }
                          }}
                        >
                          <defs>
                            <linearGradient id="skyRevFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#0ea5e9" stopOpacity={0.22} />
                              <stop offset="100%" stopColor="#0ea5e9" stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="var(--border)" vertical={false} />
                          <XAxis
                            dataKey="month"
                            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={(v: number) => money(v, { compact: true })}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={60}
                          />
                          <Tooltip
                            contentStyle={{
                              background: "var(--popover)",
                              border: "1px solid var(--border-strong)",
                              borderRadius: 10,
                              fontSize: 12,
                              color: "var(--popover-foreground)",
                            }}
                            formatter={(value: number, name: string) => [money(value), name]}
                          />
                          <Area
                            type="monotone"
                            dataKey="revenue"
                            name="Revenue"
                            stroke="#0ea5e9"
                            strokeWidth={2.5}
                            fill="url(#skyRevFill)"
                            dot={false}
                            activeDot={{ r: 5, fill: "#0ea5e9", stroke: "var(--card)", strokeWidth: 2 }}
                          />
                          <Line
                            type="monotone"
                            dataKey="profit"
                            name="Profit"
                            stroke="#7dd3fc"
                            strokeOpacity={0.55}
                            strokeWidth={2}
                            strokeDasharray="3 5"
                            dot={false}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="flex items-center justify-center gap-6 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-0.5 w-4 rounded-full bg-sky-500" />
                        Revenue
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-0.5 w-4 border-b-2 border-dotted border-sky-300/60" />
                        Profit
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </Panel>
          </Reveal>

          {/* Selected Month Exact Notion Database Tables */}
          {selectedMonthData ? (
            <Reveal>
              <Panel
                title={`${selectedMonthData.month} — Notion Revenue & Expenses Breakdown`}
                description={`Revenue: ${money(selectedMonthData.revenue)} · Expenses: ${money(selectedMonthData.expenses)} · Net Profit: ${money(selectedMonthData.net)}`}
              >
                {!selectedMonthData.tables || selectedMonthData.tables.length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No Revenue or Expenses tables found for {selectedMonthData.month}.
                  </p>
                ) : (
                  <div className="grid gap-5 lg:grid-cols-2">
                    {selectedMonthData.tables.map((tbl) => (
                      <div
                        key={tbl.id}
                        className="space-y-3 rounded-xl border border-border bg-surface/50 p-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Chip tone={tbl.kind === "revenue" ? "positive" : "negative"}>
                              {tbl.kind === "revenue" ? "Revenue" : "Expense"}
                            </Chip>
                            <h3 className="text-sm font-semibold">{tbl.title}</h3>
                          </div>
                          <span
                            className={cn(
                              "num text-sm font-bold",
                              tbl.kind === "revenue" ? "text-positive" : "text-negative",
                            )}
                          >
                            {money(tbl.total)}
                          </span>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-border bg-card">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-b border-border bg-surface text-left text-[11px] text-muted-foreground uppercase">
                                {tbl.columns.map((c) => (
                                  <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {tbl.rows.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={Math.max(1, tbl.columns.length)}
                                    className="py-4 text-center text-muted-foreground"
                                  >
                                    Empty table in Notion
                                  </td>
                                </tr>
                              ) : (
                                tbl.rows.map((r) => (
                                  <tr
                                    key={r.id}
                                    className="border-b border-border/60 last:border-0 hover:bg-surface/60"
                                  >
                                    {tbl.columns.map((c) => (
                                      <td key={c} className="px-3 py-2 whitespace-nowrap">
                                        {r.cells[c] || "—"}
                                      </td>
                                    ))}
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </Reveal>
          ) : null}

          {/* Monthly Revenue vs Expenses Chart (moved further down) */}
          <Reveal>
            <Panel
              title="Monthly Revenue vs. Expenses"
              description="Click any month bar to inspect its exact Notion Revenue & Expenses tables above."
            >
              {finance.months.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted-foreground">
                  No Revenue or Expenses databases found inside your Notion months yet.
                </p>
              ) : (
                <div className="h-[320px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={finance.months}
                      margin={{ top: 12, right: 12, bottom: 0, left: 4 }}
                      onClick={(state: any) => {
                        if (state?.activeLabel) {
                          setSelectedMonth(String(state.activeLabel));
                        }
                      }}
                    >
                      <defs>
                        <linearGradient id="revBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34d399" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#059669" stopOpacity={0.75} />
                        </linearGradient>
                        <linearGradient id="expBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#fb7185" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#e11d48" stopOpacity={0.75} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="month"
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v: number) => money(v, { compact: true })}
                        tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={64}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--popover)",
                          border: "1px solid var(--border-strong)",
                          borderRadius: 10,
                          fontSize: 12,
                          color: "var(--popover-foreground)",
                        }}
                        formatter={(value: number, name: string) => [money(value), name]}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="url(#revBarGrad)"
                        radius={[6, 6, 0, 0]}
                        className="cursor-pointer"
                      />
                      <Bar
                        dataKey="expenses"
                        name="Expenses"
                        fill="url(#expBarGrad)"
                        radius={[6, 6, 0, 0]}
                        className="cursor-pointer"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </Reveal>

          {/* All Line Items Table */}
          <Reveal>
            <Panel
              title="All Revenue & Expense Items"
              description={`${filteredItems.length} items ${selectedMonth === "all" ? "across all months" : `in ${selectedMonth}`}.`}
              actions={
                <div className="flex items-center gap-1">
                  {(["all", "revenue", "expense"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKindFilter(k)}
                      className={cn(
                        "rounded-md border px-2.5 py-1 text-xs capitalize transition-colors",
                        kindFilter === k
                          ? "border-primary/40 bg-primary-soft text-primary"
                          : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              }
            >
              {filteredItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No items match this filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-[11px] text-muted-foreground uppercase">
                        <th className="px-3 py-2 font-medium">Month</th>
                        <th className="px-3 py-2 font-medium">Item / Artist / Service</th>
                        <th className="px-3 py-2 font-medium">Source / Category</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItems.map((item) => (
                        <tr
                          key={item.id}
                          className="border-b border-border/60 last:border-0 hover:bg-surface/60"
                        >
                          <td className="px-3 py-2.5 whitespace-nowrap text-muted-foreground">
                            {item.month}
                          </td>
                          <td className="px-3 py-2.5 font-medium">{item.title}</td>
                          <td className="px-3 py-2.5 text-muted-foreground">{item.category}</td>
                          <td className="px-3 py-2.5">
                            <Chip tone={item.kind === "revenue" ? "positive" : "negative"}>
                              {item.kind === "revenue" ? "Revenue" : "Expense"}
                            </Chip>
                          </td>
                          <td
                            className={cn(
                              "num px-3 py-2.5 text-right font-semibold whitespace-nowrap",
                              item.kind === "revenue" ? "text-positive" : "text-negative",
                            )}
                          >
                            {item.kind === "expense" ? "-" : "+"}
                            {money(item.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </Reveal>
        </div>
      ) : null}

      {/* Outreach Attribution Section */}
      <div className="border-t border-border pt-6">
        <h2 className="mb-3 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
          Outreach Attribution
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Outreach Revenue"
          value={totals.revenue}
          format={(v) => money(v)}
          delta={delta(totals.revenue, previousTotals.revenue)}
          emphasis="primary"
        />
        <KpiCard
          label="Deals closed"
          value={totals.deals}
          delta={delta(totals.deals, previousTotals.deals)}
        />
        <KpiCard
          label="Average deal size"
          value={getAverageDealSize(totals)}
          format={(v) => money(v)}
          delta={delta(getAverageDealSize(totals), getAverageDealSize(previousTotals))}
        />
        <KpiCard
          label="Revenue per message"
          value={getRevenuePerMessage(totals)}
          format={(v) => `$${v.toFixed(2)}`}
          delta={delta(getRevenuePerMessage(totals), getRevenuePerMessage(previousTotals))}
          hint="Outreach efficiency"
        />
        </div>
      </div>

      <Reveal>
        <Panel
          title="Outreach revenue over time"
          description="Closed-won contract value across the selected period."
        >
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 4 }}>
                <defs>
                  <linearGradient id="pulse-revenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={16}
                />
                <YAxis
                  tickFormatter={(v: number) => money(v, { compact: true })}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={64}
                />
                <Tooltip content={<RevenueTooltip />} cursor={{ stroke: "var(--border-strong)" }} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="var(--chart-2)"
                  strokeWidth={1.75}
                  fill="url(#pulse-revenue)"
                  dot={false}
                  animationDuration={520}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </Reveal>

      <Reveal>
        <Panel title="Return by campaign" description="Revenue against campaign cost.">
          <BreakdownTable rows={getCampaignPerformance(facts)} labelHeader="Campaign" showRoi />
        </Panel>
      </Reveal>

      <div className="grid gap-4 xl:grid-cols-2">
        <Reveal>
          <Panel title="Revenue by channel">
            <BreakdownTable rows={getChannelPerformance(facts)} labelHeader="Channel" />
          </Panel>
        </Reveal>
        <Reveal delay={60}>
          <Panel title="Revenue by team member">
            <BreakdownTable rows={getTeamPerformance(facts)} labelHeader="Member" rank />
          </Panel>
        </Reveal>
      </div>
    </div>
  );
}
