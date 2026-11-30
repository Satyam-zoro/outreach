import {
  createFundsLedgerNotionPage,
  fetchFundsLedgerFromNotion,
  type NotionConfig,
} from "./notion";

export type PoolId = "sp" | "ef" | "ip" | "mm";

export type TierColor = "grey" | "green" | "teal" | "gold" | "red" | "purple" | "rainbow";

export interface TierStyle {
  label: string;
  cardClass: string;
  pillClass: string;
  mutedTextClass: string;
  barTrackClass: string;
  barFillClass: string;
  isDarkText: boolean;
}

export interface TierThreshold {
  maxExclusive?: number; // amount <= maxExclusive belongs to this tier (if undefined, it's the top tier)
  minInclusive?: number;
  tier: TierColor;
  targetLabel: string;
}

export interface PoolTierInfo {
  current: TierStyle;
  nextTierLabel: string | null;
  nextThreshold: number | null;
  remainingToNext: number;
  progressPct: number;
  ladder: { label: string; threshold: number; reached: boolean; active: boolean }[];
}

export interface PoolDefinition {
  id: PoolId;
  code: string;
  name: string;
  percentage: number;
}

export type PoolBalances = Record<PoolId, number>;

export type LedgerEntryType =
  | "deposit_all"
  | "withdraw_all"
  | "withdraw_pool"
  | "set_balance"
  | "reset";

export interface LedgerEntry {
  id: string;
  at: string; // ISO timestamp
  type: LedgerEntryType;
  amount: number; // positive for inflow, negative for outflow, or delta
  note: string;
  customNote?: string;
  targetPool?: PoolId; // set when type === "withdraw_pool"
  breakdown: PoolBalances; // delta per pool
  balanceAfter: number; // total balance after transaction
}

export interface FundsState {
  balances: PoolBalances;
  ledger: LedgerEntry[];
}

export const STORAGE_KEY_FUNDS = "pulse_funds_state_v1";
const LEGACY_TOTAL_KEY = "pulse_fund_pools_total_v1";
export const DEFAULT_TOTAL_BALANCE = 0;

export const POOLS: Record<PoolId, PoolDefinition> = {
  sp: { id: "sp", code: "SP", name: "Savings Pool", percentage: 45 },
  ef: { id: "ef", code: "EF", name: "Emergency Fund Pool", percentage: 30 },
  ip: { id: "ip", code: "IP", name: "Investment Pool", percentage: 15 },
  mm: { id: "mm", code: "MM", name: "Memento Mori", percentage: 10 },
};

export const POOL_ORDER: PoolId[] = ["sp", "ef", "ip", "mm"];

export const TIER_STYLES: Record<TierColor, TierStyle> = {
  grey: {
    label: "Grey",
    cardClass: "bg-zinc-600 text-white hover:brightness-105",
    pillClass: "bg-white/20 text-white",
    mutedTextClass: "text-white/75",
    barTrackClass: "bg-white/20",
    barFillClass: "bg-white",
    isDarkText: false,
  },
  green: {
    label: "Green",
    cardClass: "bg-lime-400 text-zinc-950 hover:brightness-95",
    pillClass: "bg-zinc-950/15 text-zinc-950",
    mutedTextClass: "text-zinc-950/70",
    barTrackClass: "bg-zinc-950/15",
    barFillClass: "bg-zinc-950",
    isDarkText: true,
  },
  teal: {
    label: "Teal",
    cardClass: "bg-teal-400 text-zinc-950 hover:brightness-95",
    pillClass: "bg-zinc-950/15 text-zinc-950",
    mutedTextClass: "text-zinc-950/70",
    barTrackClass: "bg-zinc-950/15",
    barFillClass: "bg-zinc-950",
    isDarkText: true,
  },
  gold: {
    label: "Gold",
    cardClass: "bg-amber-400 text-zinc-950 hover:brightness-95",
    pillClass: "bg-zinc-950/15 text-zinc-950",
    mutedTextClass: "text-zinc-950/75",
    barTrackClass: "bg-zinc-950/15",
    barFillClass: "bg-zinc-950",
    isDarkText: true,
  },
  red: {
    label: "Red",
    cardClass: "bg-rose-600 text-white hover:brightness-105",
    pillClass: "bg-white/20 text-white",
    mutedTextClass: "text-white/80",
    barTrackClass: "bg-white/20",
    barFillClass: "bg-white",
    isDarkText: false,
  },
  purple: {
    label: "Purple",
    cardClass: "bg-violet-600 text-white hover:brightness-105",
    pillClass: "bg-white/20 text-white",
    mutedTextClass: "text-white/80",
    barTrackClass: "bg-white/20",
    barFillClass: "bg-white",
    isDarkText: false,
  },
  rainbow: {
    label: "Rainbow",
    cardClass:
      "bg-gradient-to-br from-rose-500 via-amber-400 via-emerald-400 via-sky-500 to-violet-600 text-white hover:brightness-105",
    pillClass: "bg-black/25 text-white",
    mutedTextClass: "text-white/90",
    barTrackClass: "bg-black/25",
    barFillClass: "bg-white",
    isDarkText: false,
  },
};

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatRupees(value: number): string {
  return inrFormatter.format(Math.round(value));
}

