/**
 * Notion Integration Service for PULSE
 * Handles fetching, parsing, and syncing database records from Notion into PULSE domain objects.
 * Supports separate Short-Form and Long-Form Notion creator databases.
 */
import type { Channel, Lead, LeadSource, LeadStatus } from "./types";

export interface NotionConfig {
  apiKey: string;
  shortDbId: string; // Database ID for Short-Form creators
  longDbId: string; // Database ID for Long-Form creators
  fundsDbId?: string; // Database ID for Funds & Ledger
  amethystPageId?: string; // Root Page ID for Amethyst workspace
  autoSync?: boolean;
}

export interface SheetColumn {
  id: string;
  label: string;
  kind: string;
  options?: string[];
  width?: number;
}

export interface SheetRow {
  id: string;
  cells: Record<string, string | number | boolean>;
}

const STORAGE_KEY_CONFIG = "pulse_notion_config";
const STORAGE_KEY_LEADS_SHORT = "pulse_notion_leads_short";
const STORAGE_KEY_LEADS_LONG = "pulse_notion_leads_long";
const STORAGE_KEY_LEADS = "pulse_notion_leads";
const STORAGE_KEY_LAST_SYNC = "pulse_notion_last_sync";

export const DEFAULT_NOTION_API_KEY =
  (typeof import.meta !== "undefined" &&
    (import.meta.env?.["VITE_NOTION_API_KEY"] || import.meta.env?.["NOTION_TOKEN"])) ||
  "";
export const DEFAULT_SHORT_DB_ID =
  (typeof import.meta !== "undefined" &&
    (import.meta.env?.["VITE_NOTION_SHORT_DB_ID"] || import.meta.env?.["NOTION_SHORT_DB_ID"])) ||
  "";
export const DEFAULT_LONG_DB_ID =
  (typeof import.meta !== "undefined" &&
    (import.meta.env?.["VITE_NOTION_LONG_DB_ID"] || import.meta.env?.["NOTION_LONG_DB_ID"])) ||
  "";
export const DEFAULT_FUNDS_DB_ID =
  (typeof import.meta !== "undefined" &&
    (import.meta.env?.["VITE_NOTION_FUNDS_DB_ID"] || import.meta.env?.["NOTION_FUNDS_DB_ID"])) ||
  "428e1c55-a63e-801e-9c25-e3d8d9d25fea";
export const DEFAULT_AMETHYST_PAGE_ID =
  (typeof import.meta !== "undefined" &&
    (import.meta.env?.["VITE_NOTION_AMETHYST_PAGE_ID"] ||
      import.meta.env?.["NOTION_AMETHYST_PAGE_ID"])) ||
  "08fe1c55-a63e-8128-97ff-0003439ec238";

export function extractNotionDatabaseId(input: string): string {
  if (!input) return "";
  const trimmed = input.trim();
  const match =
    trimmed.match(/([a-f0-9]{32})/i) ||
    trimmed.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i);
  const rawId = match && match[1] ? match[1].replace(/-/g, "") : trimmed.replace(/-/g, "");
  if (rawId.length === 32) {
    return `${rawId.slice(0, 8)}-${rawId.slice(8, 12)}-${rawId.slice(12, 16)}-${rawId.slice(16, 20)}-${rawId.slice(20)}`;
  }
  return rawId;
}

export function getStoredNotionConfig(): NotionConfig {
  const fallback: NotionConfig = {
    apiKey: DEFAULT_NOTION_API_KEY,
    shortDbId: DEFAULT_SHORT_DB_ID,
    longDbId: DEFAULT_LONG_DB_ID,
    fundsDbId: DEFAULT_FUNDS_DB_ID,
    amethystPageId: DEFAULT_AMETHYST_PAGE_ID,
    autoSync: true,
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotionConfig>;
      return {
        apiKey: parsed.apiKey || DEFAULT_NOTION_API_KEY,
        shortDbId: parsed.shortDbId || (parsed as any).databaseId || DEFAULT_SHORT_DB_ID,
        longDbId: parsed.longDbId || DEFAULT_LONG_DB_ID,
        fundsDbId: parsed.fundsDbId ?? DEFAULT_FUNDS_DB_ID,
        amethystPageId: parsed.amethystPageId ?? DEFAULT_AMETHYST_PAGE_ID,
        autoSync: parsed.autoSync ?? true,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveNotionConfig(config: NotionConfig): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
}

export function getStoredNotionLeads(): Lead[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LEADS);
    return raw ? (JSON.parse(raw) as Lead[]) : null;
  } catch {
    return null;
  }
}

export function saveStoredNotionLeads(leads: Lead[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY_LEADS, JSON.stringify(leads));
  localStorage.setItem(STORAGE_KEY_LAST_SYNC, new Date().toISOString());
}

export function getLastSyncTime(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(STORAGE_KEY_LAST_SYNC);
}

/**
 * Robust helper to extract plain text from ANY Notion property type (title, rich_text, select, status, formula, url, email, people)
 */
function extractPropText(props: Record<string, any>, candidateNames: string[]): string {
  if (!props) return "";
  const propKeys = Object.keys(props);

  // 1. Try case-insensitive candidate names matching
  for (const name of candidateNames) {
    const matchedKey = propKeys.find((k) => k.trim().toLowerCase() === name.trim().toLowerCase());
    if (matchedKey && props[matchedKey]) {
      const p = props[matchedKey];
      if (p.type === "title" && p.title?.length > 0) {
        const txt = p.title.map((t: any) => t.plain_text || t.text?.content || "").join("");
        if (txt.trim()) return txt.trim();
      }
      if (p.type === "rich_text" && p.rich_text?.length > 0) {
        const txt = p.rich_text.map((t: any) => t.plain_text || t.text?.content || "").join("");
        if (txt.trim()) return txt.trim();
      }
      if (p.type === "select" && p.select?.name) return p.select.name.trim();
      if (p.type === "status" && p.status?.name) return p.status.name.trim();
      if (p.type === "formula" && p.formula?.string) return p.formula.string.trim();
      if (p.type === "url" && p.url) return p.url.trim();
      if (p.type === "email" && p.email) return p.email.trim();
      if (p.type === "people" && p.people?.[0]?.name) return p.people[0].name.trim();
    }
  }

  // 2. Fallback: Search for any property of type 'title' in the database!
  for (const k of propKeys) {
    const p = props[k];
    if (p.type === "title" && p.title?.length > 0) {
      const txt = p.title.map((t: any) => t.plain_text || t.text?.content || "").join("");
      if (txt.trim()) return txt.trim();
    }
  }

  return "";
}

/**
 * Robust helper to extract a number from ANY Notion property type (number, formula, rich_text, title)
 */
function extractPropNumber(props: Record<string, any>, candidateNames: string[]): number | null {
  if (!props) return null;
  const propKeys = Object.keys(props);

  for (const name of candidateNames) {
    const matchedKey = propKeys.find((k) => k.trim().toLowerCase() === name.trim().toLowerCase());
    if (matchedKey && props[matchedKey]) {
      const p = props[matchedKey];
      if (p.type === "number" && p.number !== undefined && p.number !== null) {
        return Number(p.number);
      }
      if (p.type === "formula" && p.formula?.number !== undefined && p.formula.number !== null) {
        return Number(p.formula.number);
      }
      const rawText = extractPropText(props, [name]);
      if (rawText) {
        const cleaned = rawText.replace(/[^0-9.]/g, "");
        const parsed = parseFloat(cleaned);
        if (!isNaN(parsed)) return parsed;
      }
    }
  }
  return null;
}

/**
 * Robust helper to extract a boolean checkbox from ANY Notion property type
 */
function extractPropCheckbox(props: Record<string, any>, candidateNames: string[]): boolean | null {
  if (!props) return null;
  const propKeys = Object.keys(props);

  for (const name of candidateNames) {
    const matchedKey = propKeys.find((k) => k.trim().toLowerCase() === name.trim().toLowerCase());
    if (matchedKey && props[matchedKey]) {
      const p = props[matchedKey];
      if (p.type === "checkbox" && p.checkbox !== undefined && p.checkbox !== null) {
        return Boolean(p.checkbox);
      }
      if (p.type === "formula" && p.formula?.boolean !== undefined && p.formula.boolean !== null) {
        return Boolean(p.formula.boolean);
      }
    }
  }
  return null;
}

/**
 * Parses a Notion page object into a PULSE Lead object (for Leads page and Dashboard)
 */
function parseNotionPageToLead(page: any, kind: "short" | "long", index: number): Lead {
  const props = page.properties || {};

  const extractedName = extractPropText(props, [
    "Creator",
    "Name",
    "Title",
    "Lead",
    "Creator Name",
    "Lead Name",
    "Page",
  ]);
  const name = extractedName || `Lead #${index + 1}`;

  const extractedCompany = extractPropText(props, [
    "Company",
    "Organization",
    "Niche",
    "Format",
    "Category",
  ]);
  const company =
    extractedCompany || (kind === "short" ? "Short-Form Creator" : "Long-Form Creator");

  const emailProp =
    props.Email ||
    props["Email Address"] ||
    Object.values(props).find((p: any) => p.type === "email");
  let email = `${name.toLowerCase().replace(/\s+/g, ".")}@creator.com`;
  if (emailProp?.email) {
    email = emailProp.email;
  } else {
    const extractedEmail = extractPropText(props, ["Email", "Email Address", "Contact Email"]);
    if (extractedEmail && extractedEmail.includes("@")) email = extractedEmail;
  }

  const extractedChannel = extractPropText(props, ["Platform", "Channel", "Source"]);
  let channel: Channel = kind === "short" ? "Instagram" : "Email";
  if (["Instagram", "Email", "LinkedIn", "X", "WhatsApp", "Other"].includes(extractedChannel)) {
    channel = extractedChannel as Channel;
  } else if (
    extractedChannel.toLowerCase().includes("tiktok") ||
    extractedChannel.toLowerCase().includes("reels")
  ) {
    channel = "Instagram";
  } else if (extractedChannel.toLowerCase().includes("youtube")) {
    channel = "Email";
  }

  const extractedRawStatus = extractPropText(props, ["Status", "Stage", "Outreach Stage"]);
  let status: LeadStatus = "Contacted";
  const validStatuses: LeadStatus[] = [
    "New",
    "Contacted",
    "Follow-up",
    "Replied",
    "Positive",
    "Call Booked",
    "Negotiating",
    "Won",
    "Lost",
  ];
  const matchedStatus = validStatuses.find(
    (s) => s.toLowerCase() === extractedRawStatus.toLowerCase(),
  );
  if (matchedStatus) {
    status = matchedStatus;
  } else if (extractedRawStatus === "In talks") {
    status = "Negotiating";
  } else if (extractedRawStatus === "Closed") {
    status = "Won";
  } else if (extractedRawStatus === "Passed") {
    status = "Lost";
  } else if (extractedRawStatus === "DM sent") {
    status = "Contacted";
  }

  const extractedValue = extractPropNumber(props, [
    "Deal ($)",
    "Value",
    "Amount",
    "Deal Value",
    "Revenue",
  ]);
  const value = extractedValue !== null ? extractedValue : 2500;

  const extractedHandle = extractPropText(props, [
    "Handle",
    "Social Handle",
    "Instagram",
    "TikTok",
    "YouTube",
  ]);
  const handle = extractedHandle || `@${name.toLowerCase().replace(/\s+/g, "")}`;

  const createdDate = page.created_time
    ? page.created_time.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const dateProp = props["Last touch"] || props.Date || props["Last Contact"];
  const lastContact = dateProp?.date?.start || createdDate;
  const lastReply = ["Replied", "Positive", "Call Booked", "Negotiating", "Won"].includes(status)
    ? lastContact
    : null;

  return {
    id: page.id || `notion_${kind}_${index}`,
    name,
    company,
    email,
    handle,
    channel,
    status,
    campaignId: kind === "short" ? "c_short" : "c_long",
    ownerId: "u_satyam",
    source: "Manual" as LeadSource,
    location: "Global",
    value,
    lastContact,
    lastReply,
    createdAt: createdDate,
  };
}

