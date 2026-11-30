import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Layers,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Table as TableIcon,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  OUTREACH_STAGES,
  toCsv,
  useCreatorSheet,
  type CellValue,
  type ColumnKind,
  type SheetColumn,
  type SheetKind,
} from "@/lib/pulse/creator-sheet";
import { setCustomLeads } from "@/lib/pulse/data";
import {
  getStoredNotionConfig,
  getStoredNotionLeads,
  syncNotionDatabases,
} from "@/lib/pulse/notion";
import { cn } from "@/lib/utils";

const stageTone: Record<string, string> = {
  "Not contacted": "bg-muted text-muted-foreground border-border",
  "DM sent": "bg-primary/10 text-primary border-primary/20",
  Replied: "bg-blue-500/10 text-blue-500 border-blue-500/20",
  "In talks": "bg-amber-500/10 text-amber-500 border-amber-500/20",
  Closed: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
  Passed: "bg-rose-500/10 text-rose-500 border-rose-500/20",
};

function getSocialUrl(handle: string, platform?: string): string {
  const clean = String(handle || "")
    .trim()
    .replace(/^@+/, "");
  if (!clean) return "";
  const p = (platform || "").toLowerCase();
  if (p.includes("youtube")) return `https://youtube.com/@${clean}`;
  if (p.includes("tiktok")) return `https://tiktok.com/@${clean}`;
  if (p.includes("twitter") || p.includes("x")) return `https://x.com/${clean}`;
  return `https://instagram.com/${clean}`;
}