export function formatRupeesParts(value: number): { symbol: string; digits: string } {
  const abs = Math.abs(Math.round(value));
  const formatted = inrFormatter.format(abs);
  return {
    symbol: value < 0 ? "-₹" : "₹",
    digits: formatted.replace(/^₹\s*/, ""),
  };
}

interface TierStep {
  tier: TierColor;
  threshold: number; // upper bound for Grey..Red, or entry point for Purple/Rainbow
}

const SP_STEPS: TierStep[] = [
  { tier: "grey", threshold: 150000 },
  { tier: "green", threshold: 350000 },
  { tier: "teal", threshold: 700000 },
  { tier: "gold", threshold: 850000 },
  { tier: "red", threshold: 1200000 },
  { tier: "purple", threshold: 1600000 },
];

const IP_STEPS: TierStep[] = [
  { tier: "grey", threshold: 25000 },
  { tier: "green", threshold: 60000 },
  { tier: "teal", threshold: 120000 },
  { tier: "gold", threshold: 240000 },
  { tier: "red", threshold: 320000 },
  { tier: "purple", threshold: 500000 },
];

const MM_STEPS: TierStep[] = [
  { tier: "grey", threshold: 10000 },
  { tier: "green", threshold: 20000 },
  { tier: "teal", threshold: 35000 },
  { tier: "gold", threshold: 60000 },
  { tier: "red", threshold: 100000 },
  { tier: "purple", threshold: 160000 },
  { tier: "rainbow", threshold: 220000 },
];

export function getPoolTierInfo(poolId: PoolId, amount: number): PoolTierInfo {
  if (poolId === "ef") {
    return {
      current: TIER_STYLES.grey,
      nextTierLabel: null,
      nextThreshold: null,
      remainingToNext: 0,
      progressPct: 100,
      ladder: [],
    };
  }

  const steps = poolId === "sp" ? SP_STEPS : poolId === "ip" ? IP_STEPS : MM_STEPS;

  // Determine active tier index
  let activeIdx = 0;
  if (poolId === "mm") {
    if (amount <= 10000) activeIdx = 0;
    else if (amount <= 20000) activeIdx = 1;
    else if (amount <= 35000) activeIdx = 2;
    else if (amount <= 60000) activeIdx = 3;
    else if (amount <= 100000) activeIdx = 4;
    else if (amount < 220000) activeIdx = 5;
    else activeIdx = 6;
  } else {
    // SP and IP: 0..4 are <= threshold, 5 (Purple) is > steps[4].threshold
    activeIdx = steps.length - 1;
    for (let i = 0; i < steps.length - 1; i++) {
      if (amount <= steps[i]!.threshold) {
        activeIdx = i;
        break;
      }
    }
  }

  const currentStep = steps[activeIdx]!;
  const current = TIER_STYLES[currentStep.tier];

  // Next tier calculation:
  // For Grey (idx 0), user enters Green above steps[0].threshold (or reaches Green's milestone at steps[1].threshold).
  // Showing the next tier's threshold target makes the progress bar super clear:
  // If we're in tier i and there is a tier i+1:
  //   - For i < steps.length - 1:
  //     the next tier is steps[i + 1], and to enter it you pass steps[i].threshold + 1 (or for MM Rainbow, >= 2,20,000).
  //     We display progress toward the next tier's unlock threshold!
  let nextTierLabel: string | null = null;
  let nextThreshold: number | null = null;
  let remainingToNext = 0;
  let progressPct = 100;

  if (activeIdx < steps.length - 1) {
    const nextStep = steps[activeIdx + 1]!;
    nextTierLabel = TIER_STYLES[nextStep.tier].label;

    // For MM Rainbow (last step), unlock is >= 220000; for others, unlock is > currentStep.threshold (or nextStep.threshold as milestone)
    const unlockAt =
      poolId === "mm" && nextStep.tier === "rainbow"
        ? nextStep.threshold
        : currentStep.threshold + 1;
    const prevFloor = activeIdx === 0 ? 0 : steps[activeIdx - 1]!.threshold;

    nextThreshold =
      poolId === "mm" && nextStep.tier === "rainbow" ? nextStep.threshold : currentStep.threshold;
    remainingToNext = Math.max(0, unlockAt - amount);

    const span = Math.max(1, unlockAt - prevFloor);
    progressPct = Math.min(100, Math.max(4, Math.round(((amount - prevFloor) / span) * 100)));
  }

  const ladder = steps.map((s, idx) => ({
    label: TIER_STYLES[s.tier].label,
    threshold: s.threshold,
    reached: idx <= activeIdx,
    active: idx === activeIdx,
  }));

  return {
    current,
    nextTierLabel,
    nextThreshold,
    remainingToNext,
    progressPct,
    ladder,
  };
}