/**
 * Parses a Notion page object into a Creator Sheet Row (for Short-Form / Long-Form Creator Sheet pages)
 */
function parseNotionPageToSheetRow(page: any, kind: "short" | "long", index: number): SheetRow {
  const props = page.properties || {};

  const extractedCreator = extractPropText(props, [
    "Creator",
    "Name",
    "Title",
    "Lead",
    "Creator Name",
    "Lead Name",
    "Page",
  ]);
  const creator = extractedCreator || `Creator #${index + 1}`;

  const extractedHandle = extractPropText(props, [
    "Handle",
    "Social Handle",
    "Instagram",
    "TikTok",
    "YouTube",
    "Twitter",
    "X",
    "Social",
  ]);
  const handle = extractedHandle || `@${creator.toLowerCase().replace(/\s+/g, "")}`;

  const defaultPlatform = kind === "short" ? "Instagram" : "YouTube";
  const extractedPlatform = extractPropText(props, [
    "Platform",
    "Channel",
    "Source",
    "Type",
    "Format",
  ]);
  const platform = extractedPlatform || defaultPlatform;

  const defaultNiche = kind === "short" ? "Fitness" : "Business";
  const extractedNiche = extractPropText(props, [
    "Niche",
    "Category",
    "Genre",
    "Topic",
    "Industry",
  ]);
  const niche = extractedNiche || defaultNiche;

  const extractedFollowers = extractPropNumber(props, [
    "Followers",
    "Subscribers",
    "Audience",
    "Audience Size",
    "Size",
    "Subs",
    "Follower Count",
  ]);
  const followers = extractedFollowers !== null ? extractedFollowers : 100000;

  const extractedStage = extractPropText(props, [
    "Stage",
    "Status",
    "Outreach Stage",
    "Pipeline Stage",
    "State",
  ]);
  let stage = "Not contacted";
  const validStages = ["Not contacted", "DM sent", "Replied", "In talks", "Closed", "Passed"];
  const matchedStage = validStages.find((s) => s.toLowerCase() === extractedStage.toLowerCase());
  if (matchedStage) stage = matchedStage;

  const extractedDm = extractPropCheckbox(props, ["DM'd", "DM Sent", "DMd", "Contacted", "DM"]);
  const extractedRep = extractPropCheckbox(props, ["Replied", "Reply", "Response"]);
  const extractedCls = extractPropCheckbox(props, ["Closed", "Won", "Done", "Deal Closed"]);

  let dmSent = extractedDm !== null ? extractedDm : stage !== "Not contacted";
  let replied =
    extractedRep !== null ? extractedRep : ["Replied", "In talks", "Closed"].includes(stage);
  const closed = extractedCls !== null ? extractedCls : stage === "Closed";

  // Reconcile flags and stage coherently
  if (closed) {
    dmSent = true;
    replied = true;
    if (stage === "Not contacted" || stage === "DM sent") stage = "Closed";
  } else if (replied) {
    dmSent = true;
    if (stage === "Not contacted") stage = "Replied";
  } else if (dmSent) {
    if (stage === "Not contacted") stage = "DM sent";
  } else {
    if (stage !== "Not contacted" && stage !== "Passed") stage = "Not contacted";
  }

  const extractedDeal = extractPropNumber(props, [
    "Deal ($)",
    "Deal",
    "Value",
    "Amount",
    "Deal Value",
    "Revenue",
  ]);
  const dealValue = extractedDeal !== null ? extractedDeal : 0;

  const createdDate = page.created_time
    ? page.created_time.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const extractedDate = extractPropText(props, [
    "Last touch",
    "Date",
    "Last Contact",
    "Touchpoint",
  ]);
  const dateProp = props["Last touch"] || props.Date || props["Last Contact"];
  const lastTouch = dateProp?.date?.start || extractedDate || createdDate;

  const extractedOwner = extractPropText(props, [
    "Owner",
    "Assignee",
    "Person",
    "Lead Owner",
    "Member",
  ]);
  const owner = extractedOwner || "Satyam";

  const extractedRank = extractPropNumber(props, ["#", "No.", "Rank", "Index"]);
  const rank = extractedRank !== null && extractedRank > 0 ? extractedRank : index + 1;

  const notes = extractPropText(props, [
    "Notes",
    "Description",
    "Details",
    "Comment",
    "Comments",
    "Summary",
  ]);

  return {
    id: page.id || `notion_creator_${kind}_${index}`,
    cells: {
      "#": rank,
      creator,
      handle,
      platform,
      niche,
      followers,
      stage,
      dmSent,
      replied,
      closed,
      dealValue,
      lastTouch,
      owner,
      notes,
    },
  };
}

/**
 * Unified Notion API Fetch Helper
 * Tries local server proxy (/api/notion), direct Notion API, and CORS proxy fallbacks.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 12000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function performNotionFetch(
  normalizedPath: string,
  options: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: any; apiKey?: string },
  headers: Record<string, string>,
  bodyStr: string | undefined,
): Promise<{ ok: boolean; status: number; data?: any; errorText?: string }> {
  // 1. Try Vercel Serverless / Edge Function (/api/notion?path=...)
  try {
    const res = await fetchWithTimeout(
      `/api/notion?path=${encodeURIComponent(normalizedPath)}`,
      {
        method: options.method,
        headers,
        body: bodyStr || null,
      },
    );
    if (res.ok) {
      const data = await res.json();
      return { ok: true, status: res.status, data };
    }
    const errText = await res.text();
    if (res.status !== 404 && res.status !== 405) {
      return { ok: false, status: res.status, errorText: errText };
    }
  } catch {}

  // 2. Try local server proxy (/api/notion/...)
  try {
    const res = await fetchWithTimeout(`/api/notion${normalizedPath}`, {
      method: options.method,
      headers,
      body: bodyStr || null,
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, status: res.status, data };
    }
    const errText = await res.text();
    if (res.status !== 404 && res.status !== 405) {
      return { ok: false, status: res.status, errorText: errText };
    }
  } catch {}

  // 3. Direct Notion API
  try {
    const res = await fetchWithTimeout(`https://api.notion.com/v1${normalizedPath}`, {
      method: options.method,
      headers,
      body: bodyStr || null,
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, status: res.status, data };
    }
    const errText = await res.text();
    return { ok: false, status: res.status, errorText: errText };
  } catch {}

  // 4. CORS Proxy Fallback #1
  try {
    const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(`https://api.notion.com/v1${normalizedPath}`)}`;
    const res = await fetchWithTimeout(proxyUrl, {
      method: options.method,
      headers,
      body: bodyStr || null,
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, status: res.status, data };
    }
  } catch {}

  // 5. CORS Proxy Fallback #2
  try {
    const target = `https://api.notion.com/v1${normalizedPath}`;
    const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`;
    const res = await fetchWithTimeout(proxyUrl, {
      method: options.method,
      headers,
      body: bodyStr || null,
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, status: res.status, data };
    }
    const errText = await res.text();
    return { ok: false, status: res.status, errorText: errText };
  } catch (err: any) {
    return { ok: false, status: 500, errorText: err.message || String(err) };
  }
}

export async function callNotionApi(
  path: string,
  options: { method: "GET" | "POST" | "PATCH" | "DELETE"; body?: any; apiKey?: string },
): Promise<{ ok: boolean; status: number; data?: any; errorText?: string }> {
  const config = getStoredNotionConfig();
  const apiKey = (options.apiKey || config.apiKey || DEFAULT_NOTION_API_KEY).trim();

  if (!apiKey) {
    return {
      ok: false,
      status: 401,
      errorText:
        "Notion API token is not configured. Please add your integration key in .env.local or on the Integrations page.",
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Notion-Version": "2022-06-28",
    "Content-Type": "application/json",
  };

  const bodyStr = options.body ? JSON.stringify(options.body) : undefined;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await performNotionFetch(normalizedPath, options, headers, bodyStr);
    if (result.status !== 429 || attempt === 1) {
      return result;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }

  return performNotionFetch(normalizedPath, options, headers, bodyStr);
}

/**
 * Sorts Notion database pages strictly by # rank ascending (1, 2, 3...)
 * Fallback to creation time ascending if ranks are missing or identical.
 */
export function sortNotionPagesByRank(pages: any[]): any[] {
  if (!Array.isArray(pages)) return [];
  return [...pages].sort((a: any, b: any) => {
    if (!a || !b) return 0;
    const aNum = extractPropNumber(a.properties, ["#", "No.", "Rank", "Index"]);
    const bNum = extractPropNumber(b.properties, ["#", "No.", "Rank", "Index"]);

    // Both have valid positive numbers -> sort by rank ascending (1, 2, 3...)
    if (aNum !== null && bNum !== null && aNum > 0 && bNum > 0) {
      if (aNum !== bNum) return aNum - bNum;
    }
    // If only one has a valid positive rank, that one comes first
    if (aNum !== null && aNum > 0 && (bNum === null || bNum <= 0)) return -1;
    if (bNum !== null && bNum > 0 && (aNum === null || aNum <= 0)) return 1;

    // Fallback: sort strictly by creation time ascending (oldest first)
    const timeA = new Date(a.created_time || 0).getTime();
    const timeB = new Date(b.created_time || 0).getTime();
    return timeA - timeB;
  });
}

/**
 * Fetch database pages directly from Notion API
 */
export async function queryNotionDbRaw(apiKey: string, databaseId: string): Promise<any[]> {
  const cleanedDbId = extractNotionDatabaseId(databaseId);
  if (!cleanedDbId) return [];

  const res = await callNotionApi(`/databases/${cleanedDbId}/query`, {
    method: "POST",
    body: {
      page_size: 100,
    },
    apiKey,
  });

  if (res.ok && res.data) {
    const rawResults = res.data.results || [];
    return sortNotionPagesByRank(rawResults);
  }
  throw new Error(
    `Notion API Error (${res.status}): ${res.errorText || "Failed to query database"}`,
  );
}