function StatTile({
  label,
  value,
  hint,
  active,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={cn(
        "panel px-4 py-3 transition-all duration-150 select-none",
        onClick && "cursor-pointer hover:border-primary/40 hover:bg-accent/40 active:scale-[0.99]",
        active && "border-primary bg-primary/5 shadow-xs ring-1 ring-primary/30",
      )}
    >
      <p className="text-[11px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="stat mt-1 text-xl">{value}</p>
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ColumnMenu({
  col,
  onRename,
  onDelete,
  onMove,
}: {
  col: SheetColumn;
  onRename: (label: string) => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex w-full items-center justify-between gap-1 rounded px-1 py-0.5 text-left hover:bg-accent focus:outline-none">
        <span className="truncate">{col.label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuLabel className="text-[11px] text-muted-foreground">
          Edit column
        </DropdownMenuLabel>
        <div className="px-2 pb-2">
          <Input
            defaultValue={col.label}
            onBlur={(e) => onRename(e.target.value.trim() || col.label)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className="h-8 text-xs"
          />
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onMove(-1)}>
          <ChevronLeft className="size-3.5 mr-1.5" /> Move left
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onMove(1)}>
          <ChevronRight className="size-3.5 mr-1.5" /> Move right
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
          <Trash2 className="size-3.5 mr-1.5" /> Delete column
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Cell({
  col,
  value,
  platform,
  onChange,
  rowId,
  isLastRow,
  onEnter,
}: {
  col: SheetColumn;
  value: CellValue | undefined;
  platform?: string;
  onChange: (v: CellValue) => void;
  rowId?: string;
  isLastRow?: boolean;
  onEnter?: () => void;
}) {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (isLastRow && onEnter) {
        e.preventDefault();
        onEnter();
      }
    } else if (e.key === "ArrowDown") {
      const allSameCol = Array.from(
        document.querySelectorAll<HTMLInputElement>(`input[data-col-id="${col.id}"]`),
      );
      const idx = allSameCol.findIndex((el) => el.getAttribute("data-row-id") === rowId);
      if (idx !== -1 && idx < allSameCol.length - 1) {
        e.preventDefault();
        allSameCol[idx + 1]?.focus();
      }
    } else if (e.key === "ArrowUp") {
      const allSameCol = Array.from(
        document.querySelectorAll<HTMLInputElement>(`input[data-col-id="${col.id}"]`),
      );
      const idx = allSameCol.findIndex((el) => el.getAttribute("data-row-id") === rowId);
      if (idx > 0) {
        e.preventDefault();
        allSameCol[idx - 1]?.focus();
      }
    }
  };

  if (col.kind === "check") {
    return (
      <label className="flex h-full items-center justify-center cursor-pointer">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
          data-row-id={rowId}
          data-col-id={col.id}
          className="size-4 rounded border-border accent-primary focus:ring-1 focus:ring-primary focus:outline-none cursor-pointer"
        />
      </label>
    );
  }

  if (col.kind === "select") {
    return (
      <select
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        data-row-id={rowId}
        data-col-id={col.id}
        className={cn(
          "h-7 w-full rounded border border-transparent bg-transparent px-1.5 text-xs focus:border-border focus:bg-background focus:outline-none cursor-pointer",
          col.id === "stage" && stageTone[String(value ?? "")] && "font-medium",
        )}
      >
        {(col.options || []).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  if (col.kind === "date") {
    return (
      <input
        type="date"
        value={String(value ?? "")}
        onChange={(e) => onChange(e.target.value)}
        data-row-id={rowId}
        data-col-id={col.id}
        onKeyDown={handleKeyDown}
        className="h-7 w-full rounded border border-transparent bg-transparent px-1.5 text-xs text-muted-foreground focus:border-border focus:bg-background focus:text-foreground focus:outline-none"
      />
    );
  }

  if (col.kind === "number") {
    return (
      <input
        type="number"
        value={value === undefined || value === null ? "" : Number(value)}
        onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))}
        data-row-id={rowId}
        data-col-id={col.id}
        onKeyDown={handleKeyDown}
        className="num h-7 w-full rounded border border-transparent bg-transparent px-1.5 text-xs text-right focus:border-border focus:bg-background focus:outline-none"
      />
    );
  }

  // Handle column with 1-click social linkout
  if (col.id === "handle") {
    const handleStr = String(value ?? "");
    const socialUrl = getSocialUrl(handleStr, platform);

    return (
      <div className="relative flex items-center group/handle">
        <input
          type="text"
          value={handleStr}
          onChange={(e) => onChange(e.target.value)}
          data-row-id={rowId}
          data-col-id={col.id}
          onKeyDown={handleKeyDown}
          placeholder="@handle"
          className="h-7 w-full rounded border border-transparent bg-transparent px-1.5 pr-6 text-xs focus:border-border focus:bg-background focus:outline-none text-foreground"
        />
        {handleStr && handleStr !== "@newcreator" ? (
          <a
            href={socialUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open profile in new tab (${socialUrl})`}
            className="absolute right-1 text-muted-foreground hover:text-primary opacity-0 group-hover/handle:opacity-100 transition-opacity p-0.5 rounded hover:bg-accent"
          >
            <ExternalLink className="size-3" />
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <input
      type="text"
      value={String(value ?? "")}
      onChange={(e) => onChange(e.target.value)}
      data-row-id={rowId}
      data-col-id={col.id}
      onKeyDown={handleKeyDown}
      className="h-7 w-full rounded border border-transparent bg-transparent px-1.5 text-xs focus:border-border focus:bg-background focus:outline-none"
    />
  );
}

function AddColumnButton({
  onAdd,
}: {
  onAdd: (label: string, kind: ColumnKind, options?: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<ColumnKind>("text");
  const [options, setOptions] = useState("");

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1 text-xs">
          <Plus className="size-3.5" /> Column
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 space-y-2 p-3">
        <DropdownMenuLabel className="p-0 text-xs font-semibold">Add new column</DropdownMenuLabel>
        <div>
          <label className="text-[10px] text-muted-foreground">Column title</label>
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Rate card, Region…"
            className="mt-0.5 h-8 text-xs"
          />
        </div>
        <div>
          <label className="text-[10px] text-muted-foreground">Type</label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ColumnKind)}
            className="mt-0.5 h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
          >
            <option value="text">Text</option>
            <option value="number">Number</option>
            <option value="select">Select (dropdown)</option>
            <option value="date">Date</option>
            <option value="check">Checkbox</option>
          </select>
        </div>
        {kind === "select" ? (
          <div>
            <label className="text-[10px] text-muted-foreground">Options (comma separated)</label>
            <Input
              value={options}
              onChange={(e) => setOptions(e.target.value)}
              placeholder="e.g. Hot, Warm, Cold"
              className="mt-0.5 h-8 text-xs"
            />
          </div>
        ) : null}
        <Button
          size="sm"
          className="w-full text-xs"
          disabled={!label.trim()}
          onClick={() => {
            onAdd(
              label.trim(),
              kind,
              kind === "select"
                ? options
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                : undefined,
            );
            setLabel("");
            setOptions("");
            setOpen(false);
          }}
        >
          Add column
        </Button>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CreatorSheet({ kind }: { kind: SheetKind }) {
  const sheet = useCreatorSheet(kind);
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<string>("All");
  const [isSyncing, setIsSyncing] = useState(false);
  const [highlightedRowId, setHighlightedRowId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"table" | "board">("table");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<string>("#");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  // Modals state
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importText, setImportText] = useState("");

  // Quick Add Form
  const [newCreatorName, setNewCreatorName] = useState("");
  const [newCreatorHandle, setNewCreatorHandle] = useState("");
  const [newCreatorPlatform, setNewCreatorPlatform] = useState(
    kind === "short" ? "Instagram" : "YouTube",
  );
  const [newCreatorNiche, setNewCreatorNiche] = useState(kind === "short" ? "Fitness" : "Business");
  const [newCreatorFollowers, setNewCreatorFollowers] = useState("100000");
  const [newCreatorStage, setNewCreatorStage] = useState("Not contacted");
  const [newCreatorDeal, setNewCreatorDeal] = useState("0");
  const [newCreatorNotes, setNewCreatorNotes] = useState("");

  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Background auto sync
  useEffect(() => {
    const config = getStoredNotionConfig();
    if (config.autoSync === false) return;
    if (!config.apiKey || (!config.shortDbId && !config.longDbId)) return;

    let active = true;
    const interval = setInterval(async () => {
      if (!active) return;
      try {
        const result = await syncNotionDatabases(config);
        if (result.totalLeads > 0) {
          const fresh = getStoredNotionLeads();
          if (fresh && fresh.length > 0) setCustomLeads(fresh);
        }
      } catch {
        // Ignore background polling errors
      }
    }, 4000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [kind]);

  const scrollToTop = useCallback(() => {
    tableContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const scrollToBottom = useCallback(() => {
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTo({
        top: tableContainerRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }, []);

  const handleAddRow = useCallback(
    (count = 1) => {
      if (count <= 1) {
        const newId = sheet.addRow();
        setHighlightedRowId(newId);
        toast.success("Added new creator row", { duration: 1500 });

        setTimeout(() => {
          const rowEl = document.getElementById(`row-${newId}`);
          if (rowEl) {
            rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
            const input = rowEl.querySelector<HTMLInputElement>('input[data-col-id="creator"]');
            input?.focus();
            input?.select();
          } else {
            scrollToBottom();
          }
        }, 60);

        setTimeout(() => setHighlightedRowId(null), 2200);
      } else {
        const createdIds = sheet.addMultipleRows(count);
        const lastId = createdIds[createdIds.length - 1];
        if (lastId) {
          setHighlightedRowId(lastId);
          setTimeout(() => {
            const rowEl = document.getElementById(`row-${lastId}`);
            if (rowEl) {
              rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
              const input = rowEl.querySelector<HTMLInputElement>('input[data-col-id="creator"]');
              input?.focus();
              input?.select();
            } else {
              scrollToBottom();
            }
          }, 60);
          setTimeout(() => setHighlightedRowId(null), 2200);
        }
        toast.success(`Added ${count} creator rows`, { duration: 2000 });
      }
    },
    [sheet, scrollToBottom],
  );

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCreatorName.trim()) {
      toast.error("Please enter creator name");
      return;
    }

    const cleanHandle = newCreatorHandle.trim()
      ? newCreatorHandle.trim().startsWith("@")
        ? newCreatorHandle.trim()
        : `@${newCreatorHandle.trim()}`
      : `@${newCreatorName.toLowerCase().replace(/[^a-z0-9]/g, "")}`;

    const numFollowers = parseInt(newCreatorFollowers.replace(/[^0-9]/g, ""), 10) || 100000;
    const numDeal = parseInt(newCreatorDeal.replace(/[^0-9]/g, ""), 10) || 0;
    const isClosed = newCreatorStage === "Closed";
    const isReplied = isClosed || ["Replied", "In talks"].includes(newCreatorStage);
    const isDmSent = isReplied || newCreatorStage === "DM sent";

    const newId = sheet.addRow({
      creator: newCreatorName.trim(),
      handle: cleanHandle,
      platform: newCreatorPlatform,
      niche: newCreatorNiche,
      followers: numFollowers,
      stage: newCreatorStage,
      dmSent: isDmSent,
      replied: isReplied,
      closed: isClosed,
      dealValue: numDeal,
      notes: newCreatorNotes.trim(),
    });

    setQuickAddOpen(false);
    setNewCreatorName("");
    setNewCreatorHandle("");
    setNewCreatorNotes("");
    setHighlightedRowId(newId);
    toast.success(`Added ${newCreatorName} to tracker!`);

    setTimeout(() => {
      const rowEl = document.getElementById(`row-${newId}`);
      rowEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
    setTimeout(() => setHighlightedRowId(null), 2200);
  };

  const handleImportCsv = () => {
    if (!importText.trim()) {
      toast.error("Please paste CSV data or rows first");
      return;
    }

    const lines = importText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    // Parse header and rows
    const firstLine = lines[0]!.toLowerCase();
    const hasHeader =
      firstLine.includes("creator") || firstLine.includes("handle") || firstLine.includes("name");
    const dataLines = hasHeader ? lines.slice(1) : lines;

    const parsedRows: Array<Partial<Record<string, CellValue>>> = [];

    dataLines.forEach((line) => {
      // Split by comma or tab
      const cols = line.includes("\t") ? line.split("\t") : line.split(",");
      const cleanedCols = cols.map((c) => c.replace(/^["']|["']$/g, "").trim());

      if (cleanedCols.length === 0 || !cleanedCols[0]) return;

      parsedRows.push({
        creator: cleanedCols[0] || "New Creator",
        handle: cleanedCols[1] || `@${cleanedCols[0].toLowerCase().replace(/[^a-z0-9]/g, "")}`,
        platform: cleanedCols[2] || (kind === "short" ? "Instagram" : "YouTube"),
        niche: cleanedCols[3] || (kind === "short" ? "Fitness" : "Business"),
        followers: parseInt(cleanedCols[4]?.replace(/[^0-9]/g, "") || "100000", 10) || 100000,
        stage: cleanedCols[5] || "Not contacted",
        dealValue: parseInt(cleanedCols[6]?.replace(/[^0-9]/g, "") || "0", 10) || 0,
        notes: cleanedCols[7] || "",
      });
    });

    if (parsedRows.length === 0) {
      toast.error("No valid creator rows found in the pasted data");
      return;
    }

    sheet.importRows(parsedRows);
    setImportModalOpen(false);
    setImportText("");
    toast.success(`Imported ${parsedRows.length} creators successfully!`);
    scrollToBottom();
  };

  // Keyboard Shortcuts: Shift + N (Add Row), Shift + A (Quick Add Modal)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement)?.tagName;
      const isInput = activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT";

      if (
        (e.shiftKey && (e.key === "N" || e.key === "n") && !isInput) ||
        (e.altKey && (e.key === "n" || e.key === "N"))
      ) {
        e.preventDefault();
        handleAddRow(1);
      } else if (
        (e.shiftKey && (e.key === "A" || e.key === "a") && !isInput) ||
        (e.altKey && (e.key === "a" || e.key === "A"))
      ) {
        e.preventDefault();
        setQuickAddOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleAddRow]);

  const handleSyncNotion = async () => {
    try {
      setIsSyncing(true);
      const config = getStoredNotionConfig();
      if (!config.apiKey) {
        toast.error("Notion API Key not configured. Please add your key on the Integrations page.");
        return;
      }
      const result = await syncNotionDatabases(config);
      const fresh = getStoredNotionLeads();
      if (fresh) setCustomLeads(fresh);
      toast.success(
        `Synced! ${result.shortCount} Short & ${result.longCount} Long creators updated.`,
      );
    } catch (err: any) {
      toast.error(`Notion Sync Failed: ${err.message || String(err)}`);
    } finally {
      setIsSyncing(false);
    }
  };

  // Stage counting for filter badges
  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = { All: sheet.data.rows.length };
    OUTREACH_STAGES.forEach((s) => {
      counts[s] = 0;
    });
    sheet.data.rows.forEach((r) => {
      const s = String(r.cells["stage"] || "Not contacted");
      counts[s] = (counts[s] || 0) + 1;
    });
    return counts;
  }, [sheet.data.rows]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = sheet.data.rows.filter((r) => {
      if (stage !== "All" && r.cells["stage"] !== stage) return false;
      if (!q) return true;
      return Object.values(r.cells).some((v) => String(v).toLowerCase().includes(q));
    });

    return [...filtered].sort((a, b) => {
      const valA = a.cells[sortKey];
      const valB = b.cells[sortKey];
      const mult = sortDir === "asc" ? 1 : -1;

      if (sortKey === "#" || sortKey === "followers" || sortKey === "dealValue") {
        const nA = Number(valA) || 0;
        const nB = Number(valB) || 0;
        return (nA - nB) * mult;
      }

      return String(valA ?? "").localeCompare(String(valB ?? "")) * mult;
    });
  }, [sheet.data.rows, query, stage, sortKey, sortDir]);

  const toggleSelectAll = () => {
    if (selectedIds.size === rows.length && rows.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(rows.map((r) => r.id)));
    }
  };

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleBulkStageChange = (newStage: string) => {
    if (selectedIds.size === 0) return;
    sheet.bulkUpdateStage(Array.from(selectedIds), newStage);
    toast.success(`Updated ${selectedIds.size} creators to "${newStage}"`);
    setSelectedIds(new Set());
  };

  const handleBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    sheet.bulkDeleteRows(Array.from(selectedIds));
    toast.success(`Deleted ${count} creators`);
    setSelectedIds(new Set());
  };

  const download = () => {
    const blob = new Blob([toCsv(sheet.data)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pulse-${kind}-form-creators.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const money = (n: number) => `$${n.toLocaleString("en-US")}`;
  const rate = (n: number) =>
    sheet.stats.total ? `${Math.round((n / sheet.stats.total) * 100)}%` : "0%";

  return (
    <div className="space-y-4 pb-28 relative">
      {/* KPI Overview Tiles (Clickable to Filter by Stage) */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile
          label="All Creators"
          value={String(sheet.stats.total)}
          hint="Total rows in sheet"
          active={stage === "All"}
          onClick={() => setStage("All")}
        />
        <StatTile
          label="DM'd"
          value={String(sheet.stats.dmed)}
          hint={`${rate(sheet.stats.dmed)} of total`}
          active={stage === "DM sent"}
          onClick={() => setStage(stage === "DM sent" ? "All" : "DM sent")}
        />
        <StatTile
          label="Replied"
          value={String(sheet.stats.replied)}
          hint={`${rate(sheet.stats.replied)} response rate`}
          active={stage === "Replied"}
          onClick={() => setStage(stage === "Replied" ? "All" : "Replied")}
        />
        <StatTile
          label="Closed"
          value={String(sheet.stats.closed)}
          hint={`${rate(sheet.stats.closed)} deal conversion`}
          active={stage === "Closed"}
          onClick={() => setStage(stage === "Closed" ? "All" : "Closed")}
        />
        <StatTile
          label="Pipeline Value"
          value={money(sheet.stats.revenue)}
          hint="Sum of deal column"
        />
      </div>

      {/* Main Panel */}
      <div className="panel overflow-hidden">
        {/* Top Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-card p-3">
          {/* Search bar & view switcher */}
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search
                className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search creators, handles, notes…"
                className="h-8 pl-8 text-xs bg-background"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* View Mode Toggle */}
            <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-all",
                  viewMode === "table"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
                title="Table grid view"
              >
                <TableIcon className="size-3.5" />
                <span className="hidden sm:inline">Table</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("board")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-all",
                  viewMode === "board"
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
                title="Pipeline Kanban board view"
              >
                <LayoutGrid className="size-3.5" />
                <span className="hidden sm:inline">Board</span>
              </button>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
              onClick={handleSyncNotion}
              disabled={isSyncing}
              title="Sync live with Notion database"
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <RefreshCw className={cn("size-3.5", isSyncing && "animate-spin")} />
              <span className="hidden sm:inline">
                {isSyncing ? "Syncing..." : "Auto-Sync (4s)"}
              </span>
            </Button>

            {/* Quick Add Dialog Trigger */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setQuickAddOpen(true)}
              className="gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
              title="Quick Add Creator (Shift + A)"
            >
              <Sparkles className="size-3.5" />
              <span>Fast Add</span>
            </Button>

            {/* Primary Add Row Split Button */}
            <div className="inline-flex rounded-md shadow-xs">
              <Button
                size="sm"
                className="gap-1.5 rounded-r-none font-medium bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => handleAddRow(1)}
                title="Add new row (Shift + N)"
              >
                <Plus className="size-3.5" /> Add Row
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    className="px-1.5 rounded-l-none border-l border-primary-foreground/20 bg-primary text-primary-foreground hover:bg-primary/90"
                    aria-label="Add options"
                  >
                    <ChevronDown className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                    Add Rows
                  </DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => handleAddRow(1)} className="cursor-pointer">
                    <Plus className="size-3.5 mr-2 text-primary" /> Add 1 creator row
                    <kbd className="ml-auto text-[10px] text-muted-foreground font-mono">⇧N</kbd>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleAddRow(5)} className="cursor-pointer">
                    <Layers className="size-3.5 mr-2 text-primary" /> Add 5 creator rows
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => handleAddRow(10)} className="cursor-pointer">
                    <Layers className="size-3.5 mr-2 text-primary" /> Add 10 creator rows
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setQuickAddOpen(true)}
                    className="cursor-pointer"
                  >
                    <Sparkles className="size-3.5 mr-2 text-primary" /> Fast Add Modal
                    <kbd className="ml-auto text-[10px] text-muted-foreground font-mono">⇧A</kbd>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setImportModalOpen(true)}
                    className="cursor-pointer"
                  >
                    <Upload className="size-3.5 mr-2 text-primary" /> Import CSV / Spreadsheet
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <AddColumnButton onAdd={sheet.addColumn} />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
                  <Download className="size-3.5" /> Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={download} className="cursor-pointer">
                  <Download className="size-3.5 mr-2" /> Download as CSV
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setImportModalOpen(true)}
                  className="cursor-pointer"
                >
                  <Upload className="size-3.5 mr-2" /> Import from CSV
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={sheet.reset} className="text-destructive cursor-pointer">
                  <RotateCcw className="size-3.5 mr-2" /> Reset to defaults
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* 1-Click Interactive Stage Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border bg-muted/20 px-3 py-2 scrollbar-none">
          <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mr-1">
            <Filter className="size-3" /> Filter:
          </span>
          <button
            type="button"
            onClick={() => setStage("All")}
            className={cn(
              "flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors cursor-pointer",
              stage === "All"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-background border border-border text-muted-foreground hover:text-foreground hover:bg-accent",
            )}
          >
            <span>All</span>
            <span className="rounded-full bg-black/15 dark:bg-white/20 px-1.5 py-0.2 text-[10px] num">
              {stageCounts["All"] || 0}
            </span>
          </button>
          {OUTREACH_STAGES.map((s) => {
            const count = stageCounts[s] || 0;
            const isSelected = stage === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStage(isSelected ? "All" : s)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                  isSelected
                    ? "bg-foreground text-background shadow-xs font-semibold"
                    : "bg-background border border-border text-muted-foreground hover:text-foreground hover:bg-accent",
                )}
              >
                <span>{s}</span>
                <span className="rounded-full bg-muted px-1.5 py-0.2 text-[10px] num text-muted-foreground">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* VIEW MODE: TABLE VIEW */}
        {viewMode === "table" ? (
          <div
            ref={tableContainerRef}
            className="overflow-x-auto max-h-[calc(100vh-320px)] overflow-y-auto"
          >
            <table className="w-full min-w-[1600px] border-collapse text-xs">
              <thead className="sticky top-0 z-20 bg-surface/95 backdrop-blur-md shadow-xs border-b border-border">
                <tr className="border-b border-border bg-surface/95">
                  {/* Select All Checkbox */}
                  <th className="w-8 px-2 py-2 text-center bg-surface/95">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-muted-foreground hover:text-foreground"
                      title="Select all"
                    >
                      {selectedIds.size > 0 && selectedIds.size === rows.length ? (
                        <CheckSquare className="size-3.5 text-primary" />
                      ) : (
                        <Square className="size-3.5" />
                      )}
                    </button>
                  </th>

                  {/* Rank Header with sorting */}
                  <th
                    onClick={() => handleSort("#")}
                    className="w-10 px-2 py-2 text-left text-[10px] font-medium text-muted-foreground bg-surface/95 cursor-pointer hover:text-foreground select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>#</span>
                      {sortKey === "#" ? (
                        sortDir === "asc" ? (
                          <ArrowUp className="size-3 text-primary" />
                        ) : (
                          <ArrowDown className="size-3 text-primary" />
                        )
                      ) : (
                        <ArrowUpDown className="size-2.5 opacity-40" />
                      )}
                    </div>
                  </th>

                  {/* Columns */}
                  {sheet.data.columns.map((col) => {
                    const isSorted = sortKey === col.id;
                    return (
                      <th
                        key={col.id}
                        style={col.width ? { minWidth: col.width } : undefined}
                        className="px-2 py-2 text-left text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase bg-surface/95"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => handleSort(col.id)}
                            className="flex items-center gap-1 hover:text-foreground select-none cursor-pointer"
                          >
                            <span>{col.label}</span>
                            {isSorted ? (
                              sortDir === "asc" ? (
                                <ArrowUp className="size-3 text-primary" />
                              ) : (
                                <ArrowDown className="size-3 text-primary" />
                              )
                            ) : (
                              <ArrowUpDown className="size-2.5 opacity-30 hover:opacity-100" />
                            )}
                          </button>
                          <ColumnMenu
                            col={col}
                            onRename={(label) => sheet.renameColumn(col.id, label)}
                            onDelete={() => sheet.deleteColumn(col.id)}
                            onMove={(dir) => sheet.moveColumn(col.id, dir)}
                          />
                        </div>
                      </th>
                    );
                  })}
                  <th className="w-16 px-2 py-2 bg-surface/95 text-right pr-3 text-[10px] font-medium text-muted-foreground">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const isHighlighted = highlightedRowId === row.id;
                  const isSelected = selectedIds.has(row.id);
                  const isLast = i === rows.length - 1;

                  return (
                    <tr
                      key={row.id}
                      id={`row-${row.id}`}
                      className={cn(
                        "border-b border-border last:border-0 hover:bg-accent/40 transition-colors duration-150",
                        isSelected && "bg-primary/5 hover:bg-primary/10",
                        isHighlighted &&
                          "bg-primary/20 ring-1 ring-primary/40 font-medium transition-all duration-300",
                      )}
                    >
                      {/* Row selection checkbox */}
                      <td className="px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => toggleSelectRow(row.id)}
                          className="text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare className="size-3.5 text-primary" />
                          ) : (
                            <Square className="size-3.5 opacity-40 hover:opacity-100" />
                          )}
                        </button>
                      </td>

                      {/* Rank # */}
                      <td className="num px-2 py-1 text-[10px] text-muted-foreground">
                        {row.cells["#"] ?? i + 1}
                      </td>

                      {/* Column Cells */}
                      {sheet.data.columns.map((col) => (
                        <td key={col.id} className="px-1.5 py-1 align-middle">
                          <Cell
                            col={col}
                            value={row.cells[col.id]}
                            platform={String(row.cells["platform"] || "")}
                            onChange={(v) => sheet.updateCell(row.id, col.id, v)}
                            rowId={row.id}
                            isLastRow={isLast}
                            onEnter={() => handleAddRow(1)}
                          />
                        </td>
                      ))}

                      {/* Row Actions */}
                      <td className="px-1 py-1 pr-2">
                        <div className="flex items-center justify-end gap-0.5">
                          <button
                            type="button"
                            onClick={() => sheet.duplicateRow(row.id)}
                            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
                            aria-label="Duplicate row"
                            title="Duplicate creator"
                          >
                            <Copy className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => sheet.deleteRow(row.id)}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                            aria-label="Delete row"
                            title="Delete creator"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={sheet.data.columns.length + 3}
                      className="px-3 py-16 text-center text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center gap-3">
                        <div className="size-10 rounded-full bg-primary-soft flex items-center justify-center text-primary">
                          <Sparkles className="size-5" />
                        </div>
                        <p className="text-sm font-medium text-foreground">
                          {query || stage !== "All"
                            ? "No creators match your current search/filter."
                            : "No creators in this sheet yet."}
                        </p>
                        <p className="text-xs text-muted-foreground max-w-sm">
                          {query || stage !== "All"
                            ? "Try clearing filters or search terms above."
                            : "Add your first creator, batch generate rows, or sync from Notion."}
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <Button
                            size="sm"
                            className="gap-1.5 font-medium cursor-pointer"
                            onClick={() => handleAddRow(1)}
                          >
                            <Plus className="size-4" /> Add First Creator (⇧N)
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 border-primary/30 text-primary hover:bg-primary-soft cursor-pointer"
                            onClick={() => setQuickAddOpen(true)}
                          >
                            <Sparkles className="size-3.5" /> Fast Add
                          </Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        ) : (
          /* VIEW MODE: PIPELINE KANBAN BOARD */
          <div className="overflow-x-auto p-4 max-h-[calc(100vh-320px)] overflow-y-auto">
            <div className="flex gap-4 min-w-[1100px] items-start">
              {OUTREACH_STAGES.map((s) => {
                const stageRows = rows.filter(
                  (r) => String(r.cells["stage"] || "Not contacted") === s,
                );
                const nextStageIndex = OUTREACH_STAGES.indexOf(s) + 1;
                const nextStage =
                  nextStageIndex < OUTREACH_STAGES.length ? OUTREACH_STAGES[nextStageIndex] : null;

                return (
                  <div
                    key={s}
                    className="flex-1 min-w-[210px] rounded-xl border border-border bg-card/60 p-3 shadow-xs"
                  >
                    {/* Stage Header */}
                    <div className="flex items-center justify-between border-b border-border/70 pb-2.5 mb-3">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn("text-[11px] font-semibold", stageTone[s])}
                        >
                          {s}
                        </Badge>
                        <span className="text-xs text-muted-foreground font-medium num">
                          {stageRows.length}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="size-6 p-0 rounded-full text-muted-foreground hover:text-foreground cursor-pointer"
                        onClick={() => {
                          sheet.addRow({ stage: s });
                          toast.success(`Added new creator in "${s}" stage`);
                        }}
                        title={`Add creator directly to ${s}`}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </div>

                    {/* Stage Cards */}
                    <div className="space-y-2.5 min-h-[140px]">
                      {stageRows.map((r) => {
                        const name = String(r.cells["creator"] || "Untitled Creator");
                        const handle = String(r.cells["handle"] || "");
                        const platform = String(r.cells["platform"] || "Instagram");
                        const followers = Number(r.cells["followers"]) || 0;
                        const deal = Number(r.cells["dealValue"]) || 0;
                        const socialUrl = getSocialUrl(handle, platform);

                        return (
                          <div
                            key={r.id}
                            className="rounded-lg border border-border bg-background p-3 shadow-xs hover:border-primary/50 transition-all space-y-2 group"
                          >
                            <div className="flex items-start justify-between gap-1">
                              <div>
                                <p className="font-semibold text-xs text-foreground">{name}</p>
                                {handle ? (
                                  <a
                                    href={socialUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[11px] text-muted-foreground hover:text-primary inline-flex items-center gap-0.5 mt-0.5"
                                  >
                                    <span>{handle}</span>
                                    <ExternalLink className="size-2.5 opacity-70" />
                                  </a>
                                ) : null}
                              </div>
                              <span className="text-[10px] font-semibold text-muted-foreground rounded bg-muted/60 px-1.5 py-0.5">
                                {platform}
                              </span>
                            </div>

                            <div className="flex items-center justify-between text-[11px] pt-1 border-t border-border/50 text-muted-foreground">
                              <span className="num font-medium">
                                {(followers / 1000).toLocaleString("en-US")}k followers
                              </span>
                              {deal > 0 ? (
                                <span className="font-semibold text-emerald-500 num">
                                  ${deal.toLocaleString("en-US")}
                                </span>
                              ) : null}
                            </div>

                            {/* Move stage action */}
                            {nextStage ? (
                              <button
                                type="button"
                                onClick={() => {
                                  sheet.updateCell(r.id, "stage", nextStage);
                                  if (nextStage === "Closed") {
                                    sheet.updateCell(r.id, "closed", true);
                                    sheet.updateCell(r.id, "replied", true);
                                    sheet.updateCell(r.id, "dmSent", true);
                                  } else if (nextStage === "Replied") {
                                    sheet.updateCell(r.id, "replied", true);
                                    sheet.updateCell(r.id, "dmSent", true);
                                  } else if (nextStage === "DM sent") {
                                    sheet.updateCell(r.id, "dmSent", true);
                                  }
                                  toast.success(`Moved ${name} → ${nextStage}`);
                                }}
                                className="w-full flex items-center justify-center gap-1 rounded bg-muted/40 py-1 text-[10px] font-medium text-muted-foreground hover:bg-primary/10 hover:text-primary transition-colors cursor-pointer"
                              >
                                <span>Advance to {nextStage}</span>
                                <ChevronRight className="size-3" />
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                      {stageRows.length === 0 ? (
                        <div className="flex flex-col items-center justify-center p-4 text-center rounded-lg border border-dashed border-border/70 text-muted-foreground/60 text-[11px]">
                          <span>No creators</span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Enhanced Table Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface/60 px-3.5 py-2.5 text-[11px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleAddRow(1)}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline hover:text-primary/90 transition-colors cursor-pointer"
            >
              <Plus className="size-3.5" /> Add creator row
            </button>
            <span className="text-border">|</span>
            <button
              type="button"
              onClick={() => handleAddRow(5)}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
            >
              +5 rows
            </button>
            <button
              type="button"
              onClick={() => handleAddRow(10)}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
            >
              +10 rows
            </button>
            <span className="text-border">|</span>
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
            >
              <Upload className="size-3" /> Import CSV
            </button>
          </div>

          <div className="flex items-center gap-4">
            <span>
              Showing <span className="font-semibold text-foreground num">{rows.length}</span> of{" "}
              <span className="font-semibold text-foreground num">{sheet.data.rows.length}</span> ·
              Auto-saved
            </span>
            <button
              type="button"
              onClick={scrollToTop}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Scroll to top"
            >
              <ArrowUp className="size-3.5" /> Back to top
            </button>
          </div>
        </div>
      </div>

      {/* MULTI-ROW BULK ACTION FLOATING BAR (Appears when rows are checked) */}
      {selectedIds.size > 0 ? (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full border border-primary/40 bg-card/95 px-4 py-2 shadow-2xl backdrop-blur-xl ring-2 ring-primary/20 animate-fade-in">
          <span className="text-xs font-semibold text-foreground mr-1">
            <span className="num text-primary">{selectedIds.size}</span> selected
          </span>
          <div className="h-4 w-px bg-border mx-1" />

          <Button
            size="sm"
            variant="outline"
            onClick={() => handleBulkStageChange("DM sent")}
            className="h-7 text-xs rounded-full cursor-pointer hover:bg-primary/10 hover:text-primary"
          >
            Mark DM Sent
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => handleBulkStageChange("Replied")}
            className="h-7 text-xs rounded-full cursor-pointer hover:bg-blue-500/10 hover:text-blue-500"
          >
            Mark Replied
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => handleBulkStageChange("Closed")}
            className="h-7 text-xs rounded-full cursor-pointer hover:bg-emerald-500/10 hover:text-emerald-500"
          >
            Mark Closed
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs rounded-full cursor-pointer"
              >
                Stage <ChevronDown className="size-3 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-44 mb-2">
              <DropdownMenuLabel className="text-[11px] text-muted-foreground">
                Move all selected to
              </DropdownMenuLabel>
              {OUTREACH_STAGES.map((s) => (
                <DropdownMenuItem
                  key={s}
                  onClick={() => handleBulkStageChange(s)}
                  className="cursor-pointer"
                >
                  <span className={cn("size-2 rounded-full mr-2", stageTone[s])} />
                  <span>{s}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            size="sm"
            variant="ghost"
            onClick={handleBulkDelete}
            className="h-7 text-xs rounded-full text-destructive hover:bg-destructive/10 cursor-pointer"
            title="Delete selected rows"
          >
            <Trash2 className="size-3.5" />
          </Button>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="text-muted-foreground hover:text-foreground p-1 rounded-full ml-1"
            title="Clear selection"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {/* Floating Action HUD (Always available regardless of scroll position) */}
      <div className="fixed bottom-6 right-6 md:right-8 z-40 flex items-center gap-1.5 rounded-full border border-border/90 bg-card/95 p-1.5 shadow-2xl backdrop-blur-xl ring-1 ring-black/10 dark:ring-white/10 animate-fade-in transition-all">
        {/* Creator Count Badge */}
        <div className="hidden sm:flex items-center gap-1 px-3 py-1 text-xs text-muted-foreground border-r border-border/70 select-none">
          <span className="font-semibold text-foreground num">{rows.length}</span>
          <span>{rows.length === 1 ? "creator" : "creators"}</span>
        </div>

        {/* Quick Scroll To Top */}
        <button
          type="button"
          onClick={scrollToTop}
          className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer"
          title="Scroll to top"
          aria-label="Scroll to top"
        >
          <ArrowUp className="size-4" />
        </button>

        {/* Quick Scroll To Bottom */}
        <button
          type="button"
          onClick={scrollToBottom}
          className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 cursor-pointer"
          title="Scroll to bottom"
          aria-label="Scroll to bottom"
        >
          <ArrowDown className="size-4" />
        </button>

        {/* Main Floating Primary "+ Add Row" Button */}
        <Button
          size="sm"
          onClick={() => handleAddRow(1)}
          className="rounded-full gap-1.5 px-4 shadow-md bg-primary text-primary-foreground font-semibold hover:bg-primary/90 hover:scale-[1.03] active:scale-[0.97] transition-all cursor-pointer"
          title="Add new creator row (Shift + N)"
        >
          <Plus className="size-4" />
          <span>Add Row</span>
          <kbd className="hidden md:inline-block ml-1 rounded bg-primary-foreground/20 px-1.5 py-0.5 text-[9px] font-mono leading-none">
            ⇧N
          </kbd>
        </Button>

        {/* Floating Batch Add Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="size-8 p-0 rounded-full border-border/80 hover:bg-accent cursor-pointer"
              title="Batch add rows"
              aria-label="Batch add rows"
            >
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 mb-2">
            <DropdownMenuLabel className="text-[11px] text-muted-foreground">
              Quick Batch Add
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => handleAddRow(5)} className="cursor-pointer">
              <Layers className="size-3.5 mr-2 text-primary" /> Add 5 creator rows
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleAddRow(10)} className="cursor-pointer">
              <Layers className="size-3.5 mr-2 text-primary" /> Add 10 creator rows
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleAddRow(20)} className="cursor-pointer">
              <Layers className="size-3.5 mr-2 text-primary" /> Add 20 creator rows
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setQuickAddOpen(true)} className="cursor-pointer">
              <Sparkles className="size-3.5 mr-2 text-primary" /> Fast Add Creator (⇧A)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={scrollToTop} className="cursor-pointer">
              <ArrowUp className="size-3.5 mr-2" /> Scroll to top
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* QUICK ADD CREATOR MODAL */}
      <Dialog open={quickAddOpen} onOpenChange={setQuickAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" />
              <span>Fast Add {kind === "short" ? "Short-Form" : "Long-Form"} Creator</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Quickly create a creator entry without horizontally scrolling across the sheet.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleQuickAddSubmit} className="space-y-3.5 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  Creator Name *
                </label>
                <Input
                  required
                  autoFocus
                  value={newCreatorName}
                  onChange={(e) => setNewCreatorName(e.target.value)}
                  placeholder="e.g. Alex Morgan"
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  Social Handle
                </label>
                <Input
                  value={newCreatorHandle}
                  onChange={(e) => setNewCreatorHandle(e.target.value)}
                  placeholder="e.g. @alexmorgan"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Platform</label>
                <select
                  value={newCreatorPlatform}
                  onChange={(e) => setNewCreatorPlatform(e.target.value)}
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="Instagram">Instagram</option>
                  <option value="TikTok">TikTok</option>
                  <option value="YouTube">YouTube</option>
                  <option value="X / Twitter">X / Twitter</option>
                  <option value="Podcast">Podcast</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Niche</label>
                <Input
                  value={newCreatorNiche}
                  onChange={(e) => setNewCreatorNiche(e.target.value)}
                  placeholder="e.g. Fitness, Tech, Business"
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Followers</label>
                <Input
                  value={newCreatorFollowers}
                  onChange={(e) => setNewCreatorFollowers(e.target.value)}
                  placeholder="e.g. 150000"
                  className="h-8 text-xs num"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">Stage</label>
                <select
                  value={newCreatorStage}
                  onChange={(e) => setNewCreatorStage(e.target.value)}
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  {OUTREACH_STAGES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground">
                  Deal Value ($)
                </label>
                <Input
                  value={newCreatorDeal}
                  onChange={(e) => setNewCreatorDeal(e.target.value)}
                  placeholder="0"
                  className="h-8 text-xs num"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">
                Outreach Notes (Optional)
              </label>
              <Input
                value={newCreatorNotes}
                onChange={(e) => setNewCreatorNotes(e.target.value)}
                placeholder="e.g. Sent sample package, asked about Q3 sponsorship"
                className="h-8 text-xs"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setQuickAddOpen(false)}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" className="gap-1.5 cursor-pointer font-medium">
                <Plus className="size-3.5" /> Add Creator
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV IMPORT MODAL */}
      <Dialog open={importModalOpen} onOpenChange={setImportModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="size-4 text-primary" />
              <span>Import Creators from Spreadsheet / CSV</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Paste rows copied directly from Excel, Google Sheets, or a CSV file.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-muted-foreground">
                Expected Column Order: Name, Handle, Platform, Niche, Followers, Stage, Deal Value,
                Notes
              </label>
              <textarea
                rows={6}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Alex Morgan, @alexfit, Instagram, Fitness, 120000, Not contacted, 500&#10;Sam Vance, @samtech, YouTube, Tech, 450000, DM sent, 1500"
                className="w-full rounded-md border border-border bg-background p-2.5 text-xs font-mono focus:border-primary focus:outline-none"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Tip: You can copy a table range in Google Sheets / Excel and paste it directly above!
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setImportModalOpen(false)}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleImportCsv}
              disabled={!importText.trim()}
              className="gap-1.5 cursor-pointer"
            >
              <Upload className="size-3.5" /> Import Rows
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