export function splitTotalToBalances(total: number): PoolBalances {
  const sp = Math.round((total * 45) / 100);
  const ef = Math.round((total * 30) / 100);
  const ip = Math.round((total * 15) / 100);
  const mm = Math.max(0, Math.round(total) - sp - ef - ip);
  return { sp, ef, ip, mm };
}

export function getTotalBalance(balances: PoolBalances): number {
  return balances.sp + balances.ef + balances.ip + balances.mm;
}

export function createDefaultFundsState(): FundsState {
  return {
    balances: { sp: 0, ef: 0, ip: 0, mm: 0 },
    ledger: [],
  };
}

export function loadFundsState(): FundsState {
  if (typeof window === "undefined") return createDefaultFundsState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_FUNDS);
    if (raw) {
      const parsed = JSON.parse(raw) as FundsState;
      if (parsed?.balances && Array.isArray(parsed?.ledger)) {
        return parsed;
      }
    }
    // Migrate legacy total if present
    const legacyRaw = localStorage.getItem(LEGACY_TOTAL_KEY);
    if (legacyRaw) {
      const legacyTotal = parseFloat(legacyRaw);
      if (!isNaN(legacyTotal) && legacyTotal >= 0) {
        const balances = splitTotalToBalances(legacyTotal);
        return {
          balances,
          ledger: [
            {
              id: "migrated_init",
              at: new Date().toISOString(),
              type: "set_balance",
              amount: legacyTotal,
              note: "Initial pool balance",
              breakdown: balances,
              balanceAfter: getTotalBalance(balances),
            },
          ],
        };
      }
    }
  } catch {}
  return createDefaultFundsState();
}

export function saveFundsState(state: FundsState): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY_FUNDS, JSON.stringify(state));
}

const LEDGER_TYPE_LABELS: Record<LedgerEntryType, string> = {
  deposit_all: "Added to Pools",
  withdraw_all: "Withdrew (All)",
  withdraw_pool: "Pool Withdrawal",
  set_balance: "Balance Edited",
  reset: "Initialized",
};

export function pushEntryToNotion(entry: LedgerEntry) {
  const targetPoolLabel = entry.targetPool ? POOLS[entry.targetPool].name : "All Pools";
  void createFundsLedgerNotionPage({
    entryId: entry.id,
    note: entry.note,
    ...(entry.customNote ? { customNote: entry.customNote } : {}),
    typeLabel: LEDGER_TYPE_LABELS[entry.type],
    amount: entry.amount,
    targetPoolLabel,
    sp: entry.breakdown.sp,
    ef: entry.breakdown.ef,
    ip: entry.breakdown.ip,
    mm: entry.breakdown.mm,
    balanceAfter: entry.balanceAfter,
    at: entry.at,
  });
}