function buildSheetData(kind: "short" | "long", rows: SheetRow[]) {
  const platformCol =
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

  const nicheCol =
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

  const columns = [
    { id: "creator", label: "Creator", kind: "text", width: 200 },
    { id: "handle", label: "Handle", kind: "text", width: 150 },
    platformCol,
    nicheCol,
    { id: "followers", label: kind === "short" ? "Followers" : "Subscribers", kind: "number" },
    {
      id: "stage",
      label: "Stage",
      kind: "select",
      options: ["Not contacted", "DM sent", "Replied", "In talks", "Closed", "Passed"],
      width: 190,
    },
    { id: "dmSent", label: "DM'd", kind: "check" },
    { id: "replied", label: "Replied", kind: "check" },
    { id: "closed", label: "Closed", kind: "check" },
    { id: "dealValue", label: "Deal ($)", kind: "number" },
    { id: "lastTouch", label: "Last touch", kind: "date", width: 140 },
    { id: "owner", label: "Owner", kind: "text" },
    { id: "notes", label: "Notes", kind: "text", width: 240 },
  ];
  return { columns, rows };
}

/**
 * High-level sync function to pull Short-Form and Long-Form Notion databases and populate both Creator Sheets and combined Leads
 */
export async function syncNotionDatabases(
  config: NotionConfig,
): Promise<{ shortCount: number; longCount: number; totalLeads: number }> {
  let shortLeads: Lead[] = [];
  let longLeads: Lead[] = [];

  let shortRows: SheetRow[] = [];
  let longRows: SheetRow[] = [];

  let shortError: string | null = null;
  let longError: string | null = null;

  // 1. Sync Short-Form DB if specified
  if (config.shortDbId) {
    try {
      const rawPages = await queryNotionDbRaw(config.apiKey, config.shortDbId);
      const pages = sortNotionPagesByRank(rawPages);
      shortLeads = pages.map((p, i) => parseNotionPageToLead(p, "short", i));
      shortRows = pages.map((p, i) => parseNotionPageToSheetRow(p, "short", i));
      shortRows.sort((a, b) => (Number(a.cells["#"]) || 0) - (Number(b.cells["#"]) || 0));

      if (typeof window !== "undefined") {
        localStorage.setItem(STORAGE_KEY_LEADS_SHORT, JSON.stringify(shortLeads));
        const sheetData = buildSheetData("short", shortRows);
        localStorage.setItem("pulse-creator-sheet-short", JSON.stringify(sheetData));
      }
    } catch (err: any) {
      console.error("Short-Form DB sync error:", err);
      shortError = err.message || String(err);
    }
  }

  // 2. Sync Long-Form DB if specified
  if (config.longDbId) {
    try {
      const rawPages = await queryNotionDbRaw(config.apiKey, config.longDbId);
      const pages = sortNotionPagesByRank(rawPages);
      longLeads = pages.map((p, i) => parseNotionPageToLead(p, "long", i));
      longRows = pages.map((p, i) => parseNotionPageToSheetRow(p, "long", i));
      longRows.sort((a, b) => (Number(a.cells["#"]) || 0) - (Number(b.cells["#"]) || 0));

      if (typeof window !== "undefined") {
        localStorage.setItem(STORAGE_KEY_LEADS_LONG, JSON.stringify(longLeads));
        const sheetData = buildSheetData("long", longRows);
        localStorage.setItem("pulse-creator-sheet-long", JSON.stringify(sheetData));
      }
    } catch (err: any) {
      console.error("Long-Form DB sync error:", err);
      longError = err.message || String(err);
    }
  }

  if (shortError && longError) {
    throw new Error(`Sync failed. Short-Form: ${shortError}. Long-Form: ${longError}`);
  }

  // 3. Combine both into master leads list for /leads and /dashboard
  const combinedLeads = [...shortLeads, ...longLeads];
  if (!shortError || !longError) {
    saveStoredNotionLeads(combinedLeads);
  }

  saveNotionConfig(config);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("pulse-notion-synced", {
        detail: {
          shortRows,
          longRows,
          shortLeads,
          longLeads,
        },
      }),
    );
  }

  return {
    shortCount: shortLeads.length,
    longCount: longLeads.length,
    totalLeads: combinedLeads.length,
  };
}

/**
 * Write-back handler for 2-Way Notion Sync.
 * Updates a page property in Notion live when edited inside Outreach Pulse.
 */
export async function updateNotionPageProperties(
  pageId: string,
  properties: Record<string, any>,
): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !pageId) return false;

  const cleanPageId = pageId
    .replace(/notion_creator_short_|notion_creator_long_|notion_short_|notion_long_|notion_/g, "")
    .trim();
  if (
    !cleanPageId ||
    cleanPageId.startsWith("uid_") ||
    cleanPageId.startsWith("temp_") ||
    cleanPageId.startsWith("seed_")
  )
    return false;

  const res = await callNotionApi(`/pages/${cleanPageId}`, {
    method: "PATCH",
    body: { properties },
    apiKey: config.apiKey,
  });

  return res.ok;
}

export async function archiveNotionPage(pageId: string): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !pageId) return false;

  const cleanPageId = pageId
    .replace(/notion_creator_short_|notion_creator_long_|notion_short_|notion_long_|notion_/g, "")
    .trim();
  if (
    !cleanPageId ||
    cleanPageId.startsWith("uid_") ||
    cleanPageId.startsWith("temp_") ||
    cleanPageId.startsWith("seed_")
  )
    return false;

  const res = await callNotionApi(`/pages/${cleanPageId}`, {
    method: "PATCH",
    body: { archived: true },
    apiKey: config.apiKey,
  });

  return res.ok;
}

export async function createNotionPage(
  kind: "short" | "long",
  initialCells: Record<string, any>,
  rowIndex?: number,
): Promise<string | null> {
  const config = getStoredNotionConfig();
  if (!config.apiKey) return null;

  const dbId = kind === "short" ? config.shortDbId : config.longDbId;
  const cleanedDbId = extractNotionDatabaseId(dbId);
  if (!cleanedDbId) return null;

  // Fetch database details to find title property key
  const getRes = await callNotionApi(`/databases/${cleanedDbId}`, {
    method: "GET",
    apiKey: config.apiKey,
  });
  const existingProps = getRes.ok ? getRes.data?.properties || {} : {};
  const titleKey =
    Object.keys(existingProps).find((k) => existingProps[k]?.type === "title") || "Name";

  const creatorName = String(initialCells?.["creator"] || "New Creator");
  const handleVal = String(initialCells?.["handle"] || "@newcreator");
  const platformVal = String(
    initialCells?.["platform"] || (kind === "short" ? "Instagram" : "YouTube"),
  );
  const nicheVal = String(initialCells?.["niche"] || (kind === "short" ? "Fitness" : "Business"));
  const followersVal = Number(initialCells?.["followers"] || 100000);
  const stageVal = String(initialCells?.["stage"] || "Not contacted");
  const dmSentVal = Boolean(initialCells?.["dmSent"]);
  const repliedVal = Boolean(initialCells?.["replied"]);
  const closedVal = Boolean(initialCells?.["closed"]);
  const dealVal = Number(initialCells?.["dealValue"] || 0);
  const lastTouchVal = String(initialCells?.["lastTouch"] || new Date().toISOString().slice(0, 10));
  const ownerVal = String(initialCells?.["owner"] || "Satyam");
  const notesVal = String(initialCells?.["notes"] || "");

  const propertiesPayload: Record<string, any> = {};

  const isTitleHandle = titleKey.toLowerCase().includes("handle");

  if (isTitleHandle) {
    // Handle is the title property in Notion
    propertiesPayload[titleKey] = { title: [{ text: { content: handleVal } }] };
    if (existingProps["Creator"]?.type === "rich_text") {
      propertiesPayload["Creator"] = { rich_text: [{ text: { content: creatorName } }] };
    }
    if (existingProps["Name"]?.type === "rich_text") {
      propertiesPayload["Name"] = { rich_text: [{ text: { content: creatorName } }] };
    }
  } else {
    // Creator/Name is the title property in Notion
    propertiesPayload[titleKey] = { title: [{ text: { content: creatorName } }] };
    if (existingProps["Creator"]?.type === "rich_text" && titleKey !== "Creator") {
      propertiesPayload["Creator"] = { rich_text: [{ text: { content: creatorName } }] };
    }
    if (existingProps["Handle"]?.type === "rich_text") {
      propertiesPayload["Handle"] = { rich_text: [{ text: { content: handleVal } }] };
    } else if (existingProps["Social Handle"]?.type === "rich_text") {
      propertiesPayload["Social Handle"] = { rich_text: [{ text: { content: handleVal } }] };
    }
  }

  // Populate # or No. column if present in Notion database
  if (rowIndex !== undefined && rowIndex !== null) {
    if (existingProps["#"]?.type === "number") {
      propertiesPayload["#"] = { number: rowIndex };
    } else if (existingProps["No."]?.type === "number") {
      propertiesPayload["No."] = { number: rowIndex };
    } else if (existingProps["Rank"]?.type === "number") {
      propertiesPayload["Rank"] = { number: rowIndex };
    } else if (existingProps["Index"]?.type === "number") {
      propertiesPayload["Index"] = { number: rowIndex };
    }
  }

  if (existingProps["Platform"]?.type === "select") {
    propertiesPayload["Platform"] = { select: { name: platformVal } };
  } else if (existingProps["Channel"]?.type === "select") {
    propertiesPayload["Channel"] = { select: { name: platformVal } };
  }

  if (existingProps["Niche"]?.type === "select") {
    propertiesPayload["Niche"] = { select: { name: nicheVal } };
  } else if (existingProps["Category"]?.type === "select") {
    propertiesPayload["Category"] = { select: { name: nicheVal } };
  }

  if (existingProps["Stage"]) {
    if (existingProps["Stage"].type === "status") {
      propertiesPayload["Stage"] = { status: { name: stageVal } };
    } else if (existingProps["Stage"].type === "select") {
      propertiesPayload["Stage"] = { select: { name: stageVal } };
    }
  } else if (existingProps["Status"]) {
    if (existingProps["Status"].type === "status") {
      propertiesPayload["Status"] = { status: { name: stageVal } };
    } else if (existingProps["Status"].type === "select") {
      propertiesPayload["Status"] = { select: { name: stageVal } };
    }
  }

  if (existingProps["Followers"]?.type === "number") {
    propertiesPayload["Followers"] = { number: followersVal };
  } else if (existingProps["Subscribers"]?.type === "number") {
    propertiesPayload["Subscribers"] = { number: followersVal };
  }

  if (existingProps["DM'd"]?.type === "checkbox") {
    propertiesPayload["DM'd"] = { checkbox: dmSentVal };
  }
  if (existingProps["Replied"]?.type === "checkbox") {
    propertiesPayload["Replied"] = { checkbox: repliedVal };
  }
  if (existingProps["Closed"]?.type === "checkbox") {
    propertiesPayload["Closed"] = { checkbox: closedVal };
  }

  if (existingProps["Deal ($)"]?.type === "number") {
    propertiesPayload["Deal ($)"] = { number: dealVal };
  } else if (existingProps["Deal"]?.type === "number") {
    propertiesPayload["Deal"] = { number: dealVal };
  } else if (existingProps["Value"]?.type === "number") {
    propertiesPayload["Value"] = { number: dealVal };
  }

  if (existingProps["Last touch"]?.type === "date") {
    propertiesPayload["Last touch"] = { date: { start: lastTouchVal } };
  } else if (existingProps["Date"]?.type === "date") {
    propertiesPayload["Date"] = { date: { start: lastTouchVal } };
  }

  if (existingProps["Owner"]?.type === "rich_text") {
    propertiesPayload["Owner"] = { rich_text: [{ text: { content: ownerVal } }] };
  }

  if (notesVal && existingProps["Notes"]?.type === "rich_text") {
    propertiesPayload["Notes"] = { rich_text: [{ text: { content: notesVal } }] };
  }

  const res = await callNotionApi("/pages", {
    method: "POST",
    body: {
      parent: { database_id: cleanedDbId },
      properties: propertiesPayload,
    },
    apiKey: config.apiKey,
  });

  if (res.ok && res.data?.id) {
    return res.data.id;
  }
  console.warn("Failed to create Notion page:", res.errorText);
  return null;
}

