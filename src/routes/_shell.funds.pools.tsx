import { useEffect, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Pencil,
  ReceiptText,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PageIntro } from "@/components/pulse/primitives";
import {
  POOLS,
  POOL_ORDER,
  applyDepositAll,
  applySetTotalBalance,
  applyWithdrawAll,
  applyWithdrawPool,
  createDefaultFundsState,
  formatRupees,
  formatRupeesParts,
  getPoolTierInfo,
  getTotalBalance,
  loadFundsState,
  pushEntryToNotion,
  saveFundsState,
  syncFundsWithNotion,
  type FundsState,
  type PoolDefinition,
  type PoolId,
} from "@/lib/pulse/funds";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_shell/funds/pools")({
  head: () => ({
    meta: [
      { title: "Fund Pools — PULSE" },
      {
        name: "description",
        content:
          "Divide your total balance across Savings Pool (45%), Emergency Fund Pool (30%), Investment Pool (15%), and Memento Mori (10%).",
      },
      { property: "og:title", content: "Fund Pools — PULSE" },
      {
        property: "og:description",
        content: "Automatic percentage-based allocation across your four fund pools.",
      },
    ],
  }),
  component: FundPoolsPage,
});

function PoolBox({
  pool,
  amount,
  compact = false,
  onInspect,
  onQuickWithdraw,
}: {
  pool: PoolDefinition;
  amount: number;
  compact?: boolean;
  onInspect: () => void;
  onQuickWithdraw: () => void;
}) {
  const tierInfo = getPoolTierInfo(pool.id, amount);
  const tier = tierInfo.current;
  const { symbol, digits } = formatRupeesParts(amount);

  return (
    <article
      onClick={onInspect}
      className={cn(
        "group flex h-full w-full cursor-pointer flex-col justify-between rounded-2xl transition-all duration-300 select-none",
        compact ? "p-4" : "p-6",
        tier.cardClass,
      )}
    >
      {/* Top header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex shrink-0 items-center justify-center rounded-md font-bold tracking-wider",
              compact ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs",
              tier.pillClass,
            )}
          >
            {pool.code}
          </span>
          <h2
            className={cn(
              "truncate font-semibold tracking-tight",
              compact ? "text-sm" : "text-base",
            )}
          >
            {pool.name}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickWithdraw();
            }}
            title={`Withdraw from ${pool.name}`}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold opacity-80 transition-opacity hover:opacity-100",
              tier.pillClass,
            )}
          >
            <ArrowUpRight className="size-3" />
            {!compact ? <span>Withdraw</span> : null}
          </button>
          <span className={cn("num rounded-md px-2 py-0.5 text-xs font-bold", tier.pillClass)}>
            {pool.percentage}%
          </span>
        </div>
      </div>

      {/* Big fancy bold centered number in between */}
      <div className="flex flex-1 items-center justify-center py-2">
        <p
          className={cn(
            "tabular-nums text-center leading-none font-black tracking-tighter",
            tier.isDarkText
              ? "drop-shadow-[0_2px_0_rgba(255,255,255,0.28)]"
              : "drop-shadow-[0_6px_18px_rgba(0,0,0,0.28)]",
            pool.percentage === 45
              ? "text-5xl sm:text-6xl lg:text-7xl"
              : pool.percentage === 30
                ? "text-4xl sm:text-5xl lg:text-6xl"
                : pool.percentage === 15
                  ? "text-3xl sm:text-4xl lg:text-5xl"
                  : "text-3xl sm:text-4xl",
          )}
        >
          <span className="mr-1 align-top text-[0.52em] font-extrabold opacity-80">{symbol}</span>
          {digits}
        </p>
      </div>

      {/* Bottom next-tier progress bar & hint */}
      <div className="space-y-1.5">
        {pool.id !== "ef" ? (
          <>
            <div className={cn("h-1.5 w-full overflow-hidden rounded-full", tier.barTrackClass)}>
              <div
                className={cn("h-full rounded-full transition-all duration-300", tier.barFillClass)}
                style={{ width: `${tierInfo.progressPct}%` }}
              />
            </div>
            <div
              className={cn(
                "flex items-center justify-between text-[11px] font-medium",
                tier.mutedTextClass,
              )}
            >
              <span>{tier.label} tier</span>
              <span className="num truncate">
                {tierInfo.nextTierLabel
                  ? `${formatRupees(tierInfo.remainingToNext)} to ${tierInfo.nextTierLabel}`
                  : "Max tier reached"}
              </span>
            </div>
          </>
        ) : (
          <div
            className={cn(
              "flex items-center justify-between text-[11px] font-medium",
              tier.mutedTextClass,
            )}
          >
            <span>Emergency reserve</span>
            <span>Always Grey</span>
          </div>
        )}
      </div>
    </article>
  );
}

