<p align="center">
  <img src="assets/icon.png" alt="StudioManager" width="128" height="128">
</p>

<h1 align="center">StudioManager</h1>

<p align="center">
  A lightweight desktop app for freelance designers and creatives to manage clients, projects, invoices, and finances — all in one place.
</p>

<p align="center">
  <a href="../../releases/latest"><img src="https://img.shields.io/github/v/release/lorisbriguet/StudioManager?label=version&color=blue" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20(Apple%20Silicon)-lightgrey" alt="Platform">
  <img src="https://img.shields.io/badge/license-MIT-green" alt="License">
</p>

---

## What is StudioManager?

StudioManager is a native desktop application built for freelancers who need a single tool to replace scattered spreadsheets, Notion databases, and invoicing apps. It's fast, works offline, and keeps all your data local.

Built with **Tauri v2** (Rust backend) and **React** (TypeScript frontend), it delivers a native experience with a modern UI — no Electron bloat, no cloud dependency.

### Who is it for?

- Freelance graphic designers, illustrators, photographers
- Solo creatives managing their own clients and billing
- Anyone who wants invoicing, project tracking, and finance overview in one app

> **Testing the app?** Grab the latest `.dmg` from [Releases](../../releases/latest), then follow the short [Tester Guide](docs/GUIDE.md) — it covers the macOS "unverified app" step, first-launch setup, a 15-minute tour, and how to send feedback.

---

## Features

### Client Management
- Full client database with contacts, addresses, language preferences
- Multiple billing addresses per client (e.g., different offices)
- Per-client discount settings (e.g., cultural organizations at 10%)
- Quick navigation from client to their projects, invoices, and quotes

### Project & Task Tracking
- Modular project pages with drag-and-drop block layout (Tasks, Workload, Notes, Tables, Invoices, Quotes)
- Hierarchical tasks and subtasks with inline editing
- Due dates, priorities, drag-and-drop reordering
- Side peek panel for quick project overview without leaving the page
- Weighted progress calculation (tasks + subtasks)
- Task filters: todo, done, all — applied globally
- Tasks of cancelled and completed projects are hidden from dashboards, task lists, and the calendar (project pages keep their own)
- Workload tracker with custom columns (text, number, checkbox, select, formula)
- Named tables per project with configurable columns (text, number, checkbox, select, tags, date)
- Time tracking — start/stop timer per task, quick timer picker (Cmd+Shift+T)
- Time entries management in Settings (filter, edit, delete tracked time)

### Calendar
- Monthly and weekly calendar views (FullCalendar)
- Multi-day event spanning across dates
- Tasks and subtasks displayed on their due dates
- One-directional sync with iCloud Calendar (macOS)
- Double-click to create events, click to peek into project details