export async function writeBackCellToNotion(
  rowId: string,
  colId: string,
  value: any,
): Promise<boolean> {
  if (!rowId || rowId.startsWith("uid_") || rowId.startsWith("temp_") || rowId.startsWith("seed_"))
    return false;

  const candidatePayloads: Record<string, any>[] = [];

  switch (colId.toLowerCase()) {
    case "#":
    case "num":
    case "index":
    case "rank":
      candidatePayloads.push({ "#": { number: Number(value) || 0 } });
      candidatePayloads.push({ "No.": { number: Number(value) || 0 } });
      candidatePayloads.push({ Rank: { number: Number(value) || 0 } });
      candidatePayloads.push({ Index: { number: Number(value) || 0 } });
      break;
    case "creator":
    case "name":
      candidatePayloads.push({ Name: { title: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({ Creator: { title: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({ Lead: { title: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({ Title: { title: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({ Name: { rich_text: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({ Creator: { rich_text: [{ text: { content: String(value) } }] } });
      break;
    case "stage":
    case "status":
      candidatePayloads.push({ Stage: { status: { name: String(value) } } });
      candidatePayloads.push({ Stage: { select: { name: String(value) } } });
      candidatePayloads.push({ Status: { status: { name: String(value) } } });
      candidatePayloads.push({ Status: { select: { name: String(value) } } });
      break;
    case "dmsent":
    case "dm":
      candidatePayloads.push({ "DM'd": { checkbox: Boolean(value) } });
      candidatePayloads.push({ "DM Sent": { checkbox: Boolean(value) } });
      candidatePayloads.push({ DMd: { checkbox: Boolean(value) } });
      break;
    case "replied":
      candidatePayloads.push({ Replied: { checkbox: Boolean(value) } });
      break;
    case "closed":
      candidatePayloads.push({ Closed: { checkbox: Boolean(value) } });
      break;
    case "dealvalue":
    case "deal":
    case "value":
      candidatePayloads.push({ "Deal ($)": { number: Number(value) || 0 } });
      candidatePayloads.push({ Value: { number: Number(value) || 0 } });
      candidatePayloads.push({ Amount: { number: Number(value) || 0 } });
      break;
    case "notes":
      candidatePayloads.push({ Notes: { rich_text: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({
        Description: { rich_text: [{ text: { content: String(value) } }] },
      });
      break;
    case "handle":
      candidatePayloads.push({ Handle: { rich_text: [{ text: { content: String(value) } }] } });
      candidatePayloads.push({
        "Social Handle": { rich_text: [{ text: { content: String(value) } }] },
      });
      candidatePayloads.push({ Handle: { title: [{ text: { content: String(value) } }] } });
      break;
    case "platform":
      candidatePayloads.push({ Platform: { select: { name: String(value) } } });
      candidatePayloads.push({ Channel: { select: { name: String(value) } } });
      break;
    case "niche":
      candidatePayloads.push({ Niche: { select: { name: String(value) } } });
      candidatePayloads.push({ Category: { select: { name: String(value) } } });
      break;
    case "owner":
      candidatePayloads.push({ Owner: { rich_text: [{ text: { content: String(value) } }] } });
      break;
    case "followers":
    case "subscribers":
      candidatePayloads.push({ Followers: { number: Number(value) || 0 } });
      candidatePayloads.push({ Subscribers: { number: Number(value) || 0 } });
      break;
    case "lasttouch":
    case "date":
      if (value) {
        candidatePayloads.push({ "Last touch": { date: { start: String(value) } } });
        candidatePayloads.push({ Date: { date: { start: String(value) } } });
      }
      break;
  }

  for (const props of candidatePayloads) {
    const success = await updateNotionPageProperties(rowId, props);
    if (success) return true;
  }

  return false;
}

/**
 * Updates Notion Database Column Headings and Select Options in Notion
 * to match Outreach Pulse creator sheet schemas automatically.
 */
export async function alignNotionDatabaseSchemas(
  customConfig?: NotionConfig,
  kind: "short" | "long" | "both" = "both",
): Promise<{
  shortSuccess: boolean;
  longSuccess: boolean;
  shortError?: string;
  longError?: string;
}> {
  const config = customConfig || getStoredNotionConfig();
  if (!config.apiKey)
    return { shortSuccess: false, longSuccess: false, shortError: "Missing API Key" };

  const updateDbSchema = async (
    dbId: string,
    sheetKind: "short" | "long",
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanedDbId = extractNotionDatabaseId(dbId);
    if (!cleanedDbId) return { success: false, error: "Invalid Database ID" };

    const getRes = await callNotionApi(`/databases/${cleanedDbId}`, {
      method: "GET",
      apiKey: config.apiKey,
    });
    if (!getRes.ok) {
      return {
        success: false,
        error: `Could not fetch database details (${getRes.status}): ${getRes.errorText}`,
      };
    }

    const existingProps = getRes.data?.properties || {};
    const existingTitleKey = Object.keys(existingProps).find(
      (k) => existingProps[k]?.type === "title",
    );

    const platformOptions =
      sheetKind === "short"
        ? [{ name: "Instagram" }, { name: "TikTok" }, { name: "YouTube Shorts" }, { name: "X" }]
        : [{ name: "YouTube" }, { name: "Podcast" }, { name: "Twitch" }, { name: "Newsletter" }];

    const nicheOptions =
      sheetKind === "short"
        ? [
            { name: "Fitness" },
            { name: "Finance" },
            { name: "Comedy" },
            { name: "Beauty" },
            { name: "Tech" },
          ]
        : [
            { name: "Business" },
            { name: "Education" },
            { name: "Tech Review" },
            { name: "Interview" },
            { name: "Documentary" },
          ];

    const propertiesPayload: Record<string, any> = {};

    const addSafeProp = (
      key: string,
      desiredType: "rich_text" | "select" | "number" | "checkbox" | "date",
      extra?: any,
    ) => {
      const existing = existingProps[key];

      if (existing) {
        if (existing.type === "title" || key === existingTitleKey) return; // Do not touch title

        if (existing.type === desiredType) {
          if (desiredType === "select" && extra?.options) {
            propertiesPayload[key] = { select: { options: extra.options } };
          } else if (desiredType === "number" && extra?.format) {
            propertiesPayload[key] = { number: { format: extra.format } };
          } else {
            propertiesPayload[key] = { [desiredType]: {} };
          }
        } else {
          // If existing type differs, preserve existing type to prevent Notion 400 error
          propertiesPayload[key] = { [existing.type]: {} };
        }
        return;
      }

      // If property does not exist in Notion DB yet, create it!
      if (desiredType === "select") {
        propertiesPayload[key] = { select: { options: extra?.options || [] } };
      } else if (desiredType === "number") {
        propertiesPayload[key] = { number: { format: extra?.format || "number" } };
      } else {
        propertiesPayload[key] = { [desiredType]: {} };
      }
    };

    if (existingTitleKey !== "Creator" && !existingProps["Creator"]) {
      addSafeProp("Creator", "rich_text");
    }

    addSafeProp("#", "number", { format: "number" });
    addSafeProp("Handle", "rich_text");
    addSafeProp("Platform", "select", { options: platformOptions });
    addSafeProp("Niche", "select", { options: nicheOptions });
    if (sheetKind === "short") {
      addSafeProp("Followers", "number", { format: "number" });
    } else {
      addSafeProp("Subscribers", "number", { format: "number" });
    }
    addSafeProp("Stage", "select", {
      options: [
        { name: "Not contacted" },
        { name: "DM sent" },
        { name: "Replied" },
        { name: "In talks" },
        { name: "Closed" },
        { name: "Passed" },
      ],
    });
    addSafeProp("DM'd", "checkbox");
    addSafeProp("Replied", "checkbox");
    addSafeProp("Closed", "checkbox");
    addSafeProp("Deal ($)", "number", { format: "dollar" });
    addSafeProp("Last touch", "date");
    addSafeProp("Owner", "rich_text");
    addSafeProp("Notes", "rich_text");

    const patchRes = await callNotionApi(`/databases/${cleanedDbId}`, {
      method: "PATCH",
      body: { properties: propertiesPayload },
      apiKey: config.apiKey,
    });

    if (patchRes.ok) return { success: true };
    return {
      success: false,
      error: `PATCH Error (${patchRes.status}): ${patchRes.errorText || "Failed database update"}`,
    };
  };

  let shortSuccess = false;
  let longSuccess = false;
  let shortError: string | undefined;
  let longError: string | undefined;

  if ((kind === "short" || kind === "both") && config.shortDbId) {
    const res = await updateDbSchema(config.shortDbId, "short");
    shortSuccess = res.success;
    shortError = res.error;
  }

  if ((kind === "long" || kind === "both") && config.longDbId) {
    const res = await updateDbSchema(config.longDbId, "long");
    longSuccess = res.success;
    longError = res.error;
  }

  return {
    shortSuccess,
    longSuccess,
    ...(shortError ? { shortError } : {}),
    ...(longError ? { longError } : {}),
  };
}

/**
 * Diagnostic utility to test Notion API connectivity and inspect database details
 */
export async function diagnoseNotionDatabases(configInput?: NotionConfig): Promise<{
  shortStatus: {
    ok: boolean;
    title?: string;
    propertyCount?: number;
    pageCount?: number;
    properties?: string[];
    error?: string;
  };
  longStatus: {
    ok: boolean;
    title?: string;
    propertyCount?: number;
    pageCount?: number;
    properties?: string[];
    error?: string;
  };
  fundsStatus: {
    ok: boolean;
    title?: string;
    propertyCount?: number;
    pageCount?: number;
    properties?: string[];
    error?: string;
  };
}> {
  const config = configInput || getStoredNotionConfig();

  const testDb = async (dbId: string) => {
    const cleaned = extractNotionDatabaseId(dbId);
    if (!cleaned) return { ok: false, error: "Invalid Database ID format" };

    const getRes = await callNotionApi(`/databases/${cleaned}`, {
      method: "GET",
      apiKey: config.apiKey,
    });
    if (!getRes.ok) {
      return {
        ok: false,
        error: `HTTP ${getRes.status}: ${getRes.errorText || "Could not access database"}`,
      };
    }

    const titleArr = getRes.data?.title || [];
    const titleText =
      titleArr.map((t: any) => t.plain_text || t.text?.content || "").join("") ||
      "Untitled Database";
    const props = getRes.data?.properties || {};
    const propKeys = Object.keys(props);

    const queryRes = await callNotionApi(`/databases/${cleaned}/query`, {
      method: "POST",
      body: { page_size: 100 },
      apiKey: config.apiKey,
    });
    const pageCount = queryRes.ok && queryRes.data?.results ? queryRes.data.results.length : 0;

    return {
      ok: true,
      title: titleText,
      propertyCount: propKeys.length,
      properties: propKeys,
      pageCount,
    };
  };

  const shortStatus = config.shortDbId
    ? await testDb(config.shortDbId)
    : { ok: false, error: "Short DB ID not set" };
  const longStatus = config.longDbId
    ? await testDb(config.longDbId)
    : { ok: false, error: "Long DB ID not set" };
  const fundsStatus = config.fundsDbId
    ? await testDb(config.fundsDbId)
    : { ok: false, error: "Funds DB ID not set" };

  return { shortStatus, longStatus, fundsStatus };
}

export interface NotionFundsRow {
  id: string;
  entryId: string;
  note: string;
  customNote: string;
  typeLabel: string;
  amount: number;
  targetPoolLabel: string;
  sp: number;
  ef: number;
  ip: number;
  mm: number;
  balanceAfter: number | null;
  date: string;
  createdTime: string;
}

/**
 * Aligns the Funds & Ledger Notion database columns automatically.
 */
export async function alignFundsNotionDatabaseSchema(
  customConfig?: NotionConfig,
): Promise<{ success: boolean; error?: string }> {
  const config = customConfig || getStoredNotionConfig();
  if (!config.apiKey) return { success: false, error: "Missing Notion API Key" };
  const cleanedDbId = extractNotionDatabaseId(config.fundsDbId || "");
  if (!cleanedDbId) return { success: false, error: "Invalid Funds Database ID" };

  const getRes = await callNotionApi(`/databases/${cleanedDbId}`, {
    method: "GET",
    apiKey: config.apiKey,
  });
  if (!getRes.ok) {
    return {
      success: false,
      error: `Could not fetch Funds database (${getRes.status}): ${getRes.errorText}`,
    };
  }

  const existingProps = getRes.data?.properties || {};
  const existingTitleKey = Object.keys(existingProps).find(
    (k) => existingProps[k]?.type === "title",
  );

  const propertiesPayload: Record<string, any> = {};

  const addSafeProp = (
    key: string,
    desiredType: "rich_text" | "select" | "number" | "date",
    extra?: any,
  ) => {
    const existing = existingProps[key];
    if (existing) {
      if (existing.type === "title" || key === existingTitleKey) return;
      if (existing.type === desiredType) {
        if (desiredType === "select" && extra?.options) {
          propertiesPayload[key] = { select: { options: extra.options } };
        } else if (desiredType === "number" && extra?.format) {
          propertiesPayload[key] = { number: { format: extra.format } };
        } else {
          propertiesPayload[key] = { [desiredType]: {} };
        }
      } else {
        propertiesPayload[key] = { [existing.type]: {} };
      }
      return;
    }

    if (desiredType === "select") {
      propertiesPayload[key] = { select: { options: extra?.options || [] } };
    } else if (desiredType === "number") {
      propertiesPayload[key] = { number: { format: extra?.format || "number" } };
    } else {
      propertiesPayload[key] = { [desiredType]: {} };
    }
  };

  // Rename default "Handle" title column to "Transaction" if present
  if (existingTitleKey && existingTitleKey.toLowerCase() === "handle") {
    propertiesPayload[existingTitleKey] = { name: "Transaction" };
  }

  addSafeProp("Type", "select", {
    options: [
      { name: "Added to Pools", color: "green" },
      { name: "Withdrew (All)", color: "red" },
      { name: "Pool Withdrawal", color: "orange" },
      { name: "Balance Edited", color: "blue" },
      { name: "Initialized", color: "gray" },
    ],
  });
  addSafeProp("Target Pool", "select", {
    options: [
      { name: "All Pools", color: "default" },
      { name: "Savings Pool", color: "green" },
      { name: "Emergency Fund Pool", color: "gray" },
      { name: "Investment Pool", color: "blue" },
      { name: "Memento Mori", color: "purple" },
    ],
  });
  addSafeProp("Amount", "number", { format: "indian_rupee" });
  addSafeProp("SP", "number", { format: "indian_rupee" });
  addSafeProp("EF", "number", { format: "indian_rupee" });
  addSafeProp("IP", "number", { format: "indian_rupee" });
  addSafeProp("MM", "number", { format: "indian_rupee" });
  addSafeProp("Balance After", "number", { format: "indian_rupee" });
  addSafeProp("Notes", "rich_text");
  addSafeProp("Date", "date");
  addSafeProp("Entry ID", "rich_text");

  const patchRes = await callNotionApi(`/databases/${cleanedDbId}`, {
    method: "PATCH",
    body: { properties: propertiesPayload },
    apiKey: config.apiKey,
  });

  if (patchRes.ok) return { success: true };

  // Fallback with standard number format if "rupee" format is rejected by Notion API
  const fallbackPayload: Record<string, any> = {};
  for (const [k, v] of Object.entries(propertiesPayload)) {
    if (v?.number) fallbackPayload[k] = { number: { format: "number" } };
    else fallbackPayload[k] = v;
  }
  const retryRes = await callNotionApi(`/databases/${cleanedDbId}`, {
    method: "PATCH",
    body: { properties: fallbackPayload },
    apiKey: config.apiKey,
  });
  if (retryRes.ok) return { success: true };

  return {
    success: false,
    error: `PATCH Error (${retryRes.status}): ${retryRes.errorText || "Failed to update Funds schema"}`,
  };
}

/**
 * Creates a Funds Ledger row in Notion.
 */
export async function createFundsLedgerNotionPage(input: {
  entryId: string;
  note: string;
  customNote?: string;
  typeLabel: string;
  amount: number;
  targetPoolLabel: string;
  sp: number;
  ef: number;
  ip: number;
  mm: number;
  balanceAfter: number;
  at: string;
}): Promise<string | null> {
  const config = getStoredNotionConfig();
  const cleanedDbId = extractNotionDatabaseId(config.fundsDbId || "");
  if (!config.apiKey || !cleanedDbId) return null;

  let getRes = await callNotionApi(`/databases/${cleanedDbId}`, {
    method: "GET",
    apiKey: config.apiKey,
  });
  let existingProps = getRes.ok ? getRes.data?.properties || {} : {};

  // Auto-align Funds Notion columns if they don't exist yet
  if (
    !existingProps["Type"] ||
    !existingProps["Amount"] ||
    !existingProps["Date"] ||
    !existingProps["Notes"]
  ) {
    const aligned = await alignFundsNotionDatabaseSchema(config);
    if (aligned.success) {
      getRes = await callNotionApi(`/databases/${cleanedDbId}`, {
        method: "GET",
        apiKey: config.apiKey,
      });
      existingProps = getRes.ok ? getRes.data?.properties || {} : existingProps;
    }
  }

  const titleKey =
    Object.keys(existingProps).find((k) => existingProps[k]?.type === "title") || "Name";

  const propertiesPayload: Record<string, any> = {
    [titleKey]: { title: [{ text: { content: input.note || input.typeLabel } }] },
  };

  if (existingProps["Type"]?.type === "select") {
    propertiesPayload["Type"] = { select: { name: input.typeLabel } };
  }
  if (existingProps["Target Pool"]?.type === "select") {
    propertiesPayload["Target Pool"] = { select: { name: input.targetPoolLabel } };
  }
  if (existingProps["Amount"]?.type === "number") {
    propertiesPayload["Amount"] = { number: input.amount };
  }
  if (existingProps["SP"]?.type === "number") {
    propertiesPayload["SP"] = { number: input.sp };
  }
  if (existingProps["EF"]?.type === "number") {
    propertiesPayload["EF"] = { number: input.ef };
  }
  if (existingProps["IP"]?.type === "number") {
    propertiesPayload["IP"] = { number: input.ip };
  }
  if (existingProps["MM"]?.type === "number") {
    propertiesPayload["MM"] = { number: input.mm };
  }
  if (existingProps["Balance After"]?.type === "number") {
    propertiesPayload["Balance After"] = { number: input.balanceAfter };
  }
  if (input.customNote && existingProps["Notes"]?.type === "rich_text") {
    propertiesPayload["Notes"] = { rich_text: [{ text: { content: input.customNote } }] };
  }
  if (existingProps["Date"]?.type === "date") {
    propertiesPayload["Date"] = { date: { start: input.at } };
  }
  if (existingProps["Entry ID"]?.type === "rich_text") {
    propertiesPayload["Entry ID"] = { rich_text: [{ text: { content: input.entryId } }] };
  }

  const res = await callNotionApi("/pages", {
    method: "POST",
    body: {
      parent: { database_id: cleanedDbId },
      properties: propertiesPayload,
    },
    apiKey: config.apiKey,
  });

  return res.ok && res.data?.id ? res.data.id : null;
}

/**
 * Fetches all rows from the Funds & Ledger Notion database.
 */
export async function fetchFundsLedgerFromNotion(
  customConfig?: NotionConfig,
): Promise<NotionFundsRow[]> {
  const config = customConfig || getStoredNotionConfig();
  const cleanedDbId = extractNotionDatabaseId(config.fundsDbId || "");
  if (!config.apiKey || !cleanedDbId) return [];

  const allResults: any[] = [];
  let startCursor: string | undefined = undefined;

  while (true) {
    const res = await callNotionApi(`/databases/${cleanedDbId}/query`, {
      method: "POST",
      body: startCursor ? { page_size: 100, start_cursor: startCursor } : { page_size: 100 },
      apiKey: config.apiKey,
    });

    if (!res.ok || !res.data?.results) {
      throw new Error(
        `Notion Funds API Error (${res.status}): ${res.errorText || "Failed to query Funds database"}`,
      );
    }

    allResults.push(...(res.data.results as any[]));
    if (!res.data.has_more || !res.data.next_cursor) break;
    startCursor = res.data.next_cursor;
  }

  return allResults.map((page) => {
    const props = page.properties || {};
    const note = extractPropText(props, ["Transaction", "Name", "Title"]) || "Transaction";
    const notesProp = props["Notes"] || props["Note"];
    const customNote =
      notesProp?.type === "rich_text" && Array.isArray(notesProp.rich_text)
        ? notesProp.rich_text
            .map((t: any) => t.plain_text || t.text?.content || "")
            .join("")
            .trim()
        : "";
    const typeLabel = extractPropText(props, ["Type"]) || "Added to Pools";
    const targetPoolLabel = extractPropText(props, ["Target Pool"]) || "All Pools";
    const amount = extractPropNumber(props, ["Amount"]) ?? 0;
    const sp = extractPropNumber(props, ["SP"]) ?? 0;
    const ef = extractPropNumber(props, ["EF"]) ?? 0;
    const ip = extractPropNumber(props, ["IP"]) ?? 0;
    const mm = extractPropNumber(props, ["MM"]) ?? 0;
    const balanceAfter = extractPropNumber(props, ["Balance After"]);
    const entryId = extractPropText(props, ["Entry ID"]) || page.id;
    const dateProp = props["Date"]?.date?.start || page.created_time || new Date().toISOString();

    return {
      id: page.id,
      entryId,
      note,
      customNote,
      typeLabel,
      amount,
      targetPoolLabel,
      sp,
      ef,
      ip,
      mm,
      balanceAfter,
      date: dateProp,
      createdTime: page.created_time || dateProp,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Amethyst Workspace (Nested Pages & Blocks) 2-Way Notion Sync               */
/* -------------------------------------------------------------------------- */

export interface AmethystChildPage {
  id: string;
  title: string;
  emoji?: string;
}

export interface AmethystChildDatabase {
  id: string;
  title: string;
}

export interface AmethystBlock {
  id: string;
  type: string;
  text: string;
  checked?: boolean;
  emoji?: string;
  tableRows?: { id: string; cells: string[] }[];
  children?: AmethystBlock[];
}

export interface AmethystDbColumn {
  name: string;
  type: string;
  options?: string[];
}

export interface AmethystDatabaseData {
  id: string;
  title: string;
  columns: AmethystDbColumn[];
  rows: any[];
}

export interface AmethystPageContent {
  pageId: string;
  title: string;
  emoji?: string;
  childPages: AmethystChildPage[];
  childDatabases: AmethystChildDatabase[];
  blocks: AmethystBlock[];
}

function richTextToPlain(richText: any[]): string {
  if (!Array.isArray(richText)) return "";
  return richText.map((t) => t?.plain_text || t?.text?.content || "").join("");
}

export async function searchSharedNotionPages(
  customConfig?: NotionConfig,
): Promise<AmethystChildPage[]> {
  const config = customConfig || getStoredNotionConfig();
  if (!config.apiKey) return [];

  const res = await callNotionApi("/search", {
    method: "POST",
    body: {
      filter: { value: "page", property: "object" },
      page_size: 50,
    },
    apiKey: config.apiKey,
  });

  if (!res.ok || !Array.isArray(res.data?.results)) return [];

  return (res.data.results as any[]).map((page) => {
    const props = page.properties || {};
    const titleProp = Object.values(props).find((p: any) => p?.type === "title") as any;
    const title = titleProp?.title ? richTextToPlain(titleProp.title).trim() : "Untitled";
    const emoji = page.icon?.type === "emoji" ? page.icon.emoji : undefined;
    return {
      id: page.id,
      title: title || "Untitled",
      ...(emoji ? { emoji } : {}),
    };
  });
}

export async function fetchAmethystPageContent(
  pageId: string,
  customConfig?: NotionConfig,
  opts?: { skipIcons?: boolean; skipBlockTree?: boolean; skipPageMeta?: boolean },
): Promise<AmethystPageContent> {
  const config = customConfig || getStoredNotionConfig();
  let cleanedId = extractNotionDatabaseId(pageId);
  if (!config.apiKey) {
    throw new Error("Notion API Token is not configured. Add it in Settings.");
  }
  if (!cleanedId) {
    throw new Error("Invalid Amethyst Page ID.");
  }

  let pageTitle = "AMETHYST";
  let pageEmoji: string | undefined;

  if (!opts?.skipPageMeta) {
    // 1. Fetch page metadata (title & emoji)
    let pageRes = await callNotionApi(`/pages/${cleanedId}`, {
      method: "GET",
      apiKey: config.apiKey,
    });

    // Auto-discover AMETHYST page via /search if the configured ID returns 404
    if (!pageRes.ok && pageRes.status === 404) {
      const shared = await searchSharedNotionPages(config);
      const match =
        shared.find((p) => p.title.trim().toLowerCase() === "amethyst") ||
        shared.find((p) => p.title.trim().toLowerCase().includes("amethyst"));
      if (match) {
        cleanedId = match.id;
        saveNotionConfig({ ...config, amethystPageId: match.id });
        pageRes = await callNotionApi(`/pages/${cleanedId}`, {
          method: "GET",
          apiKey: config.apiKey,
        });
      }
    }

    if (pageRes.ok && pageRes.data) {
      const props = pageRes.data.properties || {};
      const titleProp = Object.values(props).find((p: any) => p?.type === "title") as any;
      if (titleProp?.title) {
        const t = richTextToPlain(titleProp.title).trim();
        if (t) pageTitle = t;
      }
      if (pageRes.data.icon?.type === "emoji") {
        pageEmoji = pageRes.data.icon.emoji;
      }
    }
  }

  // 2. Fetch all child blocks (with pagination)
  const rawBlocks: any[] = [];
  let startCursor: string | undefined;

  while (true) {
    const query = startCursor
      ? `?page_size=100&start_cursor=${encodeURIComponent(startCursor)}`
      : `?page_size=100`;
    const res = await callNotionApi(`/blocks/${cleanedId}/children${query}`, {
      method: "GET",
      apiKey: config.apiKey,
    });

    if (!res.ok || !res.data?.results) {
      throw new Error(
        `Notion Amethyst Error (${res.status}): ${res.errorText || "Could not load page children"}`,
      );
    }

    rawBlocks.push(...(res.data.results as any[]));
    if (!res.data.has_more || !res.data.next_cursor) break;
    startCursor = res.data.next_cursor;
  }

  const childPages: AmethystChildPage[] = [];
  const childDatabases: AmethystChildDatabase[] = [];

  const parseRawBlocks = async (
    items: any[],
    depth: number,
  ): Promise<AmethystBlock[]> => {
    const out: AmethystBlock[] = [];
    for (const b of items) {
      if (b.archived) continue;
      if (b.type === "child_page") {
        childPages.push({
          id: b.id,
          title: b.child_page?.title || "Untitled",
        });
        continue;
      }
      if (b.type === "child_database") {
        childDatabases.push({
          id: b.id,
          title: b.child_database?.title || "Untitled Database",
        });
        continue;
      }
      if (b.type === "divider") {
        out.push({ id: b.id, type: "divider", text: "" });
        continue;
      }
      if (b.type === "table") {
        try {
          const tRes = await callNotionApi(`/blocks/${b.id}/children?page_size=100`, {
            method: "GET",
            apiKey: config.apiKey,
          });
          const tRows = Array.isArray(tRes.data?.results)
            ? (tRes.data.results as any[])
                .filter((r) => r.type === "table_row" && !r.archived)
                .map((r) => ({
                  id: r.id,
                  cells: Array.isArray(r.table_row?.cells)
                    ? r.table_row.cells.map((cell: any[]) => richTextToPlain(cell))
                    : [],
                }))
            : [];
          out.push({ id: b.id, type: "table", text: "", tableRows: tRows });
        } catch {}
        continue;
      }

      // Expand structural containers (column_list, column, synced_block) & nested blocks
      let nestedChildren: AmethystBlock[] | undefined;
      if (
        !opts?.skipBlockTree &&
        b.has_children &&
        depth < 3 &&
        [
          "column_list",
          "column",
          "toggle",
          "callout",
          "synced_block",
          "bulleted_list_item",
          "numbered_list_item",
          "to_do",
          "quote",
        ].includes(b.type)
      ) {
        try {
          const cRes = await callNotionApi(`/blocks/${b.id}/children?page_size=100`, {
            method: "GET",
            apiKey: config.apiKey,
          });
          if (cRes.ok && Array.isArray(cRes.data?.results)) {
            nestedChildren = await parseRawBlocks(cRes.data.results, depth + 1);
          }
        } catch {}
      }

      if (b.type === "column_list" || b.type === "column" || b.type === "synced_block") {
        if (nestedChildren && nestedChildren.length > 0) {
          out.push(...nestedChildren);
        }
        continue;
      }

      const payload = b[b.type];
      if (payload && Array.isArray(payload.rich_text)) {
        const text = richTextToPlain(payload.rich_text);
        const emoji =
          b.type === "callout" && payload.icon?.type === "emoji"
            ? payload.icon.emoji
            : undefined;
        out.push({
          id: b.id,
          type: b.type,
          text,
          ...(b.type === "to_do" ? { checked: Boolean(payload.checked) } : {}),
          ...(emoji ? { emoji } : {}),
          ...(nestedChildren && nestedChildren.length > 0 ? { children: nestedChildren } : {}),
        });
      }
    }
    return out;
  };

  const blocks = await parseRawBlocks(rawBlocks, 0);

  // Fetch emojis for child pages in parallel (skip during bulk finance sync to avoid rate limits)
  if (!opts?.skipIcons) {
    await Promise.all(
      childPages.slice(0, 25).map(async (cp) => {
        try {
          const r = await callNotionApi(`/pages/${cp.id}`, {
            method: "GET",
            apiKey: config.apiKey,
          });
          if (r.ok && r.data?.icon?.type === "emoji") {
            cp.emoji = r.data.icon.emoji;
          }
        } catch {}
      }),
    );
  }

  return {
    pageId: cleanedId,
    title: pageTitle,
    ...(pageEmoji ? { emoji: pageEmoji } : {}),
    childPages,
    childDatabases,
    blocks,
  };
}

export async function createAmethystChildPage(
  parentPageId: string,
  title: string,
  emoji?: string,
): Promise<AmethystChildPage | null> {
  const config = getStoredNotionConfig();
  const cleanedParent = extractNotionDatabaseId(parentPageId);
  if (!config.apiKey || !cleanedParent) return null;

  const body: any = {
    parent: { page_id: cleanedParent },
    properties: {
      title: {
        title: [{ text: { content: title.trim() || "Untitled" } }],
      },
    },
  };
  if (emoji?.trim()) {
    body.icon = { type: "emoji", emoji: emoji.trim() };
  }

  const res = await callNotionApi("/pages", {
    method: "POST",
    body,
    apiKey: config.apiKey,
  });

  if (res.ok && res.data?.id) {
    return {
      id: res.data.id,
      title: title.trim() || "Untitled",
      ...(emoji?.trim() ? { emoji: emoji.trim() } : {}),
    };
  }
  return null;
}

export async function renameAmethystPage(pageId: string, title: string): Promise<boolean> {
  const config = getStoredNotionConfig();
  const cleanedId = extractNotionDatabaseId(pageId);
  if (!config.apiKey || !cleanedId) return false;

  const res = await callNotionApi(`/pages/${cleanedId}`, {
    method: "PATCH",
    body: {
      properties: {
        title: {
          title: [{ text: { content: title.trim() || "Untitled" } }],
        },
      },
    },
    apiKey: config.apiKey,
  });
  return res.ok;
}

export async function appendAmethystBlock(
  parentPageId: string,
  kind: "to_do" | "paragraph" | "bulleted_list_item" | "heading_2",
  text: string,
): Promise<AmethystBlock | null> {
  const config = getStoredNotionConfig();
  const cleanedId = extractNotionDatabaseId(parentPageId);
  if (!config.apiKey || !cleanedId) return null;

  const blockObj: any = {
    object: "block",
    type: kind,
    [kind]: {
      rich_text: [{ type: "text", text: { content: text } }],
      ...(kind === "to_do" ? { checked: false } : {}),
    },
  };

  const res = await callNotionApi(`/blocks/${cleanedId}/children`, {
    method: "PATCH",
    body: { children: [blockObj] },
    apiKey: config.apiKey,
  });

  const created = res.data?.results?.[0];
  if (res.ok && created?.id) {
    return {
      id: created.id,
      type: kind,
      text,
      ...(kind === "to_do" ? { checked: false } : {}),
    };
  }
  return null;
}

export async function toggleAmethystTodo(blockId: string, checked: boolean): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !blockId) return false;
  const res = await callNotionApi(`/blocks/${blockId}`, {
    method: "PATCH",
    body: { to_do: { checked } },
    apiKey: config.apiKey,
  });
  return res.ok;
}

export async function updateAmethystBlockText(
  blockId: string,
  type: string,
  text: string,
): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !blockId) return false;
  const res = await callNotionApi(`/blocks/${blockId}`, {
    method: "PATCH",
    body: {
      [type]: {
        rich_text: [{ type: "text", text: { content: text } }],
      },
    },
    apiKey: config.apiKey,
  });
  return res.ok;
}

export async function deleteAmethystItem(id: string, isPage: boolean): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !id) return false;
  if (isPage) {
    const res = await callNotionApi(`/pages/${id}`, {
      method: "PATCH",
      body: { archived: true },
      apiKey: config.apiKey,
    });
    return res.ok;
  }
  const res = await callNotionApi(`/blocks/${id}`, {
    method: "DELETE",
    apiKey: config.apiKey,
  });
  return res.ok;
}

export async function updateAmethystTableRow(rowId: string, cells: string[]): Promise<boolean> {
  const config = getStoredNotionConfig();
  if (!config.apiKey || !rowId) return false;
  const res = await callNotionApi(`/blocks/${rowId}`, {
    method: "PATCH",
    body: {
      table_row: {
        cells: cells.map((c) => [{ type: "text", text: { content: c } }]),
      },
    },
    apiKey: config.apiKey,
  });
  return res.ok;
}

export async function fetchAmethystDatabase(
  dbId: string,
  customConfig?: NotionConfig,
): Promise<AmethystDatabaseData> {
  const config = customConfig || getStoredNotionConfig();
  const cleanedId = extractNotionDatabaseId(dbId);
  if (!config.apiKey || !cleanedId) {
    throw new Error("Missing API key or Database ID");
  }

  const dbRes = await callNotionApi(`/databases/${cleanedId}`, {
    method: "GET",
    apiKey: config.apiKey,
  });
  if (!dbRes.ok || !dbRes.data) {
    throw new Error(`Could not load database (${dbRes.status}): ${dbRes.errorText || ""}`);
  }

  const title = richTextToPlain(dbRes.data.title || []) || "Untitled Database";
  const rawProps = dbRes.data.properties || {};

  // Sort columns so title column is first, then alphabetical/natural order
  const columns: AmethystDbColumn[] = Object.entries(rawProps)
    .map(([name, prop]: [string, any]) => {
      const type = prop?.type || "rich_text";
      let options: string[] | undefined;
      if (type === "select" && Array.isArray(prop.select?.options)) {
        options = prop.select.options.map((o: any) => o.name).filter(Boolean);
      } else if (type === "status" && Array.isArray(prop.status?.options)) {
        options = prop.status.options.map((o: any) => o.name).filter(Boolean);
      }
      return { name, type, ...(options ? { options } : {}) };
    })
    .sort((a, b) => (a.type === "title" ? -1 : b.type === "title" ? 1 : 0));

  const allRows: any[] = [];
  let startCursor: string | undefined;
  while (true) {
    const qRes = await callNotionApi(`/databases/${cleanedId}/query`, {
      method: "POST",
      body: startCursor ? { page_size: 100, start_cursor: startCursor } : { page_size: 100 },
      apiKey: config.apiKey,
    });
    if (!qRes.ok || !qRes.data?.results) break;
    allRows.push(...(qRes.data.results as any[]));
    if (!qRes.data.has_more || !qRes.data.next_cursor) break;
    startCursor = qRes.data.next_cursor;
  }

  return {
    id: cleanedId,
    title,
    columns,
    rows: allRows,
  };
}

export async function updateAmethystDatabaseCell(
  rowId: string,
  propName: string,
  propType: string,
  value: string | number | boolean,
): Promise<boolean> {
  const str = String(value ?? "");
  let payload: any;

  switch (propType) {
    case "title":
      payload = { title: [{ text: { content: str } }] };
      break;
    case "rich_text":
      payload = { rich_text: [{ text: { content: str } }] };
      break;
    case "number": {
      const n = str.trim() === "" ? null : Number(str);
      payload = { number: n !== null && !isNaN(n) ? n : null };
      break;
    }
    case "select":
      payload = { select: str ? { name: str } : null };
      break;
    case "status":
      payload = { status: str ? { name: str } : null };
      break;
    case "checkbox":
      payload = { checkbox: Boolean(value) };
      break;
    case "date":
      payload = { date: str ? { start: str } : null };
      break;
    case "url":
      payload = { url: str || null };
      break;
    case "email":
      payload = { email: str || null };
      break;
    case "phone_number":
      payload = { phone_number: str || null };
      break;
    default:
      return false;
  }

  return updateNotionPageProperties(rowId, { [propName]: payload });
}

export async function createAmethystDatabaseRow(
  dbId: string,
  titlePropName: string,
): Promise<any | null> {
  const config = getStoredNotionConfig();
  const cleanedId = extractNotionDatabaseId(dbId);
  if (!config.apiKey || !cleanedId) return null;

  const res = await callNotionApi("/pages", {
    method: "POST",
    body: {
      parent: { database_id: cleanedId },
      properties: {
        [titlePropName]: { title: [{ text: { content: "New Item" } }] },
      },
    },
    apiKey: config.apiKey,
  });

  return res.ok && res.data?.id ? res.data : null;
}

/* -------------------------------------------------------------------------- */
/* Amethyst Monthly Revenue & Expenses Aggregator (for /analytics/revenue)    */
/* -------------------------------------------------------------------------- */

export interface AmethystFinanceItem {
  id: string;
  month: string;
  title: string;
  kind: "revenue" | "expense";
  amount: number;
  source: string;
  category: string;
  date: string;
}

export interface AmethystRawTable {
  id: string;
  title: string;
  kind: "revenue" | "expense";
  columns: string[];
  rows: { id: string; cells: Record<string, string> }[];
  total: number;
}

export interface AmethystMonthSummary {
  month: string;
  revenue: number;
  expenses: number;
  net: number;
  count: number;
  tables: AmethystRawTable[];
}

export interface AmethystFinanceSummary {
  months: AmethystMonthSummary[];
  items: AmethystFinanceItem[];
  totalRevenue: number;
  totalExpenses: number;
  netProfit: number;
  lastSynced: string;
}

const STORAGE_KEY_AMETHYST_FINANCE = "pulse_amethyst_finance_v1";

export function getStoredAmethystFinance(): AmethystFinanceSummary | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_AMETHYST_FINANCE);
    return raw ? (JSON.parse(raw) as AmethystFinanceSummary) : null;
  } catch {
    return null;
  }
}

function parseMonthOrder(label: string): number {
  const parsed = Date.parse(`1 ${label}`);
  return isNaN(parsed) ? 0 : parsed;
}

function parseMoneyValue(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

const MONEY_COL_KEYWORDS = [
  "amount",
  "price",
  "cost",
  "expense",
  "revenue",
  "income",
  "earning",
  "total",
  "value",
  "fee",
  "paid",
  "payout",
  "budget",
  "charge",
  "salary",
  "rupee",
  "inr",
  "usd",
  "₹",
  "$",
];

function readPropNumeric(p: any): number | null {
  if (!p) return null;
  if (p.type === "number" && p.number !== null && p.number !== undefined) {
    return Number(p.number);
  }
  if (p.type === "formula") {
    if (p.formula?.number !== null && p.formula?.number !== undefined) {
      return Number(p.formula.number);
    }
    if (p.formula?.string) {
      return parseMoneyValue(p.formula.string);
    }
  }
  if (p.type === "rich_text" && Array.isArray(p.rich_text)) {
    return parseMoneyValue(richTextToPlain(p.rich_text));
  }
  if (p.type === "rollup" && p.rollup?.number !== null && p.rollup?.number !== undefined) {
    return Number(p.rollup.number);
  }
  return null;
}

function formatAnyNotionProp(p: any): string {
  if (!p) return "";
  switch (p.type) {
    case "title":
      return richTextToPlain(p.title || []);
    case "rich_text":
      return richTextToPlain(p.rich_text || []);
    case "number":
      return p.number !== null && p.number !== undefined ? String(p.number) : "";
    case "select":
      return p.select?.name || "";
    case "multi_select":
      return Array.isArray(p.multi_select) ? p.multi_select.map((s: any) => s.name).join(", ") : "";
    case "status":
      return p.status?.name || "";
    case "checkbox":
      return p.checkbox ? "Yes" : "No";
    case "date":
      return p.date?.start || "";
    case "url":
      return p.url || "";
    case "email":
      return p.email || "";
    case "phone_number":
      return p.phone_number || "";
    case "formula":
      if (p.formula?.number !== null && p.formula?.number !== undefined)
        return String(p.formula.number);
      if (p.formula?.string) return p.formula.string;
      if (p.formula?.boolean !== undefined) return p.formula.boolean ? "Yes" : "No";
      return "";
    case "rollup":
      if (p.rollup?.number !== null && p.rollup?.number !== undefined)
        return String(p.rollup.number);
      return "";
    case "people":
      return Array.isArray(p.people) ? p.people.map((u: any) => u.name || "").join(", ") : "";
    default:
      return "";
  }
}

function extractMoneyFromProps(props: Record<string, any>, kind: "revenue" | "expense"): number {
  if (!props) return 0;
  const keys = Object.keys(props);
  const skip = new Set(["#", "no.", "no", "index", "rank", "qty", "quantity", "count"]);

  // Priority tiers: Total Revenue / Total Expense first -> Total -> specific money keywords
  const priorityGroups: string[][] =
    kind === "revenue"
      ? [
          ["total revenue", "total income", "net revenue", "gross revenue", "total earned"],
          ["total"],
          ["revenue", "income", "amount", "earning", "paid", "value", "fee", "price"],
        ]
      : [
          ["total expense", "total expenses", "total cost", "total spent", "total spend"],
          ["total"],
          ["expense", "cost", "amount", "spent", "spend", "payout", "paid", "fee", "price"],
        ];

  for (const group of priorityGroups) {
    for (const kw of group) {
      const matchedKey = keys.find((k) => {
        const lower = k.trim().toLowerCase();
        if (skip.has(lower)) return false;
        return lower === kw || lower.includes(kw);
      });
      if (matchedKey) {
        const val = readPropNumeric(props[matchedKey]);
        if (val !== null) return val;
      }
    }
  }

  // Fallback: first number column that is NOT an index/count column
  for (const key of keys) {
    const lower = key.trim().toLowerCase();
    if (skip.has(lower)) continue;
    const val = readPropNumeric(props[key]);
    if (val !== null) return val;
  }
  return 0;
}

let inFlightFinanceSync: Promise<AmethystFinanceSummary> | null = null;

export async function syncAmethystFinanceSummary(
  customConfig?: NotionConfig,
  onProgress?: (msg: string) => void,
): Promise<AmethystFinanceSummary> {
  if (inFlightFinanceSync) return inFlightFinanceSync;
  inFlightFinanceSync = runAmethystFinanceSync(customConfig, onProgress).finally(() => {
    inFlightFinanceSync = null;
  });
  return inFlightFinanceSync;
}

async function runAmethystFinanceSync(
  customConfig?: NotionConfig,
  onProgress?: (msg: string) => void,
): Promise<AmethystFinanceSummary> {
  const config = customConfig || getStoredNotionConfig();
  const rootId = config.amethystPageId || DEFAULT_AMETHYST_PAGE_ID;
  const root = await fetchAmethystPageContent(rootId, config, {
    skipIcons: true,
    skipBlockTree: true,
  });

  const items: AmethystFinanceItem[] = [];
  const monthMap = new Map<string, AmethystMonthSummary>();

  const ensureMonth = (m: string) => {
    if (!monthMap.has(m)) {
      monthMap.set(m, { month: m, revenue: 0, expenses: 0, net: 0, count: 0, tables: [] });
    }
    return monthMap.get(m)!;
  };

  const classifyKind = (label: string): "revenue" | "expense" | null => {
    const l = label.toLowerCase();
    if (l.includes("expense") || l.includes("cost") || l.includes("spend") || l.includes("payout")) {
      return "expense";
    }
    if (l.includes("revenue") || l.includes("income") || l.includes("earning") || l.includes("sales")) {
      return "revenue";
    }
    return null;
  };

  const processDatabase = async (
    dbId: string,
    forcedKind: "revenue" | "expense" | null,
    monthName: string,
    summary: AmethystMonthSummary,
  ) => {
    const db = await fetchAmethystDatabase(dbId, config);
    const dbKind = forcedKind || classifyKind(db.title);
    if (!dbKind) return; // Strictly only process Revenue and Expense databases

    const colNames = db.columns.map((c) => c.name);
    const rawTableRows: { id: string; cells: Record<string, string> }[] = [];
    let tableTotal = 0;

    for (const row of db.rows) {
      const props = row.properties || {};
      const title =
        extractPropText(props, [
          "Artist / Service Name",
          "Artist/Service Name",
          "Artist Service Name",
          "Service Name",
          "Artist",
          "Client",
          "Name",
          "Title",
          "Item",
          "Description",
        ]) || "Item";

      const rawAmt = extractMoneyFromProps(props, dbKind);
      const category =
        extractPropText(props, ["Category", "Service", "Tag", "Status", "Type"]) || db.title;
      const date =
        props["Date"]?.date?.start ||
        (row.created_time ? String(row.created_time).slice(0, 10) : "");

      const absAmount = Math.abs(rawAmt);
      tableTotal += absAmount;
      if (dbKind === "expense") {
        summary.expenses += absAmount;
      } else {
        summary.revenue += absAmount;
      }
      summary.count += 1;

      const cells: Record<string, string> = {};
      for (const colName of colNames) {
        cells[colName] = formatAnyNotionProp(props[colName]);
      }
      rawTableRows.push({ id: row.id, cells });

      items.push({
        id: row.id,
        month: monthName,
        title,
        kind: dbKind,
        amount: absAmount,
        source: db.title,
        category,
        date,
      });
    }

    summary.tables.push({
      id: db.id,
      title: db.title,
      kind: dbKind,
      columns: colNames,
      rows: rawTableRows,
      total: tableTotal,
    });
  };

  const processPageAsKind = async (
    pageId: string,
    pageTitle: string,
    forcedKind: "revenue" | "expense",
    monthName: string,
    summary: AmethystMonthSummary,
    seenDb: Set<string>,
  ) => {
    const pageContent = await fetchAmethystPageContent(pageId, config, {
      skipIcons: true,
      skipPageMeta: true,
    });

    // 1. Any child databases inside Revenue / Expense page
    for (const dbRef of pageContent.childDatabases) {
      if (seenDb.has(dbRef.id)) continue;
      seenDb.add(dbRef.id);
      await processDatabase(dbRef.id, forcedKind, monthName, summary).catch(() => {});
    }

    // 2. Any simple Notion tables inside Revenue / Expense page
    for (const block of pageContent.blocks) {
      if (block.type === "table" && block.tableRows && block.tableRows.length > 1) {
        const rawHeaders = block.tableRows[0]!.cells.map((h) => h.trim() || "Col");
        const headersLower = rawHeaders.map((h) => h.toLowerCase());
        const totalIdx = headersLower.findIndex((h) => h.includes("total"));
        const amtIdx =
          totalIdx >= 0
            ? totalIdx
            : headersLower.findIndex((h) => MONEY_COL_KEYWORDS.some((kw) => h.includes(kw)));
        const titleIdx = headersLower.findIndex(
          (h, i) =>
            i !== amtIdx &&
            (h.includes("name") ||
              h.includes("artist") ||
              h.includes("service") ||
              h.includes("client") ||
              h.includes("item")),
        );

        const rawTableRows: { id: string; cells: Record<string, string> }[] = [];
        let tableTotal = 0;

        for (const r of block.tableRows.slice(1)) {
          const title = (titleIdx >= 0 ? r.cells[titleIdx] : r.cells[0])?.trim() || "Item";
          const amtText = amtIdx >= 0 ? r.cells[amtIdx] || "" : r.cells[r.cells.length - 1] || "";
          const parsed = parseMoneyValue(amtText);
          const absAmount = parsed !== null ? Math.abs(parsed) : 0;
          tableTotal += absAmount;
          if (forcedKind === "expense") summary.expenses += absAmount;
          else summary.revenue += absAmount;
          summary.count += 1;

          const cells: Record<string, string> = {};
          rawHeaders.forEach((h, idx) => {
            cells[h] = r.cells[idx] ?? "";
          });
          rawTableRows.push({ id: r.id, cells });

          items.push({
            id: r.id,
            month: monthName,
            title,
            kind: forcedKind,
            amount: absAmount,
            source: pageTitle,
            category: pageTitle,
            date: "",
          });
        }

        summary.tables.push({
          id: block.id,
          title: pageTitle,
          kind: forcedKind,
          columns: rawHeaders,
          rows: rawTableRows,
          total: tableTotal,
        });
      }
    }

    // 3. Recurse into any nested subpages inside Revenue / Expense
    for (const sub of pageContent.childPages) {
      await processPageAsKind(sub.id, sub.title, forcedKind, monthName, summary, seenDb).catch(
        () => {},
      );
    }
  };

  // Process each Month page sequentially with gentle pacing to stay well under Notion's 3 req/s limit
  for (let i = 0; i < root.childPages.length; i++) {
    const monthPage = root.childPages[i]!;
    const monthName = monthPage.title;
    onProgress?.(`Syncing ${monthName} (${i + 1}/${root.childPages.length})...`);
    const summary = ensureMonth(monthName);
    const seenDb = new Set<string>();

    try {
      const monthContent = await fetchAmethystPageContent(monthPage.id, config, {
        skipIcons: true,
        skipBlockTree: true,
        skipPageMeta: true,
      });

      // Check direct Revenue / Expense databases at month level
      for (const dbRef of monthContent.childDatabases) {
        const kind = classifyKind(dbRef.title);
        if (kind && !seenDb.has(dbRef.id)) {
          seenDb.add(dbRef.id);
          await processDatabase(dbRef.id, kind, monthName, summary).catch(() => {});
        }
      }

      // Check direct Revenue / Expense pages at month level
      for (const cp of monthContent.childPages) {
        const directKind = classifyKind(cp.title);
        if (directKind) {
          await processPageAsKind(cp.id, cp.title, directKind, monthName, summary, seenDb).catch(
            () => {},
          );
          continue;
        }

        // Check inside "Finance" folder
        if (cp.title.toLowerCase().includes("finance")) {
          try {
            const fContent = await fetchAmethystPageContent(cp.id, config, {
              skipIcons: true,
              skipBlockTree: true,
              skipPageMeta: true,
            });
            for (const dbRef of fContent.childDatabases) {
              const k = classifyKind(dbRef.title);
              if (k && !seenDb.has(dbRef.id)) {
                seenDb.add(dbRef.id);
                await processDatabase(dbRef.id, k, monthName, summary).catch(() => {});
              }
            }
            for (const sub of fContent.childPages) {
              const subKind = classifyKind(sub.title);
              if (subKind) {
                await processPageAsKind(
                  sub.id,
                  sub.title,
                  subKind,
                  monthName,
                  summary,
                  seenDb,
                ).catch(() => {});
              }
            }
          } catch {}
        }
      }
    } catch {}

    summary.net = summary.revenue - summary.expenses;
    await new Promise((r) => setTimeout(r, 200));
  }

  const months = Array.from(monthMap.values()).sort(
    (a, b) => parseMonthOrder(a.month) - parseMonthOrder(b.month),
  );

  const totalRevenue = months.reduce((s, m) => s + m.revenue, 0);
  const totalExpenses = months.reduce((s, m) => s + m.expenses, 0);

  const result: AmethystFinanceSummary = {
    months,
    items,
    totalRevenue,
    totalExpenses,
    netProfit: totalRevenue - totalExpenses,
    lastSynced: new Date().toISOString(),
  };

  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY_AMETHYST_FINANCE, JSON.stringify(result));
  }

  return result;
}