function FundPoolsPage() {
  const [state, setState] = useState<FundsState>(() => createDefaultFundsState());
  const [hydrated, setHydrated] = useState(false);

  const [modalMode, setModalMode] = useState<"set" | "deposit" | "withdraw" | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<"all" | PoolId>("all");
  const [amountInput, setAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  const [inspectPoolId, setInspectPoolId] = useState<PoolId | null>(null);

  useEffect(() => {
    setState(loadFundsState());
    setHydrated(true);

    const onFundsSynced = (e: Event) => {
      const detail = (e as CustomEvent)?.detail as FundsState | undefined;
      if (detail?.balances) setState(detail);
      else setState(loadFundsState());
    };
    window.addEventListener("pulse-funds-synced", onFundsSynced);
    void syncFundsWithNotion().catch(() => {});
    return () => window.removeEventListener("pulse-funds-synced", onFundsSynced);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveFundsState(state);
  }, [state, hydrated]);

  const totalBalance = getTotalBalance(state.balances);

  const openModal = (mode: "set" | "deposit" | "withdraw", target: "all" | PoolId = "all") => {
    setModalMode(mode);
    setWithdrawTarget(target);
    setAmountInput(mode === "set" ? String(totalBalance) : "");
    setNoteInput("");
  };

  const handleConfirm = () => {
    const num = parseFloat(amountInput);
    if (isNaN(num) || num < 0 || (modalMode !== "set" && num === 0)) {
      toast.error("Please enter a valid amount");
      return;
    }

    if (modalMode === "set") {
      const next = applySetTotalBalance(state, num, noteInput);
      setState(next);
      if (next.ledger[0]) pushEntryToNotion(next.ledger[0]);
      toast.success(`Total balance set to ${formatRupees(num)}`);
    } else if (modalMode === "deposit") {
      const next = applyDepositAll(state, num, noteInput);
      setState(next);
      if (next.ledger[0]) pushEntryToNotion(next.ledger[0]);
      toast.success(`Added ${formatRupees(num)} across all pools`);
    } else if (modalMode === "withdraw") {
      if (withdrawTarget === "all") {
        const next = applyWithdrawAll(state, num, noteInput);
        setState(next);
        if (next.ledger[0]) pushEntryToNotion(next.ledger[0]);
        toast.success(`Withdrew ${formatRupees(num)} proportionally from all pools`);
      } else {
        const available = state.balances[withdrawTarget];
        if (num > available) {
          toast.error(
            `Only ${formatRupees(available)} available in ${POOLS[withdrawTarget].name}`,
          );
          return;
        }
        const next = applyWithdrawPool(state, withdrawTarget, num, noteInput);
        setState(next);
        if (next.ledger[0]) pushEntryToNotion(next.ledger[0]);
        toast.success(
          `Withdrew ${formatRupees(num)} from ${POOLS[withdrawTarget].name} (other pools untouched)`,
        );
      }
    }
    setModalMode(null);
  };

  const inspectedPool = inspectPoolId ? POOLS[inspectPoolId] : null;
  const inspectedBalance = inspectPoolId ? state.balances[inspectPoolId] : 0;
  const inspectedTierInfo = inspectPoolId ? getPoolTierInfo(inspectPoolId, inspectedBalance) : null;

  return (
    <div className="space-y-5">
      <PageIntro
        title="Pools"
        subtitle="Total balance divided across Savings (45%), Emergency (30%), Investment (15%), and Memento Mori (10%). Click any pool for its tier roadmap."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">Total Balance: </span>
              <span className="num font-semibold text-foreground">
                {formatRupees(totalBalance)}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-border bg-surface text-xs"
              onClick={() => openModal("set")}
            >
              <Pencil className="size-3.5" />
              Edit
            </Button>
            <Button size="sm" className="gap-1.5 text-xs" onClick={() => openModal("deposit")}>
              <ArrowDownLeft className="size-3.5" />
              Add
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-border bg-surface text-xs"
              onClick={() => openModal("withdraw", "all")}
            >
              <ArrowUpRight className="size-3.5" />
              Withdraw
            </Button>
            <Link to="/funds/ledger">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-border bg-surface text-xs"
              >
                <ReceiptText className="size-3.5" />
                Ledger
              </Button>
            </Link>
          </div>
        }
      />

      {/* Exact proportional treemap filling a single rectangle */}
      <div className="flex flex-col gap-3 md:h-[500px] md:flex-row">
        <div className="md:h-full md:w-[45%]">
          <PoolBox
            pool={POOLS.sp}
            amount={state.balances.sp}
            onInspect={() => setInspectPoolId("sp")}
            onQuickWithdraw={() => openModal("withdraw", "sp")}
          />
        </div>

        <div className="flex flex-col gap-3 md:h-full md:w-[55%]">
          <div className="md:h-[54.5%]">
            <PoolBox
              pool={POOLS.ef}
              amount={state.balances.ef}
              onInspect={() => setInspectPoolId("ef")}
              onQuickWithdraw={() => openModal("withdraw", "ef")}
            />
          </div>

          <div className="flex flex-col gap-3 sm:flex-row md:h-[45.5%]">
            <div className="sm:w-[60%] md:h-full">
              <PoolBox
                pool={POOLS.ip}
                amount={state.balances.ip}
                compact
                onInspect={() => setInspectPoolId("ip")}
                onQuickWithdraw={() => openModal("withdraw", "ip")}
              />
            </div>
            <div className="sm:w-[40%] md:h-full">
              <PoolBox
                pool={POOLS.mm}
                amount={state.balances.mm}
                compact
                onInspect={() => setInspectPoolId("mm")}
                onQuickWithdraw={() => openModal("withdraw", "mm")}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Deposit / Withdraw / Set Balance Modal */}
      <Dialog open={modalMode !== null} onOpenChange={(open) => !open && setModalMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {modalMode === "set"
                ? "Edit Total Balance"
                : modalMode === "deposit"
                  ? "Add Funds to Pools"
                  : withdrawTarget === "all"
                    ? "Withdraw from All Pools"
                    : `Withdraw from ${POOLS[withdrawTarget].name}`}
            </DialogTitle>
            <DialogDescription>
              {modalMode === "withdraw" && withdrawTarget !== "all"
                ? `Only ${POOLS[withdrawTarget].name} (available: ${formatRupees(state.balances[withdrawTarget])}) will be deducted. Other pools remain untouched.`
                : "Allocates across pools using the 45% / 30% / 15% / 10% split and logs to the Ledger."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {modalMode === "withdraw" ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground">Withdraw From</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWithdrawTarget("all")}
                    className={cn(
                      "rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                      withdrawTarget === "all"
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    All Pools (45/30/15/10)
                  </button>
                  {POOL_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setWithdrawTarget(id)}
                      className={cn(
                        "rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors",
                        withdrawTarget === id
                          ? "border-primary bg-primary/10 font-medium text-primary"
                          : "border-border bg-surface text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {POOLS[id].code} · {formatRupees(state.balances[id])}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                {modalMode === "set" ? "Total Balance (₹)" : "Amount (₹)"}
              </label>
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 50000"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleConfirm();
                }}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Note (optional, saved in Ledger)
              </label>
              <Input
                type="text"
                placeholder={
                  modalMode === "deposit"
                    ? "e.g. Brand deal payout"
                    : modalMode === "withdraw"
                      ? "e.g. Equipment / Trip / Expense"
                      : "e.g. Balance adjustment"
                }
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleConfirm();
                }}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setModalMode(null)}>
              Cancel
            </Button>
            <Button onClick={handleConfirm}>
              {modalMode === "set"
                ? "Save Balance"
                : modalMode === "deposit"
                  ? "Add Funds"
                  : "Withdraw"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pool Tier Roadmap & Quick Withdraw Modal */}
      <Dialog open={!!inspectedPool} onOpenChange={(open) => !open && setInspectPoolId(null)}>
        <DialogContent className="sm:max-w-md">
          {inspectedPool && inspectedTierInfo ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <span>{inspectedPool.name}</span>
                  <span className="num rounded bg-surface px-2 py-0.5 text-xs text-muted-foreground">
                    {inspectedPool.percentage}% split
                  </span>
                </DialogTitle>
                <DialogDescription>
                  Current balance:{" "}
                  <strong className="num text-foreground">{formatRupees(inspectedBalance)}</strong>
                  {inspectedTierInfo.nextTierLabel
                    ? ` · ${formatRupees(inspectedTierInfo.remainingToNext)} away from ${inspectedTierInfo.nextTierLabel}`
                    : ""}
                </DialogDescription>
              </DialogHeader>

              {inspectedTierInfo.ladder.length > 0 ? (
                <div className="space-y-2 py-2">
                  <p className="text-xs font-medium text-muted-foreground">Color Tier Roadmap</p>
                  <ul className="divide-y divide-border rounded-lg border border-border">
                    {inspectedTierInfo.ladder.map((step) => (
                      <li
                        key={step.label}
                        className={cn(
                          "flex items-center justify-between px-3 py-2 text-xs",
                          step.active && "bg-primary/10 font-semibold text-primary",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          {step.reached ? (
                            <Check className="size-3.5 text-positive" />
                          ) : (
                            <span className="size-3.5 rounded-full border border-border" />
                          )}
                          <span>{step.label}</span>
                          {step.active ? (
                            <span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px]">
                              Current
                            </span>
                          ) : null}
                        </span>
                        <span className="num text-muted-foreground">
                          {formatRupees(step.threshold)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="py-2 text-xs text-muted-foreground">
                  Emergency Fund Pool is always kept in Grey as your core liquid safety reserve.
                </p>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setInspectPoolId(null)}>
                  Close
                </Button>
                <Button
                  onClick={() => {
                    const id = inspectedPool.id;
                    setInspectPoolId(null);
                    openModal("withdraw", id);
                  }}
                >
                  <ArrowUpRight className="mr-1.5 size-3.5" />
                  Withdraw from {inspectedPool.code}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
