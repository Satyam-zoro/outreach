# PULSE — Upgrades & Feature Roadmap Guide

This document outlines the key technical upgrades, architectural improvements, and high-impact feature additions recommended for the PULSE outreach intelligence and creator CRM platform.

---

## Part 1: Main Upgrades & Technical Improvements

### 1. Critical Security & Secrets Management 🚨
- **Move Notion API Key to Server-Side Only:**
  - `VITE_NOTION_API_KEY` in `.env.example` and `src/lib/pulse/notion.ts` is currently bundled into client-side JS.
  - Upgrade: Transition Notion authentication strictly to the server-side proxy (`src/server.ts` / `api/notion.ts`) using standard non-public environment variables (`NOTION_API_KEY`).
- **Eliminate Public CORS Proxy Fallbacks:**
  - Remove fallbacks to `corsproxy.io` and `api.allorigins.win` in `src/lib/pulse/notion.ts` that transmit private auth tokens and lead data across third-party unauthenticated servers.
  - Route 100% of Notion requests through the local backend endpoint (`/api/notion`).
- **Stop Storing API Secrets in `localStorage`:**
  - Avoid saving integration keys in browser `localStorage` to eliminate XSS vulnerability vectors.

---

### 2. Workspace & Repo Structure Cleanup
- **Remove Nested Duplicate Folder:**
  - Delete `outreach-main/outreach-main` (the unzipped duplicate subfolder) to eliminate workspace bloat, prevent IDE indexing confusion, and avoid accidental out-of-sync edits.

---

### 3. Backend & Persistent Data Layer
- **Migrate from `localStorage` & Mock Data to a Persistent Database:**
  - Replace client-side `localStorage` (`pulse-creator-sheet-short`, `pulse_notion_leads`) and static arrays in `src/lib/pulse/data.ts` with a real database backend (e.g., PostgreSQL / SQLite with Prisma, Drizzle, or Supabase).
  - Enables team multi-tenancy, cross-device sync, and persistent lead histories.
- **Adopt TanStack Start Server Functions:**
  - Replace manual `fetch` calls and custom DOM event listeners with TanStack Start's `createServerFn` for end-to-end type safety and secure server-side execution.

---

### 4. Notion Sync Engine Optimizations
- **Implement Cursor Pagination:**
  - Fetch all pages iteratively using `start_cursor` and `has_more` rather than hardcoding `page_size: 100`.
- **Debounced & Batched Writebacks:**
  - Introduce an edit queue with debouncing (500ms–1s) to prevent exceeding Notion's ~3 requests/second rate limit during spreadsheet edits.
- **Cache Database Schema Metadata:**
  - Stop querying `GET /databases/:id` before every single row creation (`createNotionPage`). Cache database column configurations in memory.
- **Eliminate Hard Page Reloads:**
  - Replace `window.location.reload()` after syncing with TanStack Query / Router cache invalidation.

---

### 5. Component Refactoring & Code Maintainability
- **Decompose Large Monolithic Files:**
  - Split `src/components/pulse/creator-sheet.tsx` (1,740+ lines) into modular subcomponents:
    - `SheetHeader` & `SheetToolbar`
    - `SheetTable` / `SheetVirtualGrid`
    - `SheetRow` & `SheetCell` (type-specific editors: text, select, date, checkbox)
    - `SheetPagination` & `SheetBatchActions`
    - `ColumnManagerDialog` & `ImportExportDialog`
  - Modularize `src/lib/pulse/notion.ts` (1,340+ lines) and `src/lib/pulse/creator-sheet.ts` (1,080+ lines).

---

### 6. State Management & Data Layer Modernization
- **Full TanStack Query Adoption:**
  - Replace custom window event listeners (`pulse-notion-synced`, `pulse-local-data-changed`) and manual `useState` data stores with TanStack Query (`useQuery` / `useMutation`) for caching, optimistic UI updates, and background refetching.

---

### 7. Performance & Virtualization
- **Virtualize Large Creator Sheets:**
  - Integrate `@tanstack/react-virtual` to render only the visible viewport rows, maintaining 60 FPS performance with 10,000+ creator rows.

---

## Part 2: Recommended Feature Additions