### Invoicing
- Professional invoice generation with automatic reference numbering
- Swiss QR-bill (QR-Rechnung) on every invoice PDF
- Multi-currency support (CHF, EUR, USD, GBP) with auto exchange rates
- Auto-language switching (French/English) based on client preference
- Automatic discount application for eligible clients
- Status tracking: draft, sent, paid, overdue, cancelled
- Automatic overdue detection on app startup with notifications
- Late payment reminders with numbered reminder PDFs
- Recurring invoice templates (monthly, quarterly, biannual, annual) — create from any invoice via "Make recurring...", manage templates with pause/resume; an archived client's templates stop until the client is restored
- Due recurring drafts generate at launch, daily while the app stays open, or on demand via "Generate now"
- Bulk PDF export — select multiple invoices and export all PDFs to a chosen folder
- Editable PO number field, VOID stamp (in the invoice's language) on cancelled invoices, without a payment part
- Draft reference deferral — reference generated only on send, and a draft dated before today can be dated today at that moment
- Configurable footer text, bank details, and payment terms in PDF
- Customizable templates — accent color, font, logo position, margins, field visibility, column order
- Live template editor with real-time PDF preview
- Invoice aging dashboard widget (0-30/31-60/61-90/90+ day overdue brackets)

### Quotes
- Quote creation mirroring the invoice workflow, in CHF or another currency
- PDF preview and export with client/supplier name in filename
- Convert accepted quotes to invoices with one click
- Quote-to-project wizard — generate projects with tasks from accepted quotes
- Bulk PDF export to a chosen folder, mirroring invoices
- Status tracking: draft, sent, accepted, rejected, expired

### Expense Tracking
- Categorized expenses following Swiss tax declaration structure, editable from the list
- Customizable expense categories (add/edit/delete in Settings)
- Drag-and-drop receipt upload (PDF, PNG, JPG, HEIC)
- Receipt OCR (French/German/English) — auto-fills supplier, amount, and dates from dropped PDFs and images
- Smart receipt parsing — recognizes Swiss/German/French/English number formats, month-name dates (e.g. `14-JAN-2024`, `16 avril 2024`), picks the real total over subtotals/VAT lines, and matches suppliers against your existing supplier list for category autofill
- Supplier autocomplete with smart autofill (category + amount)
- Inline editable paid date
- Receipt preview inline
- Paperless inbox: supplier invoices that reached your Paperless-ngx (by email, for example) and aren't expenses yet, each turned into an expense in one confirmation with its PDF as the receipt; dismiss what isn't an expense. Connect it in Upkeep › Connections ([design](docs/superpowers/specs/2026-11-01-paperless-inbox-design.md))

### Income Tracking
- Non-invoice revenue tracking (side income, grants, refunds, interest)
- Year-grouped collapsible table with receipt attachment
- Feeds into P&L and finance overview

### Resources
- Bookmarked links with free-form tags
- Filter by tag, search by name
- Link resources to projects
- Click to open URLs externally

### Wiki
- Vault-style layout: articles grouped by project, back/forward, reading and editing modes
- Links between articles: `/link` or type `[[`, Cmd-click to follow; backlinks with their sentence, outgoing links and unlinked mentions in the side panel
- Graph view of every article and how they link, one cluster per project; drag dots, pan and zoom
- A project's own Markdown files (README, design system, docs) show read-only straight from its folder, with their links in the graph
- Built-in user guide, linked article to article

### Studio upkeep
- Machines and equipment (NAS, 3D printer, monitor, camera...) with their upkeep items: every N days, weeks, months or years, or every N print hours
- What is overdue or due soon on the Upkeep page, in the calendar and in notifications; mark done, snooze, log the service and its cost
- Consumables with stock levels and reorder alerts, subscriptions with renewals you confirm into expenses, warranties, and lending equipment out
- Optional connections to a Synology NAS (disk health), the Bambu Lab cloud (print hours) and Paperless-ngx (the invoice inbox); secrets stay in the macOS Keychain, nothing connects unless you add it
- Share equipment between organisations: an organisation can use another one's machines, upkeep and consumables (Settings › Upkeep › Equipment); project links and calendar events stay with the owner
- Agents can read the machines and what is due through [the MCP server](docs/superpowers/specs/2026-10-27-agent-access-mcp-design.md), and, after asking you, log a service, add or edit machines, upkeep items, consumables and subscriptions, and add links to a machine for the Network page ([Agent access](docs/agent-access.md)); no secrets, no readings history
- Design and decisions: [the Studio upkeep spec](docs/superpowers/specs/2026-10-28-studio-upkeep-design.md)

### Network
- An optional page (Settings › Behaviour) with one card per machine: its service links with a status dot (up, unreachable, error), checked from the Mac every 5 minutes while the page is open, never "down", nothing notifies
- Remote machines: online state and buttons for Screen Sharing (`vnc://`) and other remote-desktop links, opened safely by id
- NAS health: volume usage and drive health from the Synology connection, snapshot dates
- Backups: this Mac's Time Machine, the NAS's newest snapshot, and upkeep items marked "Counts as a backup"
- Works in an organisation that uses another's equipment, showing the owner's last readings
- Design and decisions: [the Network page spec](docs/superpowers/specs/2026-11-02-network-page-design.md)

### Finance & P&L
- Real-time profit & loss overview — only sent/paid/overdue invoices count as revenue (drafts excluded)
- Revenue, operating expenses, social charges breakdown
- Charts and yearly comparison
- Follows Swiss independent worker tax format
- Year-end export: P&L PDF, invoice list with the invoices as sent, expense and other-income lists with receipts — ready for your trustee

### Dashboard
- Customizable drag-and-drop grid layout (react-grid-layout)
- 30+ widget types across financial, client, project, calendar, and productivity categories
- KPIs: revenue, outstanding total, profit margin, quote conversion rate, and more
- Charts: revenue by client, revenue by activity, expense breakdown, cash flow forecast
- Lists: recent invoices, overdue tasks, upcoming deadlines, today's schedule
- Utility: quick create buttons, pinned notes, recent activity feed
- Wiki: recently edited articles and an article count per project
- Layout persistence with reset to defaults

### Additional Features
- **Tabs** — Cmd+T/W, middle-click to open in new tab, Ctrl+Tab cycling
- **Command Palette** (Cmd+K) — quick search and actions
- **Undo/Redo** (Cmd+Z / Cmd+Shift+Z) — full undo/redo with state restoration
- **Context Menus** — right-click on any list row for contextual actions
- **10 Color Themes** — curated full-app palettes (Default, Nord, Rose Pine, Catppuccin, Tokyo Night, Evergreen, Midnight, Sand, Lavender)
- **19 Accent Colors** — customize the app appearance
- **Smooth Animations** — page transitions, card fade-ins, counter animations (with reduce-motion support)
- **Agent access** — let AI agents (Claude Desktop, Claude Code, other MCP apps) read and update your projects, tasks, clients and wiki: off by default, per organisation, never deletes, backs up before the first change; invoices and expenses only on request, read-only ([docs](docs/agent-access.md))
- **Agents** — an optional page that lists your Claude Code agents by needs you / working / idle / done, labelled by project, with answer buttons, a terminal attached to the agent and a Mac notification when one waits; right-click a task, subtask, project or calendar event to start an agent on it in one click ([how](docs/agents.md#start-from-a-task)): off by default, needs the `claude` CLI ([docs](docs/agents.md))
- **Capture and Needs you** — note an idea from any app (Control-Option-Space), have it filed on its project with a brief, and see in one list what agents need from you; an optional watcher starts agents on ready tasks and checks their work ([how](docs/agents.md#the-watcher-and-the-lead)); connect another store of work as a hub ([docs](docs/hub-connector.md))
- **Menu bar** — an optional panel in the Mac menu bar with your agents, Claude plan limits with alerts, and daily routines you run by hand or on a schedule; keeps running when the window is closed ([docs](docs/menu-bar.md))
- **Organisations** — run several fully separate businesses in one install (own database, documents, bank details, preferences and backups per organisation); switch with Cmd+Shift+O
- **Batch Operations** — multi-select with bulk actions on all list pages
- **Saved Filters** — save and quick-apply filter configurations per page
- **Client Activity Timeline** — chronological feed of invoices, quotes, and projects
- **Global Custom Lists** — define reusable option lists in Settings, import/link in Named Table and Workload column editors
- **Duplicate Expense Warning** — detects similar entries on save
- **Resource Duplication Warning** — warns when adding a URL that already exists
- **macOS Native Notifications** — OS-level banners for overdue invoices and backups
- **Notifications** — persistent in-app notifications with unread badges
- **Backup System** — automatic and manual backups with configurable paths
- **Multiple Activities** — manage activities with French and English names in Settings; invoices/quotes print the client's language and charts group them as one
- **Sidebar Keyboard Navigation** — arrow keys move between pages while a sidebar link has the focus
- **Bilingual UI** — English and French interface
- **Auto-Updater** — check for updates and install from within the app
- **Offline-first** — all data stored locally in SQLite, no internet required

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | [Tauri v2](https://v2.tauri.app/) (Rust) |
| Frontend | React 19, TypeScript, Vite |
| Styling | Tailwind CSS v4 |
| Database | SQLite (via tauri-plugin-sql) |
| State | Zustand (UI) + TanStack Query (DB) |
| PDF | @react-pdf/renderer + swissqrbill + pdf-lib |
| Calendar | FullCalendar + macOS EventKit |
| Dashboard | react-grid-layout |
| Charts | Recharts |
| OCR | Apple Vision framework (native, via objc2) |
| Updates | tauri-plugin-updater (GitHub Releases) |
| Notifications | tauri-plugin-notification |
| Forms | React Hook Form + Zod |
| Icons | Lucide React |
| Agents | Claude Code CLI through a PTY (portable-pty), `studiomanager-mcp` sidecar (MCP, stdio), tauri-nspanel for the menu bar panel |

---

## Download

### macOS (Apple Silicon)

Download the latest `StudioManager_x.y.z_aarch64.dmg` from the [Releases](../../releases/latest) page.

### Requirements
- macOS 12.0 (Monterey) or later
- Apple Silicon Mac (M1 or newer). No Intel build is published at the moment.

---

## Installation

1. Download the `.dmg` file from the [Releases](../../releases/latest) page
2. Open the `.dmg` and drag **StudioManager** to your Applications folder
3. Allow the app past Gatekeeper. StudioManager is not notarized (that requires a paid Apple Developer account), so macOS blocks the first launch:
   - **macOS 15 Sequoia and later**: open the app once and dismiss the "Apple could not verify" dialog, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to StudioManager. Confirm with your password or Touch ID.
   - **macOS 12 to 14**: right-click the app in Applications and choose **Open**, then **Open** again in the dialog.
   - **Terminal alternative** (any version): `xattr -dr com.apple.quarantine /Applications/StudioManager.app`
4. The app creates its database automatically — you're ready to go. Later versions install themselves through the built-in updater, so this step is only needed once.

### Data Location

All your data is stored locally at:
```
~/Library/Application Support/ch.studiomanager.app/
```

That folder holds `organisations.json` (the list of your organisations) and one `orgs/<id>/` folder per organisation. Each organisation folder has its own database (`studiomanager.db`), invoice PDFs (`invoices/`), and expense receipts (`receipts/`). This folder persists across app updates.

---

## Screenshots

Taken with fictional demo data.

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Dashboard" width="800">
  <br><em>Dashboard overview</em>
</p>

<p align="center">
  <img src="docs/screenshots/project.png" alt="Project page" width="800">
  <br><em>Projects with the side peek: tasks, workload, tables and linked wiki</em>
</p>

<p align="center">
  <img src="docs/screenshots/invoice.png" alt="Invoice" width="800">
  <br><em>Invoice PDF with Swiss QR-bill</em>
</p>

<p align="center">
  <img src="docs/screenshots/finances.png" alt="Finances" width="800">
  <br><em>Finances with Swiss-format P&L</em>
</p>

---

## Building from Source

### Prerequisites

- [Rust](https://rustup.rs/) (latest stable)
- [Node.js](https://nodejs.org/) 20+
- [Tauri v2 CLI](https://v2.tauri.app/start/prerequisites/)

### Steps

```bash
# Clone the repository
git clone https://github.com/lorisbriguet/StudioManager.git
cd StudioManager

# Install dependencies
npm install

# Build the bundled MCP server once; cargo commands in src-tauri
# (test, clippy, build) fail without it (needs Rust 1.89+)
bash scripts/build-mcp.sh

# Run in development mode (same data folder as the installed app)
npm run tauri dev

# Run in development mode with its own data folder (ch.studiomanager.dev),
# with the Agents page available: the one to use for trying things out
npm run dev:test

# Build for production
npm run tauri build

# Build the separate demo app (own data folder, never published)
npm run build:demo
```

The production build outputs a `.dmg` file in `src-tauri/target/release/bundle/dmg/`.

**Adding a Rust command:** register it in `generate_handler!` (`src-tauri/src/lib.rs`), list it in `COMMANDS` in `src-tauri/build.rs`, and allow it in `src-tauri/permissions/windows.toml`: in `main-window`, and in `menubar-window` only if the menu bar panel calls it. Each window may call only the commands its set allows; tests fail when the three lists disagree. See [the menu bar guide](docs/menu-bar.md#what-the-panel-can-do).

Docs: [CHANGELOG.md](CHANGELOG.md) · [RELEASING.md](RELEASING.md) · [CLAUDE.md](CLAUDE.md) (rules for agents) · [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) · [IDEAS.md](IDEAS.md) · [Tester Guide](docs/GUIDE.md) · [Agent access](docs/agent-access.md) · [Agents](docs/agents.md) · [Hub connector](docs/hub-connector.md) · [Menu bar](docs/menu-bar.md)

---

## Project Structure

```
src/                    # React frontend
  components/           # Reusable UI components
    ui/                 # Design system (Button, Badge, Card, Modal, etc.)
    dashboard/          # Dashboard widget components
    invoice/            # Invoice PDF renderer
    quote/              # Quote PDF renderer
    layout/             # MainLayout, Sidebar, TabBar
    workload/           # Workload tracker components
    agents/             # Agents page (Claude Code sessions, conversation, terminal)
  db/                   # Database layer (queries + React Query hooks; every query key in queryKeys.ts)
  hooks/                # Custom React hooks
  i18n/                 # Internationalization (EN/FR)
  lib/                  # Utilities (backup, PDF, calendar, OCR, exchange rates)
  menubar/              # Menu bar panel (its own window and entry point)
  pages/                # Page components (one per route)
  stores/               # Zustand state stores
  types/                # TypeScript type definitions
src-tauri/              # Tauri/Rust backend
  src/                  # Rust source (commands, EventKit bindings, DB switching)
  capabilities/         # What each window may use (plugins, and the command sets below)
  permissions/          # windows.toml: the app commands each window may call
  migrations/           # SQLite schema migrations
  icons/                # App icons (all sizes)
  mcp/                  # studiomanager-mcp, the MCP server bundled with the app
```

---

## Swiss-Specific Features

StudioManager is designed for Swiss freelancers:

- **QR-Rechnung**: Every invoice includes a Swiss QR payment slip with IBAN and structured reference
- **Tax-ready P&L**: Expense categories and profit & loss structure match the Swiss independent worker tax declaration (Form 2)
- **CHF currency**: Default currency with multi-currency support (CHF equivalent tracked for P&L)
- **VAT exempt**: Designed for businesses below the CHF 100,000 threshold (no VAT calculations)
- **Bilingual**: Full French and English support for both the interface and generated documents

---

## Roadmap

### Features
- [ ] Windows support
- [ ] Meetings block in projects
- [ ] System tray quick-add
- [ ] Project profitability view

Full backlog and bug tracker: [IDEAS.md](IDEAS.md)

---

## Feedback & Bug Reports

Found a bug or have an idea? Open an [issue](../../issues/new). Please include:

- StudioManager version (shown at the bottom of the Settings sidebar) and your macOS version
- What you did, what you expected, and what happened instead
- A screenshot if the problem is visual

Data never leaves your Mac, so if a bug depends on your data, describe it rather than sending the database. The [Tester Guide](docs/GUIDE.md) explains how to reset to a clean state.

---

## License

This project is licensed under the [MIT License](LICENSE).

---

<p align="center">
  Made in Switzerland by <a href="https://lorisbriguet.ch">Loris Briguet</a>
</p>
