import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Clapperboard,
  Database,
  Eye,
  EyeOff,
  FolderTree,
  GripVertical,
  Landmark,
  RefreshCw,
  Video,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Chip, PageIntro, Panel, Reveal } from "@/components/pulse/primitives";
import { WorkspaceLogo } from "@/components/pulse/workspace-logo";
import { currentUser, setCustomLeads, workspaces } from "@/lib/pulse/data";
import { useFilters, type RangePreset } from "@/lib/pulse/filters";
import { syncFundsWithNotion } from "@/lib/pulse/funds";
import {
  alignFundsNotionDatabaseSchema,
  alignNotionDatabaseSchemas,
  diagnoseNotionDatabases,
  getLastSyncTime,
  getStoredNotionConfig,
  getStoredNotionLeads,
  saveNotionConfig,
  syncNotionDatabases,
} from "@/lib/pulse/notion";
import { useTheme } from "@/lib/pulse/theme";

export const Route = createFileRoute("/_shell/settings")({
  head: () => ({
    meta: [
      { title: "Settings — PULSE" },
      {
        name: "description",
        content:
          "Personalise the PULSE dashboard: widget visibility and order, default date range, theme and saved views.",
      },
      { property: "og:title", content: "Settings — PULSE" },
      { property: "og:description", content: "Configure workspace, dashboard and notifications." },
    ],
  }),
  component: SettingsPage,
});

const defaultWidgets = [
  "KPI row",
  "Outreach activity graph",
  "Outreach funnel",
  "Conversion breakdown",
  "Channel performance",
  "Best time to outreach",
  "Live activity",
  "Pulse Intelligence",
  "Heatmap",
];

const presets: { id: Exclude<RangePreset, "custom">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "ytd", label: "This year" },
];