### 1. AI Outreach & Pitch Intelligence
- **AI Pitch & Personalization Generator:**
  - Generate customized outreach pitches for Instagram DMs, Emails, or X based on creator niche, platform, follower tier, and chosen brand tone.
  - Supports template variables (`{{creator_name}}`, `{{niche}}`, `{{recent_video}}`).
- **AI Reply Intent & Sentiment Classifier:**
  - Automatically parse incoming replies and tag them as *Positive / Interested*, *Pricing Request*, *Objection*, *Not Interested*, or *Out of Office*, auto-updating the CRM stage.
- **Smart Follow-up Timing Engine:**
  - Recommends the best day and angle to send follow-ups based on historical reply analytics from your Heatmap data.

---

### 2. Creator Auto-Enrichment & Vetting
- **1-Click Profile Enrichment:**
  - Entering a social handle automatically pulls in follower count, bio, avatar, recent view counts, and public contact email.
- **Audience Quality & Engagement Rate Score:**
  - Automatically calculates engagement rate and flags potential bot follower percentages to prevent wasted outreach budget.
- **"Find Similar Creators" (Discovery Engine):**
  - Suggests 5–10 similar creators in the same niche and follower range from existing database matches.

---

### 3. Unified Messaging & Outreach Sequences
- **Unified Outreach Inbox:**
  - View and respond to email and Instagram DM threads directly inside the Lead slide-over panel.
- **Multi-Step Outreach Sequences:**
  - Create automated multi-touch outreach workflows (e.g., *Day 1: Pitch* ➔ *Day 3: Friendly Bump* ➔ *Day 7: Final Value Add*).
- **Pitch A/B Testing:**
  - Test two outreach subject lines or pitch angles to measure and compare reply and conversion rates.

---

### 4. Kanban Pipeline & Custom Views
- **Kanban Board View Toggle:**
  - Switch between the spreadsheet grid view and a visual drag-and-drop Kanban board categorized by stage (*Not Contacted*, *DM Sent*, *Replied*, *In Talks*, *Closed*, *Passed*).
- **Custom Field Builder:**
  - Allow users to add custom columns (e.g., *Deliverable Type*, *Contract Signed*, *Asset Link*, *Discount Code*, *Payment Method*).

---

### 5. Deliverables, ROI & Campaign Tracking
- **Deliverable & Milestone Tracker:**
  - Track deal progress from *Contract Signed ➔ Brief Sent ➔ Draft Approved ➔ Post Live ➔ Paid*.
- **Campaign ROI & Promo Code Attribution:**
  - Log tracked sales or UTM clicks per creator to automatically calculate Cost Per Acquisition (CAC), CPM, and ROAS in the Revenue Analytics dashboard.
- **Invoice & Payout Status:**
  - Track invoice status (*Pending Invoice*, *Approved*, *Paid*) with receipt uploads.

---

### 6. Team Collaboration & Automations
- **Real-Time Slack / Discord Notifications:**
  - Send alerts when a creator replies, a call is booked, or a deal closes over a specified dollar amount.
- **Team Quotas & Live Progress Bars:**
  - Set daily/monthly outreach and revenue targets with live progress bars on the overview dashboard.
- **Audit Trail & Activity Log:**
  - Track who modified creator details, adjusted deal values, or changed outreach stages.

---

### 7. Export & Automated Reporting
- **Scheduled Weekly Email Digest:**
  - Automated weekly summary sent every Monday morning highlighting KPI changes, top creators, and team performance.
- **1-Click Exportable PDF Reports:**
  - Generate branded executive PDF reports for clients and stakeholders directly from the Reports page.

---

## Suggested Prioritization Roadmap

| Phase | Focus Area | Key Deliverables |
|---|---|---|
| **Phase 1** | **Security & Stability** | Fix Notion API key server proxying, remove CORS proxy fallbacks, delete duplicate `outreach-main` folder |
| **Phase 2** | **Architecture & Performance** | Split `creator-sheet.tsx`, implement cursor pagination in Notion sync, add TanStack Query data layer |
| **Phase 3** | **Core Feature Expansion** | Kanban Board view, AI Pitch Generator, 1-Click Handle Auto-Enrichment |
| **Phase 4** | **Automation & Workflow** | Multi-step outreach sequences, Slack real-time notifications, Deliverables tracker |
| **Phase 5** | **Enterprise & Reporting** | Real database migration (Supabase / Postgres), PDF report generation, Weekly email digest |