export function applyDepositAll(state: FundsState, amount: number, note: string): FundsState {
  const delta = splitTotalToBalances(amount);
  const nextBalances: PoolBalances = {
    sp: state.balances.sp + delta.sp,
    ef: state.balances.ef + delta.ef,
    ip: state.balances.ip + delta.ip,
    mm: state.balances.mm + delta.mm,
  };
  const customNote = note.trim();
  const displayNote = `Added ${formatRupees(amount)} to All Pools`;
  const entry: LedgerEntry = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    type: "deposit_all",
    amount,
    note: displayNote,
    ...(customNote ? { customNote } : {}),
    breakdown: delta,
    balanceAfter: getTotalBalance(nextBalances),
  };
  return {
    balances: nextBalances,
    ledger: [entry, ...state.ledger],
  };
}

export function applyWithdrawAll(state: FundsState, amount: number, note: string): FundsState {
  const rawDelta = splitTotalToBalances(amount);
  const nextBalances: PoolBalances = {
    sp: Math.max(0, state.balances.sp - rawDelta.sp),
    ef: Math.max(0, state.balances.ef - rawDelta.ef),
    ip: Math.max(0, state.balances.ip - rawDelta.ip),
    mm: Math.max(0, state.balances.mm - rawDelta.mm),
  };
  const actualDelta: PoolBalances = {
    sp: nextBalances.sp - state.balances.sp,
    ef: nextBalances.ef - state.balances.ef,
    ip: nextBalances.ip - state.balances.ip,
    mm: nextBalances.mm - state.balances.mm,
  };
  const totalOut = Math.abs(
    actualDelta.sp + actualDelta.ef + actualDelta.ip + actualDelta.mm,
  );
  const customNote = note.trim();
  const displayNote = `Withdrew ${formatRupees(totalOut)} from All Pools`;
  const entry: LedgerEntry = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    type: "withdraw_all",
    amount: -totalOut,
    note: displayNote,
    ...(customNote ? { customNote } : {}),
    breakdown: actualDelta,
    balanceAfter: getTotalBalance(nextBalances),
  };
  return {
    balances: nextBalances,
    ledger: [entry, ...state.ledger],
  };
}

export function applyWithdrawPool(
  state: FundsState,
  poolId: PoolId,
  amount: number,
  note: string,
): FundsState {
  const prevPoolVal = state.balances[poolId];
  const deducted = Math.min(prevPoolVal, amount);
  const nextBalances: PoolBalances = {
    ...state.balances,
    [poolId]: Math.max(0, prevPoolVal - deducted),
  };
  const breakdown: PoolBalances = {
    sp: poolId === "sp" ? -deducted : 0,
    ef: poolId === "ef" ? -deducted : 0,
    ip: poolId === "ip" ? -deducted : 0,
    mm: poolId === "mm" ? -deducted : 0,
  };
  const customNote = note.trim();
  const displayNote = `Withdrew ${formatRupees(deducted)} from ${POOLS[poolId].name}`;
  const entry: LedgerEntry = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    type: "withdraw_pool",
    amount: -deducted,
    note: displayNote,
    ...(customNote ? { customNote } : {}),
    targetPool: poolId,
    breakdown,
    balanceAfter: getTotalBalance(nextBalances),
  };
  return {
    balances: nextBalances,
    ledger: [entry, ...state.ledger],
  };
}

export function applySetTotalBalance(state: FundsState, newTotal: number, note: string): FundsState {
  const nextBalances = splitTotalToBalances(newTotal);
  const prevTotal = getTotalBalance(state.balances);
  const breakdown: PoolBalances = {
    sp: nextBalances.sp - state.balances.sp,
    ef: nextBalances.ef - state.balances.ef,
    ip: nextBalances.ip - state.balances.ip,
    mm: nextBalances.mm - state.balances.mm,
  };
  const customNote = note.trim();
  const displayNote = `Set Total Balance to ${formatRupees(newTotal)}`;
  const entry: LedgerEntry = {
    id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    type: "set_balance",
    amount: getTotalBalance(nextBalances) - prevTotal,
    note: displayNote,
    ...(customNote ? { customNote } : {}),
    breakdown,
    balanceAfter: getTotalBalance(nextBalances),
  };
  return {
    balances: nextBalances,
    ledger: [entry, ...state.ledger],
  };
}