function SettingsPage() {
  const { theme, toggle } = useTheme();
  const { preset, setPreset } = useFilters();
  const [widgets, setWidgets] = useState(defaultWidgets);
  const [hidden, setHidden] = useState<string[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Notion 2-way sync state
  const [notionApiKey, setNotionApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [shortDbId, setShortDbId] = useState("");
  const [longDbId, setLongDbId] = useState("");
  const [fundsDbId, setFundsDbId] = useState("");
  const [amethystPageId, setAmethystPageId] = useState("");
  const [autoSync, setAutoSync] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAligning, setIsAligning] = useState(false);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ short: number; long: number; total: number } | null>(null);

  const readSyncCounts = () => {
    try {
      const shortRaw = localStorage.getItem("pulse_notion_leads_short");
      const longRaw = localStorage.getItem("pulse_notion_leads_long");
      const shortArr = shortRaw ? (JSON.parse(shortRaw) as unknown[]) : [];
      const longArr = longRaw ? (JSON.parse(longRaw) as unknown[]) : [];
      const total = getStoredNotionLeads()?.length ?? shortArr.length + longArr.length;
      if (shortRaw || longRaw || total > 0) {
        setCounts({ short: shortArr.length, long: longArr.length, total });
      } else {
        setCounts(null);
      }
    } catch {
      setCounts(null);
    }
  };

  useEffect(() => {
    const config = getStoredNotionConfig();
    setNotionApiKey(config.apiKey);
    setShortDbId(config.shortDbId);
    setLongDbId(config.longDbId);
    setFundsDbId(config.fundsDbId || "");
    setAmethystPageId(config.amethystPageId || "");
    setAutoSync(config.autoSync ?? true);
    setLastSync(getLastSyncTime());
    readSyncCounts();

    const onSynced = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail) {
        const s = Array.isArray(detail.shortLeads) ? detail.shortLeads.length : 0;
        const l = Array.isArray(detail.longLeads) ? detail.longLeads.length : 0;
        setCounts({ short: s, long: l, total: s + l });
      } else {
        readSyncCounts();
      }
      setLastSync(getLastSyncTime() || new Date().toISOString());
    };
    window.addEventListener("pulse-notion-synced", onSynced);
    return () => window.removeEventListener("pulse-notion-synced", onSynced);
  }, []);

  const currentNotionConfig = (overrideAutoSync?: boolean) => ({
    apiKey: notionApiKey.trim(),
    shortDbId: shortDbId.trim(),
    longDbId: longDbId.trim(),
    fundsDbId: fundsDbId.trim(),
    amethystPageId: amethystPageId.trim(),
    autoSync: overrideAutoSync ?? autoSync,
  });

  const handleToggleAutoSync = (checked: boolean) => {
    setAutoSync(checked);
    saveNotionConfig(currentNotionConfig(checked));
    toast.success(
      checked
        ? "2-Way Auto-Sync enabled (syncs every 4s between site & Notion)"
        : "2-Way Auto-Sync paused (manual sync still available)",
    );
  };

  const handleSyncNotion = async () => {
    const config = currentNotionConfig();
    if (!config.apiKey) {
      toast.error("Please enter your Notion Integration Token (ntn_... or secret_...)");
      return;
    }
    if (!config.shortDbId && !config.longDbId && !config.fundsDbId) {
      toast.error("Please enter at least one Notion Database ID");
      return;
    }

    setIsSyncing(true);
    try {
      saveNotionConfig(config);
      let shortCount = 0;
      let longCount = 0;
      let totalLeads = 0;

      if (config.shortDbId || config.longDbId) {
        const result = await syncNotionDatabases(config);
        shortCount = result.shortCount;
        longCount = result.longCount;
        totalLeads = result.totalLeads;
        const combinedLeads = getStoredNotionLeads();
        if (combinedLeads) setCustomLeads(combinedLeads);
      }

      let fundsMsg = "";
      if (config.fundsDbId) {
        const fundsRes = await syncFundsWithNotion(config);
        fundsMsg = ` · ${fundsRes.rowCount} Funds rows`;
      }

      setCounts({
        short: shortCount,
        long: longCount,
        total: totalLeads,
      });
      setLastSync(new Date().toISOString());
      toast.success(
        `2-Way Sync complete! ${shortCount} Short-Form & ${longCount} Long-Form creators${fundsMsg} synced.`,
      );
    } catch (err: any) {
      toast.error(`Notion Sync Failed: ${err.message || "Invalid Key or Database ID"}`);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleAlignSchemas = async () => {
    const config = currentNotionConfig();
    if (!config.apiKey) {
      toast.error("Please enter your Notion Integration Token first");
      return;
    }
    setIsAligning(true);
    try {
      saveNotionConfig(config);
      const [res, fundsRes] = await Promise.all([
        config.shortDbId || config.longDbId
          ? alignNotionDatabaseSchemas(config, "both")
          : Promise.resolve({ shortSuccess: false, longSuccess: false, shortError: undefined, longError: undefined }),
        config.fundsDbId
          ? alignFundsNotionDatabaseSchema(config)
          : Promise.resolve({ success: false, error: undefined }),
      ]);
      if (res.shortSuccess || res.longSuccess || fundsRes.success) {
        toast.success("Aligned Notion column headings & options to match PULSE!");
      } else {
        toast.error(
          `Notion Schema Update Failed: ${res.shortError || res.longError || fundsRes.error || "Access denied or invalid Database ID"}`,
        );
      }
    } catch (err: any) {
      toast.error(`Schema alignment failed: ${err.message}`);
    } finally {
      setIsAligning(false);
    }
  };

  const handleDiagnose = async () => {
    const config = currentNotionConfig();
    if (!config.apiKey) {
      toast.error("Please enter your Notion Integration Token first");
      return;
    }
    setIsDiagnosing(true);
    try {
      saveNotionConfig(config);
      const report = await diagnoseNotionDatabases(config);
      const shortMsg = report.shortStatus.ok
        ? `Short DB ("${report.shortStatus.title}"): ${report.shortStatus.pageCount} rows, ${report.shortStatus.propertyCount} columns`
        : `Short DB: ${report.shortStatus.error}`;
      const longMsg = report.longStatus.ok
        ? `Long DB ("${report.longStatus.title}"): ${report.longStatus.pageCount} rows, ${report.longStatus.propertyCount} columns`
        : `Long DB: ${report.longStatus.error}`;
      const fundsMsg = report.fundsStatus.ok
        ? `Funds DB ("${report.fundsStatus.title}"): ${report.fundsStatus.pageCount} rows, ${report.fundsStatus.propertyCount} columns`
        : `Funds DB: ${report.fundsStatus.error}`;

      if (report.shortStatus.ok || report.longStatus.ok || report.fundsStatus.ok) {
        toast.info(`Connection Check:\n• ${shortMsg}\n• ${longMsg}\n• ${fundsMsg}`, {
          duration: 8000,
        });
      } else {
        toast.error(`Connection Failed:\n• ${shortMsg}\n• ${longMsg}\n• ${fundsMsg}`, {
          duration: 8000,
        });
      }
    } catch (err: any) {
      toast.error(`Diagnosis Error: ${err.message}`);
    } finally {
      setIsDiagnosing(false);
    }
  };

  const handleClearNotionCache = () => {
    localStorage.removeItem("pulse_notion_leads");
    localStorage.removeItem("pulse_notion_leads_short");
    localStorage.removeItem("pulse_notion_leads_long");
    localStorage.removeItem("pulse-creator-sheet-short");
    localStorage.removeItem("pulse-creator-sheet-long");
    localStorage.removeItem("pulse_notion_last_sync");
    setCustomLeads([]);
    setCounts(null);
    setLastSync(null);
    toast.info("Cleared cached Notion data.");
  };

  const move = (from: number, to: number) => {
    setWidgets((list) => {
      const next = [...list];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item!);
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <PageIntro title="Settings" subtitle="Workspace, appearance and dashboard personalisation." />

      <div className="grid gap-4 xl:grid-cols-2">
        <Reveal>
          <Panel
            title="Workspace"
            description="Membership, branding and defaults for this workspace."
          >
            <div className="mb-5 flex items-center gap-4 border-b border-border pb-5">
              <WorkspaceLogo size="lg" />
              <div>
                <p className="text-sm font-semibold">{workspaces[0]!.name}</p>
                <p className="text-xs text-muted-foreground">
                  Click the logo box to upload a custom brand logo (PNG, JPG, SVG).
                </p>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Workspace</dt>
                <dd className="mt-0.5 font-medium">{workspaces[0]!.name}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Plan</dt>
                <dd className="mt-0.5 font-medium">{workspaces[0]!.plan}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Signed in as</dt>
                <dd className="mt-0.5 font-medium">{currentUser.name}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Role</dt>
                <dd className="mt-0.5 font-medium">{currentUser.role}</dd>
              </div>
            </dl>
          </Panel>
        </Reveal>

        <Reveal delay={60}>
          <Panel title="Appearance" description="Dark is the default; light is fully themed.">
            <div className="flex items-center justify-between gap-4 py-1">
              <div>
                <p className="text-sm font-medium">Light mode</p>
                <p className="text-xs text-muted-foreground">
                  Switch the entire interface to the light theme.
                </p>
              </div>
              <Switch
                checked={theme === "light"}
                onCheckedChange={toggle}
                aria-label="Toggle light mode"
              />
            </div>
            <div className="mt-5 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">Default date range</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                      preset === p.id
                        ? "border-primary/40 bg-primary-soft text-primary"
                        : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </Panel>
        </Reveal>
      </div>

      <Reveal>
        <Panel
          title="Notion 2-Way Sync"
          description="Connect separate Notion databases for Short-Form and Long-Form creators. Edits on the site write back to Notion immediately, and Notion updates sync automatically to the site."
          actions={
            <Chip tone={counts ? "positive" : "neutral"}>
              {counts ? `${counts.short} Short · ${counts.long} Long` : "Not synced yet"}
            </Chip>
          }
        >
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">
                Notion Integration Token
              </label>
              <div className="flex items-center gap-2">
                <Input
                  type={showApiKey ? "text" : "password"}
                  placeholder="ntn_... or secret_..."
                  value={notionApiKey}
                  onChange={(e) => {
                    setNotionApiKey(e.target.value);
                    saveNotionConfig({
                      apiKey: e.target.value.trim(),
                      shortDbId: shortDbId.trim(),
                      longDbId: longDbId.trim(),
                      autoSync,
                    });
                  }}
                  className="bg-background font-mono text-xs"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0 border-border"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? "Hide token" : "Show token"}
                >
                  {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </Button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-2 rounded-lg border border-border bg-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Video className="size-4 text-primary" />
                    <span>Short-Form Creators</span>
                  </div>
                  {counts ? (
                    <span className="num text-[11px] text-muted-foreground">
                      {counts.short} rows
                    </span>
                  ) : null}
                </div>
                <Input
                  type="text"
                  placeholder="Notion Database URL or ID"
                  value={shortDbId}
                  onChange={(e) => {
                    setShortDbId(e.target.value);
                    saveNotionConfig({
                      apiKey: notionApiKey.trim(),
                      shortDbId: e.target.value.trim(),
                      longDbId: longDbId.trim(),
                      fundsDbId: fundsDbId.trim(),
                      amethystPageId: amethystPageId.trim(),
                      autoSync,
                    });
                  }}
                  className="bg-background font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  2-way synced with <strong>Short-form creators</strong>.
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Clapperboard className="size-4 text-warning" />
                    <span>Long-Form Creators</span>
                  </div>
                  {counts ? (
                    <span className="num text-[11px] text-muted-foreground">
                      {counts.long} rows
                    </span>
                  ) : null}
                </div>
                <Input
                  type="text"
                  placeholder="Notion Database URL or ID"
                  value={longDbId}
                  onChange={(e) => {
                    setLongDbId(e.target.value);
                    saveNotionConfig({
                      apiKey: notionApiKey.trim(),
                      shortDbId: shortDbId.trim(),
                      longDbId: e.target.value.trim(),
                      fundsDbId: fundsDbId.trim(),
                      amethystPageId: amethystPageId.trim(),
                      autoSync,
                    });
                  }}
                  className="bg-background font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  2-way synced with <strong>Long-form creators</strong>.
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Landmark className="size-4 text-positive" />
                    <span>Funds &amp; Ledger</span>
                  </div>
                </div>
                <Input
                  type="text"
                  placeholder="Funds Database ID"
                  value={fundsDbId}
                  onChange={(e) => {
                    setFundsDbId(e.target.value);
                    saveNotionConfig({
                      apiKey: notionApiKey.trim(),
                      shortDbId: shortDbId.trim(),
                      longDbId: longDbId.trim(),
                      fundsDbId: e.target.value.trim(),
                      amethystPageId: amethystPageId.trim(),
                      autoSync,
                    });
                  }}
                  className="bg-background font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  2-way synced with <strong>Pools</strong> &amp; <strong>Ledger</strong>.
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-surface p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <FolderTree className="size-4 text-insight" />
                    <span>Amethyst Workspace</span>
                  </div>
                </div>
                <Input
                  type="text"
                  placeholder="Amethyst Root Page ID"
                  value={amethystPageId}
                  onChange={(e) => {
                    setAmethystPageId(e.target.value);
                    saveNotionConfig({
                      apiKey: notionApiKey.trim(),
                      shortDbId: shortDbId.trim(),
                      longDbId: longDbId.trim(),
                      fundsDbId: fundsDbId.trim(),
                      amethystPageId: e.target.value.trim(),
                      autoSync,
                    });
                  }}
                  className="bg-background font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  2-way synced with <strong>Amethyst</strong> months &amp; clients.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium">2-Way Auto-Sync</p>
                <p className="text-xs text-muted-foreground">
                  Automatically pull Notion changes every 4s and push site edits live to Notion.
                </p>
              </div>
              <Switch
                checked={autoSync}
                onCheckedChange={handleToggleAutoSync}
                aria-label="Toggle 2-way auto-sync"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Database className="size-4 text-primary" />
                {lastSync ? (
                  <span>
                    Last synced{" "}
                    <strong className="text-foreground">
                      {new Date(lastSync).toLocaleTimeString()}
                    </strong>
                  </span>
                ) : (
                  <span>Enter your token and database IDs, then click Sync Now.</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {counts ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs text-muted-foreground hover:text-foreground"
                    onClick={handleClearNotionCache}
                  >
                    Clear Cache
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  className="border-border text-xs"
                  onClick={handleDiagnose}
                  disabled={isDiagnosing}
                >
                  {isDiagnosing ? "Checking..." : "Test Connection"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-border text-xs"
                  onClick={handleAlignSchemas}
                  disabled={isAligning}
                >
                  {isAligning ? "Aligning..." : "Align Headings"}
                </Button>
                <Button
                  size="sm"
                  className="gap-2 text-xs"
                  onClick={handleSyncNotion}
                  disabled={isSyncing}
                >
                  <RefreshCw className={`size-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                  {isSyncing ? "Syncing..." : "Sync Now"}
                </Button>
              </div>
            </div>
          </div>
        </Panel>
      </Reveal>

      <Reveal>
        <Panel
          title="Edit dashboard"
          description="Drag to reorder widgets and toggle visibility. Applies to the overview page."
          actions={
            <Button
              variant="outline"
              size="sm"
              className="border-border bg-surface text-xs"
              onClick={() => {
                setWidgets(defaultWidgets);
                setHidden([]);
              }}
            >
              Reset
            </Button>
          }
        >
          <ul className="divide-y divide-border">
            {widgets.map((w, i) => (
              <li
                key={w}
                draggable
                onDragStart={() => setDragIndex(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== i) move(dragIndex, i);
                  setDragIndex(null);
                }}
                className="flex cursor-grab items-center gap-3 py-2.5"
              >
                <GripVertical className="size-4 text-muted-foreground" aria-hidden />
                <span className="num w-6 text-xs text-muted-foreground">
                  {(i + 1).toString().padStart(2, "0")}
                </span>
                <span className="flex-1 text-sm">{w}</span>
                <Switch
                  checked={!hidden.includes(w)}
                  onCheckedChange={() =>
                    setHidden((h) => (h.includes(w) ? h.filter((x) => x !== w) : [...h, w]))
                  }
                  aria-label={`Toggle ${w}`}
                />
              </li>
            ))}
          </ul>
        </Panel>
      </Reveal>
    </div>
  );
}
