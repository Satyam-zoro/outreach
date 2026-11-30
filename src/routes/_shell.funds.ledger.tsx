import { useEffect, useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Landmark, Pencil, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Chip, PageIntro, Panel, Reveal } from "@/components/pulse/primitives";
import {
  POOLS,
  POOL_ORDER,
  createDefaultFundsState,
  formatRupees,
  getTotalBalance,
  loadFundsState,
  syncFundsWithNotion,
  type FundsState,
  type LedgerEntryType,
  type PoolId,
} from "@/lib/pulse/funds";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/funds/ledger")({
  head: () => ({
    meta: [
      { title: "Funds Ledger — PULSE" },
      {
        name: "description",
        content:
          "Transaction ledger and monthly history across Savings Pool, Emergency Fund Pool, Investment Pool, and Memento Mori.",
      },
      { property: "og:title", content: "Funds Ledger — PULSE" },
      {
        property: "og:description",
        content: "Track every deposit, pool withdrawal, and balance update.",
      },
    ],
  }),
  component: FundsLedgerPage,
});

const TYPE_META: Record<
  LedgerEntryType,
  { label: string; tone: "positive" | "negative" | "neutral" }
> = {
  deposit_all: { label: "Added to Pools", tone: "positive" },
  withdraw_all: { label: "Withdrew (All)", tone: "negative" },
  withdraw_pool: { label: "Pool Withdrawal", tone: "negative" },
  set_balance: { label: "Balance Edited", tone: "neutral" },
  reset: { label: "Initialized", tone: "neutral" },
};

function FundsLedgerPage() {
  const [state, setState] = useState<FundsState>(() => createDefaultFundsState());
  const [poolFilter, setPoolFilter] = useState<"all" | PoolId>("all");
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    setState(loadFundsState());

    const onFundsSynced = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as FundsState | undefined;
      if (detail?.balances) setState(detail);
      else setState(loadFundsState());
    };
    window.addEventListener("pulse-funds-synced", onFundsSynced);
    void syncFundsWithNotion().catch(() => {});
    return () => window.removeEventListener("pulse-funds-synced", onFundsSynced);
  }, []);

  const handleSyncNotion = async () => {
    setIsSyncing(true);
    try {
      const res = await syncFundsWithNotion();
      toast.success(
        res.rowCount > 0
          ? `Synced ${res.rowCount} Funds rows from Notion (${formatRupees(res.totalBalance)})`
          : "Connected to Notion Funds DB (no rows in Notion yet)",
      );
    } catch (err: any) {
      toast.error(`Notion Funds Sync Failed: ${err.message || String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const totalBalance = getTotalBalance(state.balances);

  const summary = useMemo(() => {
    let inflows = 0;
    let outflows = 0;
    for (const tx of state.ledger) {
      if (tx.type === "deposit_all") inflows += tx.amount;
      if (tx.type === "withdraw_all" || tx.type === "withdraw_pool") {
        outflows += Math.abs(tx.amount);
      }
    }
    return { inflows, outflows, count: state.ledger.length };
  }, [state.ledger]);

  const filteredLedger = useMemo(() => {
    if (poolFilter === "all") return state.ledger;
    return state.ledger.filter(
      (tx) => tx.targetPool === poolFilter || tx.breakdown[poolFilter] !== 0,
    );
  }, [state.ledger, poolFilter]);

  return (
    <div className="space-y-6">
      <PageIntro
        title="Ledger"
        subtitle="Full history of deposits, pool-specific withdrawals, and balance updates."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-border text-xs"
              onClick={handleSyncNotion}
              disabled={isSyncing}
            >
              <RefreshCw className={cn("size-3.5", isSyncing && "animate-spin")} />
              {isSyncing ? "Syncing..." : "Sync Notion"}
            </Button>
            <Link to="/funds/pools">
              <Button variant="outline" size="sm" className="gap-1.5 border-border text-xs">
                <Landmark className="size-3.5" />
                Back to Pools
              </Button>
            </Link>
          </div>
        }
      />

      {/* Summary strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Reveal>
          <div className="panel p-4">
            <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              Current Total Balance
            </p>
            <p className="stat mt-1 text-2xl font-semibold">{formatRupees(totalBalance)}</p>
          </div>
        </Reveal>
        <Reveal delay={40}>
          <div className="panel p-4">
            <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              Total Added
            </p>
            <p className="stat mt-1 text-2xl font-semibold text-positive">
              {formatRupees(summary.inflows)}
            </p>
          </div>
        </Reveal>
        <Reveal delay={80}>
          <div className="panel p-4">
            <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              Total Withdrawn
            </p>
            <p className="stat mt-1 text-2xl font-semibold text-negative">
              {formatRupees(summary.outflows)}
            </p>
          </div>
        </Reveal>
        <Reveal delay={120}>
          <div className="panel p-4">
            <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
              Transactions
            </p>
            <p className="stat mt-1 text-2xl font-semibold">{summary.count}</p>
          </div>
        </Reveal>
      </div>

      <Reveal>
        <Panel
          title="Transaction History"
          description="Every change from Pools is logged with its exact rupee split."
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPoolFilter("all")}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs transition-colors",
                  poolFilter === "all"
                    ? "border-primary/40 bg-primary-soft text-primary"
                    : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                All
              </button>
              {POOL_ORDER.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPoolFilter(id)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs transition-colors",
                    poolFilter === id
                      ? "border-primary/40 bg-primary-soft text-primary"
                      : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  {POOLS[id].code}
                </button>
              ))}
            </div>
          }
        >
          {filteredLedger.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No transactions recorded for this filter yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {filteredLedger.map((tx) => {
                const meta = TYPE_META[tx.type];
                const isPositive = tx.amount > 0;
                const isNegative = tx.amount < 0;

                return (
                  <li
                    key={tx.id}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Chip tone={meta.tone}>
                          {tx.type === "deposit_all" ? (
                            <ArrowDownLeft className="size-3" />
                          ) : tx.type === "withdraw_all" || tx.type === "withdraw_pool" ? (
                            <ArrowUpRight className="size-3" />
                          ) : tx.type === "set_balance" ? (
                            <Pencil className="size-3" />
                          ) : (
                            <RotateCcw className="size-3" />
                          )}
                          {meta.label}
                        </Chip>
                        {tx.targetPool ? (
                          <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium">
                            {POOLS[tx.targetPool].name}
                          </span>
                        ) : null}
                        <span className="text-xs text-muted-foreground">
                          {new Date(tx.at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm font-medium">{tx.note}</p>
                      {tx.customNote ? (
                        <p className="text-xs text-muted-foreground">Note: {tx.customNote}</p>
                      ) : null}

                      {/* Per-pool split badges */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted-foreground">
                        {POOL_ORDER.map((id) => {
                          const delta = tx.breakdown[id];
                          if (!delta) return null;
                          return (
                            <span
                              key={id}
                              className="num rounded bg-surface px-1.5 py-0.5 text-foreground/80"
                            >
                              {POOLS[id].code}: {delta > 0 ? "+" : ""}
                              {formatRupees(delta)}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="text-left sm:text-right">
                      <p
                        className={cn(
                          "num text-base font-bold",
                          isPositive
                            ? "text-positive"
                            : isNegative
                              ? "text-negative"
                              : "text-foreground",
                        )}
                      >
                        {isPositive ? "+" : ""}
                        {formatRupees(tx.amount)}
                      </p>
                      <p className="num text-xs text-muted-foreground">
                        Balance: {formatRupees(tx.balanceAfter)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </Reveal>
    </div>
  );
}