function mapTypeLabelToType(label: string): LedgerEntryType {
  const l = label.toLowerCase();
  if (l.includes("pool withdrawal")) return "withdraw_pool";
  if (l.includes("withdrew") || l.includes("withdraw")) return "withdraw_all";
  if (l.includes("edited") || l.includes("set")) return "set_balance";
  if (l.includes("init") || l.includes("reset")) return "reset";
  return "deposit_all";
}

function mapTargetPoolLabel(label: string): PoolId | undefined {
  const l = label.toLowerCase();
  if (l.includes("savings") || l === "sp") return "sp";
  if (l.includes("emergency") || l === "ef") return "ef";
  if (l.includes("investment") || l === "ip") return "ip";
  if (l.includes("memento") || l === "mm") return "mm";
  return undefined;
}

/**
 * Pulls Funds & Ledger rows from Notion, updates local state if Notion has rows,
 * and broadcasts "pulse-funds-synced".
 */
export async function syncFundsWithNotion(
  customConfig?: NotionConfig,
): Promise<{ rowCount: number; totalBalance: number }> {
  const rows = await fetchFundsLedgerFromNotion(customConfig);
  if (rows.length === 0) {
    const emptyState: FundsState = {
      balances: { sp: 0, ef: 0, ip: 0, mm: 0 },
      ledger: [],
    };
    saveFundsState(emptyState);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pulse-funds-synced", { detail: emptyState }));
    }
    return { rowCount: 0, totalBalance: 0 };
  }

  // Sort chronologically (oldest first) to compute running balances accurately
  const chronological = [...rows].sort(
    (a, b) => new Date(a.date || a.createdTime).getTime() - new Date(b.date || b.createdTime).getTime(),
  );

  const running: PoolBalances = { sp: 0, ef: 0, ip: 0, mm: 0 };
  const entriesDesc: LedgerEntry[] = [];

  for (const row of chronological) {
    const type = mapTypeLabelToType(row.typeLabel);
    const targetPool = mapTargetPoolLabel(row.targetPoolLabel);

    let breakdown: PoolBalances = {
      sp: row.sp,
      ef: row.ef,
      ip: row.ip,
      mm: row.mm,
    };

    const hasExplicitBreakdown =
      breakdown.sp !== 0 || breakdown.ef !== 0 || breakdown.ip !== 0 || breakdown.mm !== 0;

    if (!hasExplicitBreakdown && row.amount !== 0) {
      if (type === "withdraw_pool" && targetPool) {
        const out = -Math.abs(row.amount);
        breakdown = {
          sp: targetPool === "sp" ? out : 0,
          ef: targetPool === "ef" ? out : 0,
          ip: targetPool === "ip" ? out : 0,
          mm: targetPool === "mm" ? out : 0,
        };
      } else if (type === "withdraw_all") {
        const split = splitTotalToBalances(Math.abs(row.amount));
        breakdown = { sp: -split.sp, ef: -split.ef, ip: -split.ip, mm: -split.mm };
      } else {
        breakdown = splitTotalToBalances(row.amount);
      }
    }

    running.sp = Math.max(0, running.sp + breakdown.sp);
    running.ef = Math.max(0, running.ef + breakdown.ef);
    running.ip = Math.max(0, running.ip + breakdown.ip);
    running.mm = Math.max(0, running.mm + breakdown.mm);

    const balanceAfter =
      row.balanceAfter !== null && !isNaN(row.balanceAfter)
        ? row.balanceAfter
        : getTotalBalance(running);

    entriesDesc.unshift({
      id: row.entryId || row.id,
      at: row.date || row.createdTime,
      type,
      amount: row.amount,
      note: row.note,
      ...(row.customNote ? { customNote: row.customNote } : {}),
      ...(targetPool ? { targetPool } : {}),
      breakdown,
      balanceAfter,
    });
  }

  const nextState: FundsState = {
    balances: running,
    ledger: entriesDesc,
  };

  saveFundsState(nextState);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("pulse-funds-synced", { detail: nextState }));
  }

  return { rowCount: entriesDesc.length, totalBalance: getTotalBalance(running) };
}

