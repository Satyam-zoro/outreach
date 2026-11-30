/**
 * Editable creator tracker sheets (short-form / long-form).
 * Client-side, localStorage-backed so the sheet survives reloads and can be
 * swapped for a database table later without touching the UI.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { archiveNotionPage, createNotionPage, writeBackCellToNotion } from "./notion";

export type ColumnKind = "text" | "select" | "number" | "date" | "check";

export interface SheetColumn {
  id: string;
  label: string;
  kind: ColumnKind;
  options?: string[];
  width?: number;
}

export type CellValue = string | number | boolean;
export interface SheetRow {
  id: string;
  cells: Record<string, CellValue>;
}

export interface SheetData {
  columns: SheetColumn[];
  rows: SheetRow[];
}

export type SheetKind = "short" | "long";

export const OUTREACH_STAGES = [
  "Not contacted",
  "DM sent",
  "Replied",
  "In talks",
  "Closed",
  "Passed",
] as const;
export type OutreachStage = (typeof OUTREACH_STAGES)[number];

const uid = () => Math.random().toString(36).slice(2, 9);

export function ensureSequentialRanks(rows: SheetRow[]): SheetRow[] {
  if (!Array.isArray(rows)) return [];
  const ranksSeen = new Set<number>();
  let needsHeal = false;

  for (const r of rows) {
    const rank = Number(r.cells["#"]);
    if (isNaN(rank) || rank <= 0 || ranksSeen.has(rank)) {
      needsHeal = true;
      break;
    }
    ranksSeen.add(rank);
  }

  if (!needsHeal) return rows;

  return rows.map((r, i) => {
    const desiredRank = i + 1;
    if (r.cells["#"] !== desiredRank) {
      return {
        ...r,
        cells: {
          ...r.cells,
          "#": desiredRank,
        },
      };
    }
    return r;
  });
}

function baseColumns(kind: SheetKind): SheetColumn[] {
  const platform: SheetColumn =
    kind === "short"
      ? {
          id: "platform",
          label: "Platform",
          kind: "select",
          options: ["Instagram", "TikTok", "YouTube Shorts", "X"],
          width: 150,
        }
      : {
          id: "platform",
          label: "Platform",
          kind: "select",
          options: ["YouTube", "Podcast", "Twitch", "Newsletter"],
          width: 150,
        };

  const format: SheetColumn =
    kind === "short"
      ? {
          id: "niche",
          label: "Niche",
          kind: "select",
          options: ["Fitness", "Finance", "Comedy", "Beauty", "Tech"],
          width: 140,
        }
      : {
          id: "niche",
          label: "Niche",
          kind: "select",
          options: ["Business", "Education", "Tech Review", "Interview", "Documentary"],
          width: 150,
        };

  return [
    { id: "creator", label: "Creator", kind: "text", width: 200 },
    { id: "handle", label: "Handle", kind: "text", width: 150 },
    platform,
    format,
    {
      id: "followers",
      label: kind === "short" ? "Followers" : "Subscribers",
      kind: "number",
    },
    { id: "stage", label: "Stage", kind: "select", options: [...OUTREACH_STAGES], width: 190 },
    { id: "dmSent", label: "DM'd", kind: "check" },
    { id: "replied", label: "Replied", kind: "check" },
    { id: "closed", label: "Closed", kind: "check" },
    { id: "dealValue", label: "Deal ($)", kind: "number" },
    { id: "lastTouch", label: "Last touch", kind: "date", width: 140 },
    { id: "owner", label: "Owner", kind: "text" },
    { id: "notes", label: "Notes", kind: "text", width: 240 },
  ];
}

export function emptyCell(kind: ColumnKind): CellValue {
  if (kind === "check") return false;
  if (kind === "number") return 0;
  return "";
}

export function defaultSheet(kind: SheetKind): SheetData {
  return { columns: baseColumns(kind), rows: [] };
}

const storageKey = (kind: SheetKind) => `pulse-creator-sheet-${kind}`;

const PENDING_EDIT_TTL_MS = 8000;
const TOMBSTONE_TTL_MS = 20000;
const PENDING_ROW_TTL_MS = 30000;

const pendingCellEdits = new Map<string, { value: CellValue; timestamp: number }>();
const deletedRowTombstones = new Map<string, number>();
const pendingNewRows = new Map<string, { row: SheetRow; kind: SheetKind; timestamp: number }>();

export function recordPendingCellEdit(rowId: string, colId: string, value: CellValue) {
  if (!rowId || !colId) return;
  pendingCellEdits.set(`${rowId}:${colId}`, { value, timestamp: Date.now() });
}

export function recordDeletedRow(rowId: string) {
  if (!rowId) return;
  deletedRowTombstones.set(rowId, Date.now());
  pendingNewRows.delete(rowId);
}

export function recordPendingNewRow(row: SheetRow, kind: SheetKind) {
  if (!row?.id) return;
  pendingNewRows.set(row.id, { row, kind, timestamp: Date.now() });
}

export function removePendingNewRow(rowId: string) {
  if (!rowId) return;
  pendingNewRows.delete(rowId);
}

export function applyOptimisticOverlay(rows: SheetRow[], kind?: SheetKind): SheetRow[] {
  if (!Array.isArray(rows)) return [];
  const now = Date.now();

  // 1. Filter out tombstoned (recently deleted) rows
  const liveRows = rows.filter((r) => {
    const deletedAt = deletedRowTombstones.get(r.id);
    if (deletedAt && now - deletedAt < TOMBSTONE_TTL_MS) {
      return false;
    }
    if (deletedAt && now - deletedAt >= TOMBSTONE_TTL_MS) {
      deletedRowTombstones.delete(r.id);
    }
    return true;
  });

  // 2. Overlay pending cell edits
  const overlaidRows = liveRows.map((r) => {
    let hasEdit = false;
    const updatedCells = { ...r.cells };

    for (const [key, edit] of pendingCellEdits.entries()) {
      if (now - edit.timestamp > PENDING_EDIT_TTL_MS) {
        pendingCellEdits.delete(key);
        continue;
      }
      const separatorIdx = key.indexOf(":");
      if (separatorIdx > 0) {
        const editRowId = key.slice(0, separatorIdx);
        const editColId = key.slice(separatorIdx + 1);
        if (editRowId === r.id && editColId) {
          updatedCells[editColId] = edit.value;
          hasEdit = true;
        }
      }
    }

    return hasEdit ? { ...r, cells: updatedCells } : r;
  });

  // 3. Preserve pending new rows that haven't shown up in remote sync yet
  if (kind) {
    for (const [tempId, pending] of pendingNewRows.entries()) {
      if (now - pending.timestamp > PENDING_ROW_TTL_MS) {
        pendingNewRows.delete(tempId);
        continue;
      }
      if (pending.kind === kind) {
        const alreadyExists = overlaidRows.some((r) => r.id === tempId || r.id === pending.row.id);
        if (!alreadyExists) {
          overlaidRows.push(pending.row);
        }
      }
    }
  }

  return overlaidRows;
}

export function useCreatorSheet(kind: SheetKind) {
  const [data, setData] = useState<SheetData>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(storageKey(kind));
        if (raw) {
          const parsed = JSON.parse(raw) as SheetData;
          if (Array.isArray(parsed?.columns) && Array.isArray(parsed?.rows)) {
            return {
              columns: parsed.columns,
              rows: ensureSequentialRanks(applyOptimisticOverlay(parsed.rows, kind)),
            };
          }
        }
      } catch {}
    }
    return defaultSheet(kind);
  });
  const [hydrated, setHydrated] = useState(false);

  const rowsRef = useRef(data.rows);
  const colsRef = useRef(data.columns);

  useEffect(() => {
    rowsRef.current = data.rows;
    colsRef.current = data.columns;
  }, [data]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(kind));
      if (raw) {
        const parsed = JSON.parse(raw) as SheetData;
        if (Array.isArray(parsed?.columns) && Array.isArray(parsed?.rows)) {
          const healed = ensureSequentialRanks(applyOptimisticOverlay(parsed.rows, kind));
          rowsRef.current = healed;
          colsRef.current = parsed.columns;
          setData({
            columns: parsed.columns,
            rows: healed,
          });
        }
      }
    } catch {}
    setHydrated(true);
  }, [kind]);

  useEffect(() => {
    if (!hydrated) return;
    if (data.rows.length === 0) {
      const existing = window.localStorage.getItem(storageKey(kind));
      if (existing) {
        try {
          const parsed = JSON.parse(existing);
          if (Array.isArray(parsed?.rows) && parsed.rows.length > 0) return;
        } catch {}
      }
    }
    window.localStorage.setItem(storageKey(kind), JSON.stringify(data));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("pulse-local-data-changed", { detail: { kind } }));
    }
  }, [data, hydrated, kind]);

  const reloadFromStorage = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(kind));
      if (raw) {
        const parsed = JSON.parse(raw) as SheetData;
        if (Array.isArray(parsed?.columns) && Array.isArray(parsed?.rows)) {
          setData((prev) => {
            const overlaid = applyOptimisticOverlay(parsed.rows, kind);
            const overlaidIds = new Set(overlaid.map((r) => r.id));
            const merged = [...overlaid];
            const now = Date.now();

            for (const localRow of prev.rows) {
              if (overlaidIds.has(localRow.id)) continue;
              const deletedAt = deletedRowTombstones.get(localRow.id);
              if (deletedAt && now - deletedAt < TOMBSTONE_TTL_MS) continue;
              merged.push(localRow);
            }

            const healed = ensureSequentialRanks(merged);
            rowsRef.current = healed;
            colsRef.current = parsed.columns;

            return {
              columns: parsed.columns,
              rows: healed,
            };
          });
        }
      }
    } catch {}
  }, [kind]);

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail) {
        const rawRows = kind === "short" ? detail.shortRows : detail.longRows;
        if (Array.isArray(rawRows)) {
          setData((prev) => {
            const remoteOverlaid = applyOptimisticOverlay(rawRows, kind);
            const remoteIds = new Set(remoteOverlaid.map((r) => r.id));
            const merged = [...remoteOverlaid];
            const now = Date.now();

            for (const localRow of prev.rows) {
              if (remoteIds.has(localRow.id)) continue;
              const deletedAt = deletedRowTombstones.get(localRow.id);
              if (deletedAt && now - deletedAt < TOMBSTONE_TTL_MS) continue;
              merged.push(localRow);
            }

            const healed = ensureSequentialRanks(merged);
            rowsRef.current = healed;

            return {
              columns: prev.columns,
              rows: healed,
            };
          });
          return;
        }
      }
      reloadFromStorage();
    };
    window.addEventListener("pulse-notion-synced", handleSync);
    return () => window.removeEventListener("pulse-notion-synced", handleSync);
  }, [kind, reloadFromStorage]);

  const updateCell = useCallback((rowId: string, colId: string, value: CellValue) => {
    // 1. Optimistic record
    recordPendingCellEdit(rowId, colId, value);

    // 2. 2-Way Notion Sync write-back (if it's not a temp ID)
    if (!rowId.startsWith("temp_") && !rowId.startsWith("uid_") && !rowId.startsWith("seed_")) {
      void writeBackCellToNotion(rowId, colId, value);
    }

    setData((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (r.id !== rowId) return r;
        const cells = { ...r.cells, [colId]: value };

        // 1. If user changes the stage dropdown
        if (colId === "stage" && typeof value === "string") {
          const dm = value !== "Not contacted";
          const rep = ["Replied", "In talks", "Closed"].includes(value);
          const cls = value === "Closed";
          cells["dmSent"] = dm;
          cells["replied"] = rep;
          cells["closed"] = cls;
          recordPendingCellEdit(rowId, "dmSent", dm);
          recordPendingCellEdit(rowId, "replied", rep);
          recordPendingCellEdit(rowId, "closed", cls);
          recordPendingCellEdit(rowId, "stage", value);
          if (
            !rowId.startsWith("temp_") &&
            !rowId.startsWith("uid_") &&
            !rowId.startsWith("seed_")
          ) {
            void writeBackCellToNotion(rowId, "dmSent", dm);
            void writeBackCellToNotion(rowId, "replied", rep);
            void writeBackCellToNotion(rowId, "closed", cls);
          }
        }

        // 2. If user toggles the DM'd checkbox
        if (colId === "dmSent") {
          const isDm = Boolean(value);
          if (!isDm) {
            cells["replied"] = false;
            cells["closed"] = false;
            cells["stage"] = "Not contacted";
            recordPendingCellEdit(rowId, "dmSent", false);
            recordPendingCellEdit(rowId, "replied", false);
            recordPendingCellEdit(rowId, "closed", false);
            recordPendingCellEdit(rowId, "stage", "Not contacted");
            if (
              !rowId.startsWith("temp_") &&
              !rowId.startsWith("uid_") &&
              !rowId.startsWith("seed_")
            ) {
              void writeBackCellToNotion(rowId, "replied", false);
              void writeBackCellToNotion(rowId, "closed", false);
              void writeBackCellToNotion(rowId, "stage", "Not contacted");
            }
          } else {
            if (cells["stage"] === "Not contacted") {
              cells["stage"] = "DM sent";
              recordPendingCellEdit(rowId, "stage", "DM sent");
              if (
                !rowId.startsWith("temp_") &&
                !rowId.startsWith("uid_") &&
                !rowId.startsWith("seed_")
              ) {
                void writeBackCellToNotion(rowId, "stage", "DM sent");
              }
            }
          }
        }

        // 3. If user toggles the Replied checkbox
        if (colId === "replied") {
          const isReplied = Boolean(value);
          if (isReplied) {
            cells["dmSent"] = true;
            recordPendingCellEdit(rowId, "dmSent", true);
            recordPendingCellEdit(rowId, "replied", true);
            if (
              !rowId.startsWith("temp_") &&
              !rowId.startsWith("uid_") &&
              !rowId.startsWith("seed_")
            ) {
              void writeBackCellToNotion(rowId, "dmSent", true);
            }
            if (cells["stage"] === "Not contacted" || cells["stage"] === "DM sent") {
              cells["stage"] = "Replied";
              recordPendingCellEdit(rowId, "stage", "Replied");
              if (
                !rowId.startsWith("temp_") &&
                !rowId.startsWith("uid_") &&
                !rowId.startsWith("seed_")
              ) {
                void writeBackCellToNotion(rowId, "stage", "Replied");
              }
            }
          } else {
            cells["closed"] = false;
            recordPendingCellEdit(rowId, "replied", false);
            recordPendingCellEdit(rowId, "closed", false);
            if (
              !rowId.startsWith("temp_") &&
              !rowId.startsWith("uid_") &&
              !rowId.startsWith("seed_")
            ) {
              void writeBackCellToNotion(rowId, "closed", false);
            }
            if (
              cells["stage"] === "Replied" ||
              cells["stage"] === "In talks" ||
              cells["stage"] === "Closed"
            ) {
              cells["stage"] = "DM sent";
              recordPendingCellEdit(rowId, "stage", "DM sent");
              if (
                !rowId.startsWith("temp_") &&
                !rowId.startsWith("uid_") &&
                !rowId.startsWith("seed_")
              ) {
                void writeBackCellToNotion(rowId, "stage", "DM sent");
              }
            }
          }
        }

        // 4. If user toggles the Closed checkbox
        if (colId === "closed") {
          const isClosed = Boolean(value);
          if (isClosed) {
            cells["dmSent"] = true;
            cells["replied"] = true;
            cells["stage"] = "Closed";
            recordPendingCellEdit(rowId, "dmSent", true);
            recordPendingCellEdit(rowId, "replied", true);
            recordPendingCellEdit(rowId, "closed", true);
            recordPendingCellEdit(rowId, "stage", "Closed");
            if (
              !rowId.startsWith("temp_") &&
              !rowId.startsWith("uid_") &&
              !rowId.startsWith("seed_")
            ) {
              void writeBackCellToNotion(rowId, "dmSent", true);
              void writeBackCellToNotion(rowId, "replied", true);
              void writeBackCellToNotion(rowId, "stage", "Closed");
            }
          } else {
            if (cells["stage"] === "Closed") {
              cells["stage"] = "In talks";
              recordPendingCellEdit(rowId, "closed", false);
              recordPendingCellEdit(rowId, "stage", "In talks");
              if (
                !rowId.startsWith("temp_") &&
                !rowId.startsWith("uid_") &&
                !rowId.startsWith("seed_")
              ) {
                void writeBackCellToNotion(rowId, "stage", "In talks");
              }
            }
          }
        }

        return { ...r, cells };
      }),
    }));
  }, []);

  const addRow = useCallback(
    (initialOverrides?: Partial<Record<string, CellValue>>) => {
      const tempId = `temp_${uid()}`;
      const defaultPlatform = kind === "short" ? "Instagram" : "YouTube";
      const defaultNiche = kind === "short" ? "Fitness" : "Business";
      const today = new Date().toISOString().slice(0, 10);

      const currentRows = rowsRef.current;
      const maxRank = currentRows.reduce((max, r) => {
        const num =
          typeof r.cells["#"] === "number" ? r.cells["#"] : parseInt(String(r.cells["#"] || 0), 10);
        return Math.max(max, isNaN(num) ? 0 : num);
      }, 0);
      const nextRank = Math.max(currentRows.length + 1, maxRank + 1);

      const initialCells: Record<string, CellValue> = {
        "#": nextRank,
        creator: "New Creator",
        handle: "@newcreator",
        platform: defaultPlatform,
        niche: defaultNiche,
        followers: 100000,
        stage: "Not contacted",
        dmSent: false,
        replied: false,
        closed: false,
        dealValue: 0,
        lastTouch: today,
        owner: "Satyam",
        notes: "",
        ...initialOverrides,
      };

      colsRef.current.forEach((c) => {
        if (initialCells[c.id] === undefined) {
          initialCells[c.id] = emptyCell(c.kind);
        }
      });

      const newRow: SheetRow = { id: tempId, cells: initialCells };
      recordPendingNewRow(newRow, kind);

      // 1. INSTANT synchronous rowsRef update so rapid clicks get sequential ranks
      rowsRef.current = [...currentRows, newRow];

      // 2. React state update
      setData((d) => ({
        ...d,
        rows: [...d.rows, newRow],
      }));

      // 3. Background Notion sync with correct calculated initialCells & nextRank
      void (async () => {
        try {
          const notionPageId = await createNotionPage(kind, initialCells, nextRank);
          if (notionPageId) {
            // Remap any edits made while creating page
            for (const [key, edit] of pendingCellEdits.entries()) {
              if (key.startsWith(`${tempId}:`)) {
                const colId = key.slice(tempId.length + 1);
                pendingCellEdits.set(`${notionPageId}:${colId}`, edit);
                pendingCellEdits.delete(key);
                void writeBackCellToNotion(notionPageId, colId, edit.value);
              }
            }
            removePendingNewRow(tempId);

            rowsRef.current = rowsRef.current.map((r) =>
              r.id === tempId ? { ...r, id: notionPageId } : r,
            );
            setData((d) => ({
              ...d,
              rows: d.rows.map((r) => (r.id === tempId ? { ...r, id: notionPageId } : r)),
            }));
          }
        } catch (err) {
          console.warn("Background Notion row creation:", err);
        }
      })();

      return tempId;
    },
    [kind],
  );

  const addMultipleRows = useCallback(
    (count = 5) => {
      const validCount = Math.max(1, Math.min(count, 50));
      const createdIds: string[] = [];
      const defaultPlatform = kind === "short" ? "Instagram" : "YouTube";
      const defaultNiche = kind === "short" ? "Fitness" : "Business";
      const today = new Date().toISOString().slice(0, 10);

      const currentRows = rowsRef.current;
      let maxRank = currentRows.reduce((max, r) => {
        const num =
          typeof r.cells["#"] === "number" ? r.cells["#"] : parseInt(String(r.cells["#"] || 0), 10);
        return Math.max(max, isNaN(num) ? 0 : num);
      }, 0);

      const newRows: SheetRow[] = [];

      for (let i = 0; i < validCount; i++) {
        const tempId = `temp_${uid()}`;
        createdIds.push(tempId);
        const nextRank = Math.max(currentRows.length + i + 1, maxRank + 1);
        maxRank = nextRank;

        const initialCells: Record<string, CellValue> = {
          "#": nextRank,
          creator: "New Creator",
          handle: "@newcreator",
          platform: defaultPlatform,
          niche: defaultNiche,
          followers: 100000,
          stage: "Not contacted",
          dmSent: false,
          replied: false,
          closed: false,
          dealValue: 0,
          lastTouch: today,
          owner: "Satyam",
          notes: "",
        };

        colsRef.current.forEach((c) => {
          if (initialCells[c.id] === undefined) {
            initialCells[c.id] = emptyCell(c.kind);
          }
        });

        const newRow: SheetRow = { id: tempId, cells: initialCells };
        recordPendingNewRow(newRow, kind);
        newRows.push(newRow);

        // Async background Notion creation
        void (async () => {
          try {
            const notionPageId = await createNotionPage(kind, initialCells, nextRank);
            if (notionPageId) {
              for (const [key, edit] of pendingCellEdits.entries()) {
                if (key.startsWith(`${tempId}:`)) {
                  const colId = key.slice(tempId.length + 1);
                  pendingCellEdits.set(`${notionPageId}:${colId}`, edit);
                  pendingCellEdits.delete(key);
                  void writeBackCellToNotion(notionPageId, colId, edit.value);
                }
              }
              removePendingNewRow(tempId);

              rowsRef.current = rowsRef.current.map((r) =>
                r.id === tempId ? { ...r, id: notionPageId } : r,
              );
              setData((d) => ({
                ...d,
                rows: d.rows.map((r) => (r.id === tempId ? { ...r, id: notionPageId } : r)),
              }));
            }
          } catch (err) {
            console.warn("Background Notion batch row creation:", err);
          }
        })();
      }

      rowsRef.current = [...currentRows, ...newRows];
      setData((d) => ({
        ...d,
        rows: [...d.rows, ...newRows],
      }));

      return createdIds;
    },
    [kind],
  );

  const duplicateRow = useCallback(
    (rowId: string) => {
      const tempId = `temp_${uid()}`;
      const currentRows = rowsRef.current;
      const sourceRow = currentRows.find((r) => r.id === rowId);
      if (!sourceRow) return;

      const maxRank = currentRows.reduce((max, r) => {
        const num =
          typeof r.cells["#"] === "number" ? r.cells["#"] : parseInt(String(r.cells["#"] || 0), 10);
        return Math.max(max, isNaN(num) ? 0 : num);
      }, 0);
      const nextRank = Math.max(currentRows.length + 1, maxRank + 1);

      const duplicatedCells = {
        ...sourceRow.cells,
        "#": nextRank,
        creator: `${sourceRow.cells["creator"] || "Creator"} (Copy)`,
      };

      const newRow: SheetRow = { id: tempId, cells: duplicatedCells };
      recordPendingNewRow(newRow, kind);

      const i = currentRows.findIndex((r) => r.id === rowId);
      const rows = [...currentRows];
      rows.splice(i + 1, 0, newRow);
      const reindexed = rows.map((r, idx) => {
        const rank = idx + 1;
        const cells = { ...r.cells, "#": rank };
        recordPendingCellEdit(r.id, "#", rank);
        if (
          r.id &&
          !r.id.startsWith("uid_") &&
          !r.id.startsWith("temp_") &&
          !r.id.startsWith("seed_")
        ) {
          void writeBackCellToNotion(r.id, "#", rank);
        }
        return { ...r, cells };
      });

      rowsRef.current = reindexed;
      setData((d) => ({
        ...d,
        rows: reindexed,
      }));

      // Background Notion sync
      void (async () => {
        try {
          const notionPageId = await createNotionPage(kind, duplicatedCells, nextRank);
          if (notionPageId) {
            for (const [key, edit] of pendingCellEdits.entries()) {
              if (key.startsWith(`${tempId}:`)) {
                const colId = key.slice(tempId.length + 1);
                pendingCellEdits.set(`${notionPageId}:${colId}`, edit);
                pendingCellEdits.delete(key);
                void writeBackCellToNotion(notionPageId, colId, edit.value);
              }
            }
            removePendingNewRow(tempId);

            rowsRef.current = rowsRef.current.map((r) =>
              r.id === tempId ? { ...r, id: notionPageId } : r,
            );
            setData((d) => ({
              ...d,
              rows: d.rows.map((r) => (r.id === tempId ? { ...r, id: notionPageId } : r)),
            }));
          }
        } catch (err) {
          console.warn("Background Notion row duplication:", err);
        }
      })();
    },
    [kind],
  );

  const deleteRow = useCallback((rowId: string) => {
    // 1. Remove from pending new rows if it was temporary
    removePendingNewRow(rowId);

    // 2. Record deletion tombstone to prevent polling resurrection
    recordDeletedRow(rowId);

    // 3. Archive page live in Notion if it has a real Notion page ID
    if (!rowId.startsWith("temp_") && !rowId.startsWith("uid_") && !rowId.startsWith("seed_")) {
      void archiveNotionPage(rowId);
    }

    // 4. Remove deleted row and re-index remaining rows (# = 1, 2, 3...) in Notion
    const currentRows = rowsRef.current;
    const remaining = currentRows.filter((r) => r.id !== rowId);
    const reindexed = remaining.map((r, idx) => {
      const newRank = idx + 1;
      const cells = { ...r.cells, "#": newRank };
      recordPendingCellEdit(r.id, "#", newRank);
      if (
        r.id &&
        !r.id.startsWith("uid_") &&
        !r.id.startsWith("temp_") &&
        !r.id.startsWith("seed_")
      ) {
        void writeBackCellToNotion(r.id, "#", newRank);
      }
      return { ...r, cells };
    });

    rowsRef.current = reindexed;
    setData((d) => ({
      ...d,
      rows: reindexed,
    }));
  }, []);

  const addColumn = useCallback((label: string, colKind: ColumnKind, options?: string[]) => {
    setData((d) => {
      const col: SheetColumn = {
        id: uid(),
        label,
        kind: colKind,
        ...(options?.length ? { options } : {}),
      };
      return {
        columns: [...d.columns, col],
        rows: d.rows.map((r) => ({ ...r, cells: { ...r.cells, [col.id]: emptyCell(colKind) } })),
      };
    });
  }, []);

  const renameColumn = useCallback((colId: string, label: string) => {
    setData((d) => ({
      ...d,
      columns: d.columns.map((c) => (c.id === colId ? { ...c, label } : c)),
    }));
  }, []);

  const deleteColumn = useCallback((colId: string) => {
    setData((d) => ({
      columns: d.columns.filter((c) => c.id !== colId),
      rows: d.rows.map((r) => {
        const cells = { ...r.cells };
        delete cells[colId];
        return { ...r, cells };
      }),
    }));
  }, []);

  const moveColumn = useCallback((colId: string, dir: -1 | 1) => {
    setData((d) => {
      const i = d.columns.findIndex((c) => c.id === colId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.columns.length) return d;
      const columns = [...d.columns];
      const [c] = columns.splice(i, 1);
      columns.splice(j, 0, c!);
      return { ...d, columns };
    });
  }, []);

  const bulkUpdateStage = useCallback((rowIds: string[], newStage: string) => {
    const idSet = new Set(rowIds);
    const isClosed = newStage === "Closed";
    const isReplied = ["Replied", "In talks", "Closed"].includes(newStage);
    const isDmSent = isReplied || newStage === "DM sent";

    setData((d) => ({
      ...d,
      rows: d.rows.map((r) => {
        if (!idSet.has(r.id)) return r;
        const cells = {
          ...r.cells,
          stage: newStage,
          dmSent: isDmSent,
          replied: isReplied,
          closed: isClosed,
        };
        recordPendingCellEdit(r.id, "stage", newStage);
        recordPendingCellEdit(r.id, "dmSent", isDmSent);
        recordPendingCellEdit(r.id, "replied", isReplied);
        recordPendingCellEdit(r.id, "closed", isClosed);
        if (!r.id.startsWith("temp_") && !r.id.startsWith("uid_") && !r.id.startsWith("seed_")) {
          void writeBackCellToNotion(r.id, "stage", newStage);
          void writeBackCellToNotion(r.id, "dmSent", isDmSent);
          void writeBackCellToNotion(r.id, "replied", isReplied);
          void writeBackCellToNotion(r.id, "closed", isClosed);
        }
        return { ...r, cells };
      }),
    }));
  }, []);

  const bulkDeleteRows = useCallback((rowIds: string[]) => {
    const idSet = new Set(rowIds);
    rowIds.forEach((id) => {
      removePendingNewRow(id);
      recordDeletedRow(id);
      if (!id.startsWith("temp_") && !id.startsWith("uid_") && !id.startsWith("seed_")) {
        void archiveNotionPage(id);
      }
    });

    const currentRows = rowsRef.current;
    const remaining = currentRows.filter((r) => !idSet.has(r.id));
    const reindexed = remaining.map((r, idx) => {
      const newRank = idx + 1;
      const cells = { ...r.cells, "#": newRank };
      recordPendingCellEdit(r.id, "#", newRank);
      if (
        r.id &&
        !r.id.startsWith("uid_") &&
        !r.id.startsWith("temp_") &&
        !r.id.startsWith("seed_")
      ) {
        void writeBackCellToNotion(r.id, "#", newRank);
      }
      return { ...r, cells };
    });

    rowsRef.current = reindexed;
    setData((d) => ({
      ...d,
      rows: reindexed,
    }));
  }, []);

  const importRows = useCallback(
    (newRowsData: Array<Partial<Record<string, CellValue>>>) => {
      if (!Array.isArray(newRowsData) || newRowsData.length === 0) return [];
      const defaultPlatform = kind === "short" ? "Instagram" : "YouTube";
      const defaultNiche = kind === "short" ? "Fitness" : "Business";
      const today = new Date().toISOString().slice(0, 10);

      const currentRows = rowsRef.current;
      let maxRank = currentRows.reduce((max, r) => {
        const num =
          typeof r.cells["#"] === "number" ? r.cells["#"] : parseInt(String(r.cells["#"] || 0), 10);
        return Math.max(max, isNaN(num) ? 0 : num);
      }, 0);

      const newRows: SheetRow[] = [];
      const createdIds: string[] = [];

      for (let i = 0; i < newRowsData.length; i++) {
        const item = newRowsData[i] || {};
        const tempId = `temp_${uid()}`;
        createdIds.push(tempId);
        const nextRank = Math.max(currentRows.length + i + 1, maxRank + 1);
        maxRank = nextRank;

        const stageVal = String(item["stage"] || "Not contacted");
        const isClosed = stageVal === "Closed" || Boolean(item["closed"]);
        const isReplied =
          isClosed || ["Replied", "In talks"].includes(stageVal) || Boolean(item["replied"]);
        const isDmSent = isReplied || stageVal === "DM sent" || Boolean(item["dmSent"]);

        const initialCells: Record<string, CellValue> = {
          "#": nextRank,
          creator: item["creator"] || "New Creator",
          handle: item["handle"]
            ? String(item["handle"]).startsWith("@")
              ? String(item["handle"])
              : `@${item["handle"]}`
            : "@newcreator",
          platform: item["platform"] || defaultPlatform,
          niche: item["niche"] || defaultNiche,
          followers:
            typeof item["followers"] === "number"
              ? item["followers"]
              : parseInt(String(item["followers"] || 100000), 10) || 100000,
          stage: stageVal,
          dmSent: isDmSent,
          replied: isReplied,
          closed: isClosed,
          dealValue:
            typeof item["dealValue"] === "number"
              ? item["dealValue"]
              : parseInt(String(item["dealValue"] || 0), 10) || 0,
          lastTouch: String(item["lastTouch"] || today),
          owner: String(item["owner"] || "Satyam"),
          notes: String(item["notes"] || ""),
          ...item,
        };

        colsRef.current.forEach((c) => {
          if (initialCells[c.id] === undefined) {
            initialCells[c.id] = emptyCell(c.kind);
          }
        });

        const newRow: SheetRow = { id: tempId, cells: initialCells };
        recordPendingNewRow(newRow, kind);
        newRows.push(newRow);

        // Async background Notion creation
        void (async () => {
          try {
            const notionPageId = await createNotionPage(kind, initialCells, nextRank);
            if (notionPageId) {
              for (const [key, edit] of pendingCellEdits.entries()) {
                if (key.startsWith(`${tempId}:`)) {
                  const colId = key.slice(tempId.length + 1);
                  pendingCellEdits.set(`${notionPageId}:${colId}`, edit);
                  pendingCellEdits.delete(key);
                  void writeBackCellToNotion(notionPageId, colId, edit.value);
                }
              }
              removePendingNewRow(tempId);

              rowsRef.current = rowsRef.current.map((r) =>
                r.id === tempId ? { ...r, id: notionPageId } : r,
              );
              setData((d) => ({
                ...d,
                rows: d.rows.map((r) => (r.id === tempId ? { ...r, id: notionPageId } : r)),
              }));
            }
          } catch (err) {
            console.warn("Background Notion import row creation:", err);
          }
        })();
      }

      rowsRef.current = [...currentRows, ...newRows];
      setData((d) => ({
        ...d,
        rows: [...d.rows, ...newRows],
      }));

      return createdIds;
    },
    [kind],
  );

  const reset = useCallback(() => setData(defaultSheet(kind)), [kind]);

  const stats = useMemo(() => {
    const count = (id: string) => data.rows.filter((r) => r.cells[id] === true).length;
    const dmed = count("dmSent");
    const replied = count("replied");
    const closed = count("closed");
    const revenue = data.rows.reduce((s, r) => s + (Number(r.cells["dealValue"]) || 0), 0);
    return { total: data.rows.length, dmed, replied, closed, revenue };
  }, [data.rows]);

  return {
    data,
    hydrated,
    stats,
    updateCell,
    addRow,
    addMultipleRows,
    bulkUpdateStage,
    bulkDeleteRows,
    importRows,
    duplicateRow,
    deleteRow,
    addColumn,
    renameColumn,
    deleteColumn,
    moveColumn,
    reset,
  };
}

export function toCsv(data: SheetData): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const head = ["#", ...data.columns.map((c) => c.label)].map(esc).join(",");
  const body = data.rows
    .map((r, i) =>
      [r.cells["#"] ?? i + 1, ...data.columns.map((c) => r.cells[c.id])].map(esc).join(","),
    )
    .join("\n");
  return `${head}\n${body}`;
}
