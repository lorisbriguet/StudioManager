# StudioManager — Ideas & Backlog

## V1.9.0 — Done

- [x] Fix: "Keep N backups" rotation (Tauri v2 readDir compatibility)
- [x] Fix: FOREIGN KEY constraint on project delete (invoices/quotes now unlinked instead)
- [x] Time tracking UX rethink — removed LogTimePopup, TimeEntryLog, Clock button from task rows
- [x] Removed TimeTrackingPage from sidebar/routing
- [x] Time entries management in Settings (filter by date/project, inline edit, delete)
- [x] Cmd+Shift+T quick timer picker (project → task → start from anywhere)
- [x] Dashboard: save/update current layout to active preset
- [x] Invoice aging widget (0-30/31-60/61-90/90+ day overdue brackets)
- [x] Resource duplication warning on URL match
- [x] Global custom lists (Settings CRUD, import/save/unlink in column editors)
- [x] Customizable invoice/quote templates (accent color, font, logo position, margins, field visibility, column order)
- [x] Template editor in Profile with live PDF preview
- [x] Template selector on invoice/quote forms
- [x] Full UX audit — CSS tokens, i18n, accessibility, focus states, consistency

## V1.10.0 — Done (full audit hardening + UI/UX pass)

- [x] Backup/restore rebuilt: all 32 tables covered, atomic restore with automatic safety backup, corrupted/empty-backup guards
- [x] Invoice integrity: QR-bill CHF-only, draft-only deletion (no renumbering/reference reuse), edits preserve historical rates/discounts/due dates, money rounding, loud offline exchange-rate handling
- [x] Silent failures made visible (backup, calendar sync, recurring generation, DB init)
- [x] Client delete: confirmation + full-cascade undo; timer survives restarts; undo/redo hardened (WebKit redo fix); Cmd+Shift+Y reopen tab
- [x] Unsaved-changes guard on every navigation path; Escape closes command palette
- [x] Security: fs scope narrowed, open-in-Finder path validation, FK enforcement in batches
- [x] Local-date correctness (overdue/recurring/aging), calendar month-end fix, recurring multi-period catch-up with anchor days
- [x] Design-system compliance: dark-mode workload tags, shared Button adoption, radius/i18n/aria sweeps (810 EN/FR keys, 113+ aria-labels)
- [x] UX: skeletons on list pages, busy states, empty-state CTAs, ProjectsPage bulk+filters, line-item keyboard reorder, full inline form validation
- [x] ESLint (zero findings), 219 tests, [RELEASING.md](RELEASING.md) guidelines

## V1.12.0 — Done (expense receipt parsing)

- [x] Scoring-based expense parser (`expenseParse.ts`): multi-format amounts (CH/DE/FR/EN), label-aware invoice/due dates with month-name formats, fuzzy known-supplier matching
- [x] German OCR language pack (fra+deu+eng)
- [x] Fix: Income page date prefill read a nonexistent parser field
- [x] Real-receipt eval vs recorded data: invoice date 8% → 83%, amount 10% → 70%

## V1.12.1 — Done (activities i18n)

- [x] Activities as entities with user-editable FR/EN names (migration 006, two-column Settings editor)
- [x] Invoices/quotes store activity_id + language-appropriate text snapshot (PDFs print client language)
- [x] Revenue by Activity dedup via id/name resolution (fixes "Graphisme" / "Graphic Design" / trailing-space triple rows)
- [x] Recurring invoices keep their activity link; seed guarded against concurrent first runs

## V1.14.0 — Done (brand identity)

- [x] Sidebar brand: STUDIO→MANAGER wordmark (expanded) + compact arrow mark (collapsed), inline SVG on currentColor
- [x] New app icon — arrow mark on dark tile with flare rim; Icon Composer doc in `Icon/`, compiled via `scripts/compile-icon.sh` (Assets.car + spec-exact icns), flat set via `tauri icon`
- [x] Untranslated-activity nudge in editor and on EN invoices
- [x] Receipt parser: US dates, month-comma dates, header/id line skips

## V1.15.0 — Done (QoL + audit round 2)

- [x] Backup rotation retries on synced folders (Synology ENOTEMPTY race)
- [x] Full audit round 2: discoverability, button order, type scale, muted contrast, Settings cards, first-run guidance, Save & Preview, Cmd+N / arrow-key nav / Cmd+B sidebar toggle, undo affordance on contact/address/template deletes

## V1.17.0 — Done (presentation mode rebuild + tester docs, 2026-09-15)
- [x] Presentation seed rebuilt for the current schema: relative dates, per-year reference renumbering, activity entities, correct expense categories, VAT-exempt totals, time entries / named table / project wiki / layouts / income, personal data cleared, user guide restored; guarded by `src/__tests__/presentationSeed.test.ts`
- [x] Seed statement splitter made comment- and quote-aware (`src/db/seeds/splitSql.ts`)
- [x] Tester guide [docs/GUIDE.md](docs/GUIDE.md), [README](README.md) corrections, landing page rebuilt and published via GitHub Pages
- [x] Retake the four screenshots in `docs/screenshots/` with the new seed (current ones show the old Jan–Mar data and the real business profile on the invoice)

## V2.0.0 — Done (organisations)

- [x] Organisations with per-org folders (`orgs/<id>/`, each with its own database, `invoices/`, and `receipts/`)
- [x] Organisation registry (`organisations.json`) tracking the list of organisations and the active one
- [x] Sidebar organisation switcher (`OrgSwitcher`)
- [x] Create and manage organisations (`OrgCreateDialog`, `OrganisationsCard` in Settings)
- [x] Per-organisation preferences, namespaced storage keys, and separate backups (`backup-<organisation id>-<timestamp>`)
- [x] One-time upgrade from the legacy single-database layout to `orgs/<id>/`, with full rollback on failure and a rehearsal script (`scripts/rehearse-org-upgrade.sh`) to dry-run it against real data before release

### Manual pass on real data (2026-09-23, dev build driven by UI automation)
All 12 checklist items pass after three fixes found by the pass:
- [x] Seeding a new organisation from the current one failed on runtime-added columns (`business_profile` 18 vs 19 columns) — settings tables are now recreated from the source schema (`seed.rs`)
- [x] Native window title stayed "StudioManager" — `document.title` is not mirrored by Tauri v2; `useWindowTitle` now calls `setTitle` (needs `core:window:allow-set-title`)
- [x] Choosing any backup folder said "not writable" (pre-existing since V1.4.0): the probe file started with a dot and the fs scope rejects dotfiles on Unix — probe renamed `sm-write-test-<ts>.tmp`
- Verified: upgrade of the live folder (rows, files and checksums identical; 175 paths rewritten), rename, create-with-seeding, switch (title, dashboard, finances, per-org sidebar prefs), timer entry logged in the source org only, unsaved-changes prompt with Stay, test and presentation modes exit on switch and keep their files inside the org folder, per-org backups in one parent (`backup-<id>-…`) with isolated restore lists, per-org calendar name/toggle, delete to Trash, relaunch on the last active org with the upgrade snapshot removed
- Follow-ups (parked): after a switch the destination's restored active tab is relabelled Dashboard (navigate to the restored tab instead); `openDb` should use `resetDb` to force a reopen; default calendar name could include the organisation name; legacy backup folders sort after org-prefixed ones in the restore list; `studiomanager_snapshot.db` stays in the org folder after exiting test mode (pre-existing)

## V2.0.1 — Done (maintenance)

- [x] Dependency audit green again: Tiptap 3.31.3 (prototype-pollution and ReDoS advisories), Vitest 4.1.11 (mocker path traversal, dev-only), rustls 0.23.45 (RUSTSEC-2026-0285); lockfile regenerated with npm 11 (npm 10.9 crashes on Vitest's peer set)
- [x] Test Mode and Presentation Mode are demo-build tools now: their Settings category is hidden in the real app (banners and exit paths stay for anyone mid-mode at update time); the Snapshot card moved under Backup
- [x] Docs: guide, [README](README.md) and landing page no longer point testers at Presentation Mode

## V3.6.0 — Done (agents that take work, editable expenses, quote currencies, UI review)

The full list is in [CHANGELOG.md](CHANGELOG.md), section 3.6.0.

- [x] Agents: capture, Inbox, briefs and the Reminders import; a task carries its agent ([#159](https://github.com/lorisbriguet/StudioManager/pull/159), [#160](https://github.com/lorisbriguet/StudioManager/pull/160), [#161](https://github.com/lorisbriguet/StudioManager/pull/161), [#162](https://github.com/lorisbriguet/StudioManager/pull/162))
- [x] Agents: Needs you, the watcher, lead sessions and merging alone; the app opens the pull request, a guard on the watcher's agents ([#164](https://github.com/lorisbriguet/StudioManager/pull/164), [#165](https://github.com/lorisbriguet/StudioManager/pull/165), [#166](https://github.com/lorisbriguet/StudioManager/pull/166), [#167](https://github.com/lorisbriguet/StudioManager/pull/167), [#170](https://github.com/lorisbriguet/StudioManager/pull/170), [#176](https://github.com/lorisbriguet/StudioManager/pull/176), [#178](https://github.com/lorisbriguet/StudioManager/pull/178))
- [x] Hubs: connect one, see its count in Needs you ([#171](https://github.com/lorisbriguet/StudioManager/pull/171), [#177](https://github.com/lorisbriguet/StudioManager/pull/177))
- [x] Run a saved routine from outside the app ([#182](https://github.com/lorisbriguet/StudioManager/pull/182))
- [x] Data: exchange rates, backup folder, stored invoice PDFs, long names, shared equipment; Restore keeps every file ([#197](https://github.com/lorisbriguet/StudioManager/pull/197), [#200](https://github.com/lorisbriguet/StudioManager/pull/200))
- [x] UI: edit an expense, quote currency, unsaved forms, renaming, tabs, narrow windows ([#201](https://github.com/lorisbriguet/StudioManager/pull/201))
- [x] UI review: keyboard and focus, messages, motion, row heights, control height, dark accent, Network and Settings layout ([#202](https://github.com/lorisbriguet/StudioManager/pull/202))
- [x] Dependencies: npm and cargo audits green, SQLite 3.54, sqlx 0.9 and rusqlite 0.43 (the block noted on 0.33 is gone), Tauri 2.13, Rust 1.94.1
- [ ] Left out on purpose: the hub calendar layer and capture into a hub ([plan](docs/superpowers/plans/2026-11-13-agent-orchestrator-4-hubs.md)), proposed for 3.7.0

## V3.5.0 — Done (archive clients, foreign currencies, per-document language, safer backups, new updater key)

The full list is in [CHANGELOG.md](CHANGELOG.md), section 3.5.0.

- [x] Clients: archive instead of delete once a client has issued invoices, hidden from agents too ([#50](https://github.com/lorisbriguet/StudioManager/pull/50), [#61](https://github.com/lorisbriguet/StudioManager/pull/61))
- [x] Expenses in other currencies, booked in CHF at the rate of their date; documents use the rate of their date, VAT threshold warning ([#81](https://github.com/lorisbriguet/StudioManager/pull/81), [#112](https://github.com/lorisbriguet/StudioManager/pull/112))
- [x] Invoices and quotes: language per document, New invoice and New quote from a project ([#103](https://github.com/lorisbriguet/StudioManager/pull/103), [#128](https://github.com/lorisbriguet/StudioManager/pull/128), [#152](https://github.com/lorisbriguet/StudioManager/pull/152))
- [x] Invoice numbers: consecutive on bulk send, kept on undo, given to a draft marked paid or overdue ([#63](https://github.com/lorisbriguet/StudioManager/pull/63), [#69](https://github.com/lorisbriguet/StudioManager/pull/69), [#85](https://github.com/lorisbriguet/StudioManager/pull/85), [#152](https://github.com/lorisbriguet/StudioManager/pull/152))
- [x] Stored invoice PDF kept as sent, every export uses the document's template, trustee export copies the stored PDF and totals in CHF ([#51](https://github.com/lorisbriguet/StudioManager/pull/51), [#78](https://github.com/lorisbriguet/StudioManager/pull/78), [#152](https://github.com/lorisbriguet/StudioManager/pull/152))
- [x] QR bill from the invoice's own address, payer only for a Swiss address; draft marks and file names on PDFs ([#65](https://github.com/lorisbriguet/StudioManager/pull/65), [#139](https://github.com/lorisbriguet/StudioManager/pull/139), [#142](https://github.com/lorisbriguet/StudioManager/pull/142), [#152](https://github.com/lorisbriguet/StudioManager/pull/152))
- [x] Each invoice shown in its own currency with its CHF equivalent, "Draft" instead of the internal id ([#152](https://github.com/lorisbriguet/StudioManager/pull/152), [#153](https://github.com/lorisbriguet/StudioManager/pull/153))
- [x] Calendar: New task button, drag-to-create, Swiss locale; Cmd+N and the palette's New on every list page ([#99](https://github.com/lorisbriguet/StudioManager/pull/99), [#133](https://github.com/lorisbriguet/StudioManager/pull/133))
- [x] Network: Tailscale devices and both Time Machines; the demo build never touches the host Mac ([#36](https://github.com/lorisbriguet/StudioManager/pull/36), [#138](https://github.com/lorisbriguet/StudioManager/pull/138), [#149](https://github.com/lorisbriguet/StudioManager/pull/149), [#153](https://github.com/lorisbriguet/StudioManager/pull/153))
- [x] Backups: consistent snapshot of every organisation, 30 daily + 12 monthly, shared files folder, the pre-restore copy kept ([#49](https://github.com/lorisbriguet/StudioManager/pull/49), [#86](https://github.com/lorisbriguet/StudioManager/pull/86), [#147](https://github.com/lorisbriguet/StudioManager/pull/147))
- [x] Databases: one schema in migrations 014 and 015, WAL everywhere, refuse a newer file, resumable organisations upgrade, restored snapshots migrated ([#53](https://github.com/lorisbriguet/StudioManager/pull/53), [#80](https://github.com/lorisbriguet/StudioManager/pull/80), [#98](https://github.com/lorisbriguet/StudioManager/pull/98), [#122](https://github.com/lorisbriguet/StudioManager/pull/122), [#148](https://github.com/lorisbriguet/StudioManager/pull/148))
- [x] Dashboard: editable at the default window, one layout per organisation, 3.4.0 layouts spread back ([#77](https://github.com/lorisbriguet/StudioManager/pull/77), [#143](https://github.com/lorisbriguet/StudioManager/pull/143), [#145](https://github.com/lorisbriguet/StudioManager/pull/145), [#153](https://github.com/lorisbriguet/StudioManager/pull/153))
- [x] Wiki: no save on open, title kept during the autosave, Cmd+Q writes pending text, Undo after delete ([#139](https://github.com/lorisbriguet/StudioManager/pull/139), [#140](https://github.com/lorisbriguet/StudioManager/pull/140), [#150](https://github.com/lorisbriguet/StudioManager/pull/150))
- [x] Agent access fails closed; the active organisation is ticked when access is switched on ([#144](https://github.com/lorisbriguet/StudioManager/pull/144), [#146](https://github.com/lorisbriguet/StudioManager/pull/146))
- [x] Themes at launch without a flash, light themes on a Dark Mac, French labels and notifications in the current language ([#137](https://github.com/lorisbriguet/StudioManager/pull/137), [#140](https://github.com/lorisbriguet/StudioManager/pull/140), [#143](https://github.com/lorisbriguet/StudioManager/pull/143), [#145](https://github.com/lorisbriguet/StudioManager/pull/145))
- [x] Release build on GitHub: audit first, key kept away from the build, notes from [CHANGELOG.md](CHANGELOG.md), new updater pubkey ([#34](https://github.com/lorisbriguet/StudioManager/pull/34), [#55](https://github.com/lorisbriguet/StudioManager/pull/55), [#90](https://github.com/lorisbriguet/StudioManager/pull/90), [#102](https://github.com/lorisbriguet/StudioManager/pull/102), [#126](https://github.com/lorisbriguet/StudioManager/pull/126), [#134](https://github.com/lorisbriguet/StudioManager/pull/134))
- [x] Under the hood: commands off the main thread, app log, one query-key factory, no SQL in pages, react-hooks lint rules, TypeScript 6, vitest 5 ([#57](https://github.com/lorisbriguet/StudioManager/pull/57), [#97](https://github.com/lorisbriguet/StudioManager/pull/97), [#115](https://github.com/lorisbriguet/StudioManager/pull/115), [#123](https://github.com/lorisbriguet/StudioManager/pull/123), [#130](https://github.com/lorisbriguet/StudioManager/pull/130), [#101](https://github.com/lorisbriguet/StudioManager/pull/101), [#117](https://github.com/lorisbriguet/StudioManager/pull/117))

## V3.4.0 — Done (start an agent from a task, agents polish)

- [x] Menu bar: Cmd+Q stops a running command routine; the panel may call only its 14 commands; menu bar checks in [RELEASING.md](RELEASING.md#menu-bar-checks)
- [x] Agents: flag a conversation (right-click), Flagged group on top; jump-to-latest button; the conversation no longer opens at the first message ([docs](docs/agents.md#the-page))
- [x] Agents: Claude sign-in end date and warnings; new organisations start unticked in Agent access ([Agent access](docs/agent-access.md))
- [x] Sidebar: Expenses shows how many Paperless documents wait to be checked
- [x] "Start work with agent": right-click a task, subtask, project or calendar event ([docs](docs/agents.md#start-from-a-task), [design](docs/superpowers/specs/2026-11-05-agent-from-task-design.md))
- [ ] Follow-ups from its review: calendar "View details" uses the event data from when it was drawn; right-click inside an inline rename in a project's Tasks section shows the agent menu instead of copy/paste; no unit test for `loadAgentItem` or a calendar right-click test
- [ ] Left out on purpose: PR #21 (brief renderer path docs, draft)

## V3.3.1 — Done (agent Upkeep tools back)

- [x] Agent Upkeep tools shipped (they were on an unmerged branch, so 3.3.0 lacked them): service log, machines, upkeep items, consumables, subscriptions, each asking first ([Agent access](docs/agent-access.md))
- [x] New `add_machine_link` tool, links in `get_machine`: agents can fill the Network page
- [x] Release gate in [RELEASING.md](RELEASING.md): open PRs and unmerged branches checked, agent tools checked after install; the MCP protocol test lists every Upkeep tool
- [ ] Left out on purpose: PR #21 (brief renderer path docs, draft) and the old `paperless-inbox-spec` branch (shipped in 3.2.0)

## V3.3.0 — Done (Network page, flat pages, fixes)

- [x] Network page: machine cards with service links and status, remote machines, NAS health, backups (Time Machine, NAS snapshots, upkeep items marked as backups) ([spec](docs/superpowers/specs/2026-11-02-network-page-design.md), [plan](docs/superpowers/plans/2026-11-02-network-page.md))
- [x] Agents and Wiki pages: flat layout with a page header, like Invoices; Upkeep tabs aligned; Network in dashboard-style cards
- [x] Borrowed equipment: readings, disks, typed-in readings and upkeep notices all use the owner's database; borrowers run no syncs
- [x] Undo: redo of status changes, undo of creation removes its calendar event, undo history is per organisation
- [x] Calendar: moving an upkeep event no longer loses it on an organisation switch; "In calendar" is a dropdown
- [x] Unsent task and subtask titles survive leaving the page; `host:port` links open as https

## V3.2.0 — Done (Paperless inbox, fixes)

- [x] Paperless invoice inbox: supplier invoices from Paperless-ngx become expenses in one confirmation ([spec](docs/superpowers/specs/2026-11-01-paperless-inbox-design.md), [plan](docs/superpowers/plans/2026-11-01-paperless-inbox.md))
- [x] Local Network permission declared, so macOS 15+ lets the NAS connection through
- [x] Morning brief comments reach the morning agent again: StudioManager runs the comments server AgentBar used to ([docs](docs/agents.md#morning-brief-comments))
- [x] Agents chat: only what you typed shows as your message (no more skill instructions, task notices or command output); a message with images no longer stays greyed out next to its delivered copy; one-click copy on code blocks
- [x] Agent names: a space becomes "-", other characters a name can't hold are refused as you type
- [x] Tooltips no longer flash in the top left corner; amounts always use the Swiss apostrophe

## V3.1.0 — Done (shared equipment, agents polish)

- [x] Shared equipment: an organisation can use another organisation's machines, upkeep and consumables (Settings › Upkeep › Equipment); project links and calendar events stay with the owner ([spec](docs/superpowers/specs/2026-10-28-studio-upkeep-design.md))
- [x] Wiki dashboard widgets: recently edited articles, article count
- [x] New agent: any folder, not only trusted ones (home, linked project folders and the folders holding them, **Choose…**); an untrusted folder asks before Claude trusts it ([docs](docs/agents.md#new-agent))
- [x] Agents: messages you sent show greyed out until they reach the transcript; the working dots stop once the reply has settled; the conversation holds your place when the window slides; the terminal fits the panel (Claude's footer line no longer cut off)
- [x] Menu bar: one notification badge, rounded panel, no scroll pull-down
- [x] Popovers open in place and only fade (no jump from the corner)
- [x] Component catalogue generators kept in the repo ([docs/catalogue](docs/catalogue/README.md))

## V3.0.0 — Done (agents, menu bar, studio upkeep, UI library)

Design: [specs/2026-10-28-agents-window-design.md](docs/superpowers/specs/2026-10-28-agents-window-design.md)

- [x] UI component library: every form, table, menu, dialog and input on shared components in `src/components/ui/`; tokens by role, one icon map, a DatePicker you can type in, undo on every reversible delete, toasts and empty/loading/error states ([DESIGN-SYSTEM.md](DESIGN-SYSTEM.md))
- [x] Studio upkeep: machines, reminders, consumables, subscriptions, warranties, lending; Synology NAS and Bambu Lab connections with secrets in the Keychain ([spec](docs/superpowers/specs/2026-10-28-studio-upkeep-design.md))
- [x] Settings switch + Agents page: list agents by needs you / working / idle / done, labelled by project; start, read, send, switch model, stop, delete; terminal attached to an agent; Mac notification when one waits ([docs](docs/agents.md))
- [x] Menu bar: the agent bar inside StudioManager, with plan limits, alerts and a Day tab of routines ([docs](docs/menu-bar.md); design: [specs/2026-10-28-menu-bar-design.md](docs/superpowers/specs/2026-10-28-menu-bar-design.md))
- [x] Full check of 2026-10-29: all 43 interface findings and the P1/P2 security and backend findings fixed ([report](docs/audits/2026-10-29-full-check.md)); quieter "needs you" notifications, one row per resumed session; menus no longer flash in the corner
- [x] Follow-up: Cmd+Q stops a command routine still running, and what it started (E.7 of the full check); menu bar checks by hand in [RELEASING.md](RELEASING.md#menu-bar-checks)
- [x] Follow-up: Per-window command ACL (AppManifest): the menu bar panel can call only its 14 commands ([docs](docs/menu-bar.md#what-the-panel-can-do))
- [ ] Follow-up: verify the MCP sidecar the app registers (G.9 of the full check)

## V2.3.0 — Done (wiki vault)

- [x] Wiki as a vault: explorer grouped by project (folders no longer shown), tabs with history, reading/editing modes, `[[` link picker that can create the target
- [x] Side panel: local graph, backlinks with context, outgoing links, unlinked mentions with Link it, outline
- [x] Graph view: force simulation with dragging (ported from a client hub), per-project clusters, labels at a fixed screen size, filters
- [x] Project Markdown files shown read-only from the project folder (rendered in Rust, raw HTML escaped, only safe links kept), linkable from articles, in the graph with file-to-file links
- [x] User guide v3: articles link to each other, resolved at seed time
- [x] Agent server: lossless article round-trip, single `~` as text, `[[Title]]` and `[[file.md]]` links, linking guidance in its instructions
- [x] UI rules: shared TabItem, BottomBar / panel top bar heights (DESIGN-SYSTEM.md, Window Bars)

Follow-ups:
- [x] Dev only: a full Vite reload can call getDb() before the active organisation is known, creating an empty `studiomanager.db` at the data-folder root (harmless, `organisations.json` blocks the legacy upgrade) — make getDb wait for the org
- [ ] Project files are read-only; an "Open in editor" action next to Show in Finder
- [ ] MCP still creates a wiki folder per project on put_wiki_article; folders are no longer shown, so stop creating them
- [ ] A client's design-system toolkit and client folders: their Markdown files are not cross-linked yet

## V2.2.0 — Done (agent access)

- [x] `studiomanager-mcp`, a stdio MCP server bundled in the app (`src-tauri/mcp`): 26 tools for projects, tasks, subtasks, clients, wiki, tool links, folder linking and the due list; invoices, quotes, expenses and P&L read-only behind their own switch
- [x] Safety: no deletes, backup before the first write per session and organisation, writes paused in test/presentation mode, refuses databases the app has not opened, exact-name matching, hidden organisations never named, demo build isolated
- [x] Settings › Agent access card: main switch, per-organisation switches, money switch, connect Claude Desktop (preview + confirm + backup), copy Claude Code command / generic config, recent agent changes
- [x] Live refresh: the app watches the agent change log (`agent-log.jsonl`) and refreshes what an agent's write touched
- [x] Follow-up: in-app user guide article for Agent access
- [ ] Follow-up: agent edits to a task's dates/status reach Apple Calendar only on the next in-app edit
- [x] Follow-up: decide whether new organisations start allowed or unticked once Agent access is on (they start unticked)

## V2.1.0 — Done (demo app)

- [x] Separate **StudioManager Demo** build (`npm run build:demo`, `src-tauri/tauri.demo.conf.json`): own identifier and data folder, dead updater endpoint, no updater artefacts; never published
- [x] Persona seeds under `src/db/seeds/personas/<id>/{config,data}.sql` with a registry and one loader; presentation mode in the real app keeps loading the designer data layer only
- [x] Music persona "Aurore": grants in Income, concerts, a tour, workshops
- [x] Demo-build-only Settings › Data › Demo data card: pick a persona, confirm, load into the current organisation and apply its preferences
- [x] In-app user guide refreshed: new **Organisations** article, per-organisation settings noted, Snapshot documented under Backup, Cmd+Shift+O added; `USER_GUIDE_VERSION` + `isUserGuideOutdated()` in the seed module
- [x] One-time notification per organisation when its wiki guide predates the shipped one, linking to Settings › General › Reset guide (`useGuideUpdateCheck`)
- [ ] Follow-up: a demo persona for a two-person studio, if a presentation ever needs it

### Quality pass (spec + plan: [specs/2026-09-28-v2.1.0-quality-pass.md](docs/superpowers/specs/2026-09-28-v2.1.0-quality-pass.md), [plans/2026-09-28-v2.1.0-quality-pass.md](docs/superpowers/plans/2026-09-28-v2.1.0-quality-pass.md))

- [x] Arrow-key row navigation on **Clients**, **Projects** and **Tasks**, bringing them level with the finance pages; on Tasks the cycle skips collapsed projects
- [x] Double submits blocked on client, task and wiki creation, including the window before the client id was fetched
- [x] Wiki autosave checks the article id when the timer fires and when it flushes on unmount, and surfaces a failed save instead of swallowing it
- [x] Trustee export counts invoice PDFs it could not generate and warns, instead of producing a folder that looks complete
- [x] Income edit form shows translated category names, agreeing with the row badge
- [x] Indexes on `time_entries(project_id)`, `time_entries(date)` and `quotes(client_id)`; resource tags inserted in one statement
- [x] **ProjectDetailContent** 997 to 382 lines (six pieces into `src/components/project/`), **SettingsPage** 1712 to 791 (seven into `src/components/settings/`), **NamedTable** 602 to 363 (`TableCell`, `ColumnEditorPopover`) - all verbatim moves, the last behind 26 characterisation tests written first
- [x] One shared PDF layout behind both documents: **InvoicePDF** 499 to 124, **QuotePDF** 429 to 80, with `src/components/pdf/{documentStyles,PdfDocumentLayout}`; guarded by ten golden snapshots of the element trees required to come back byte-identical
- [x] Receipt preview and attachment flow shared between Expenses and Income
- [x] One shared query module behind invoices and quotes (`src/db/queries/documents.ts`, keyed by `DocumentKind`): list, get, by project, update, update with line items, line items. Insert columns, delete rules, aging and overdue stay per kind. Pinned by `documentQueries.test.ts` (18 tests, exact SQL and parameters for both kinds, written before the move)
- [x] One hook factory behind `useInvoices` / `useQuotes` (`src/db/hooks/documentHooks.ts`): reads, create, update and delete with their undo/redo. Invoices plug in the PDF on save and the draft-only delete. Fixes the quote save refreshing a line-items key nothing used. Pinned by `documentHooks.test.tsx` (22 tests, written before the move)
- [x] Bulk "Mark as sent" gave every selected draft the same number (all but one failed), and its Undo always failed on the revert-to-draft guard. Sends now take turns from picking the number to saving it (in the shared hooks, so double clicks are covered too), the bulk action runs one at a time, and its Undo is one entry that restores every draft (`bulkMarkSent.test.tsx`, invoices and quotes)
- [x] PDF discount line could be a centime off the total (512.55 at 10 % printed 51.25 above a total of 461.29): it now prints subtotal minus total, what was actually deducted (golden case in `pdfGolden.test.tsx`)
- [ ] Follow-up: bulk "Mark as paid" still reverts through the update hook, so each row also pushes its own undo entry next to the bulk one
- [ ] **Declined, not forgotten:** unifying the invoice and quote *forms*. Their overlap is structural, but the invoice carries currency and exchange rates, contacts, purchase orders, delete and quote conversion while the quote carries task import and its own validity rule. A shared form behind a mode flag would hide those differences on the two screens that matter most and have the thinnest coverage.
- [ ] Follow-up: `useListNavigation` clamps focus by array index, so a list shrinking under the user can move the ring to an unrelated row - re-key focus by item id (affects all six wired pages)
- [ ] Follow-up: the Projects card grid steps in reading order, so ArrowDown moves to the next card rather than the one visually below in a multi-column layout - needs Left/Right binding and a column count
- [ ] Follow-up: the Tasks "+" button and subtask creation share the double-submit pattern that was fixed elsewhere
- [ ] Follow-up: `NamedTable` has no optimistic cell update - a cell only reflects an edit once the row query refetches (surfaced by the characterisation tests, pre-existing)

## Agent orchestrator (design draft, 2026-11-12)

Design: [specs/2026-11-12-agent-orchestrator-design.md](docs/superpowers/specs/2026-11-12-agent-orchestrator-design.md), mockups: [the four screens](docs/superpowers/mockups/2026-11-12-agent-orchestrator.html). Approved 2026-11-12; each part gets its own plan.

- [ ] Capture and briefing (built, awaiting a hand check in the app: shortcut, menu bar field, Inbox, brief session, Reminders import; see [the Agents guide](docs/agents.md#capture)): a hotkey field, an inbox, briefs written from the project's wiki ([plan](docs/superpowers/plans/2026-11-12-agent-orchestrator-1-capture.md))
- [ ] A task carries its agent (built, awaiting a hand check in the dev build: stage, linked agents, brief and result, `report_result`; see [the Agents guide](docs/agents.md#a-task-carries-its-agent)): ([plan](docs/superpowers/plans/2026-11-13-agent-orchestrator-2-task-agent.md))
- [ ] The watcher, the lead and "Needs you" (built, not released; hand checks of merging alone and of the resume of a worker with no process still running; see [the Agents guide](docs/agents.md#the-watcher-and-the-lead)): workers on Ready tasks in their own worktree, the cap, the budget rule, the check command, the Stop hook, lead sessions, merging alone per project ([plan](docs/superpowers/plans/2026-11-13-agent-orchestrator-3-watcher-lead.md))
  - For the release notes of the version that ships it:
    - Starting an agent by hand in a repository that sits under a trusted folder now needs the repository itself trusted in Claude Code ([New agent](docs/agents.md#new-agent)).
    - Open StudioManager once with each organisation after updating: the agent tools refuse a database the app has not upgraded yet ([Agent access](docs/agent-access.md#turning-it-on)).
    - The brief session now follows the budget rule and pauses when there is no usage reading from the last 30 minutes, or when the week is ahead of its pace ([the budget](docs/agents.md#the-budget)).
    - The watcher is off by default. Its workers get a worktree under `<project>/.claude/worktrees/`, which shows as untracked unless the project ignores it, and worktrees and branches are never removed by the app.
    - Finished lead sessions (`sm-lead-…`) are kept in the agent list until removed by hand.
    - Merging alone is off by default per project, and never available for a project marked "Belongs to a hub". Tick that flag on every hub project.
    - A number beside the menu bar icon counts what waits in Needs you ([Menu bar](docs/menu-bar.md#turning-it-on)).
- [ ] Hubs: a connector for another store of work, its count in "Needs you", its timeline in the calendar

Candidates, not decided (2026-11-13, from comparing the orchestrator with another project's public contribution process). None is part of the hubs part; each needs its own small design:

- [ ] Numbered, testable behaviours in a brief: a short numbered list of statements from the user's side that a test or a screenshot can confirm. The worker reports against each number (`report_result`) and the lead reads the result against each. Today a brief is free text ([A task carries its agent](docs/agents.md#a-task-carries-its-agent)).
- [ ] Proof attached to a result: `report_result` can carry proof (the test added for a bug fix, the path of a before/after screenshot) and the Check entry shows it. Limits to keep: the watcher never touches the screen, nothing in the demo build, real app data never touched; the proof is the worker's own, made in its worktree.
- [ ] "Needs mocks" as a state: for visual work, a stage or a flag that keeps a task from being started by [the watcher](docs/agents.md#the-watcher-and-the-lead) until a design exists.
- [ ] A terminal pane inside StudioManager showing an agent's live session next to its task (a standard web terminal component plus a shell run by the Rust side; no code from a terminal app under a copyleft licence). Costs: a shell command exposed to the window needs the same care as [Agent access](docs/agent-access.md) and must do nothing in the demo build; an agent started there has the app's screen permissions, not those of the terminal app it is usually started from. The Agents page already attaches a terminal to an agent only, with no free shell ([Terminal](docs/agents.md#terminal)).

## VAT and rounding (studio review D16, 2026-11-06)

Exchange rates now follow the invoice or expense date, and the dashboard warns a VAT-exempt profile from 80% of the CHF 100,000 threshold (calendar-year invoiced turnover). Left for when the studio registers for VAT:

- [ ] **VAT path:** a VAT rate on the business profile (and per line if rates ever differ), a VAT line on invoices, quotes and their PDFs (new golden snapshots), the VAT number on the documents, and VAT in the trustee export and P&L. Needs a new numbered migration that keeps old invoices exempt.
- [ ] **Round totals to 0.05:** a `round_to_0_05` business setting applied to CHF invoice totals, with a rounding line on the PDF. Only matters for cash payments: QR bills and bank transfers take cents, so low priority.

## Full check (2026-10-29)

Eight reading passes by separate agents over everything merged since 2026-10-28 (agents page, menu bar, studio upkeep, UI component library, wiki vault, MCP wiki links): three on the interface, five on security and the backend. Full report: [docs/audits/2026-10-29-full-check.md](docs/audits/2026-10-29-full-check.md). Two high findings (an invalid date still submits a form; a link in an agent reply can navigate the webview away), no critical. The 43 interface findings are being fixed on `worktree-ui-fixes`; D.1/D.2 are fixed in PR #7.

## Audit — round 5, full application (2026-09-28)

Four independent reading passes (correctness/data, security/platform, UI/a11y/perf, tests/tooling) over 51k lines of TypeScript and 2.5k of Rust, plus deterministic tooling. Full report: [docs/audits/2026-09-28-full-audit.md](docs/audits/2026-09-28-full-audit.md). Clean bill on the organisations layer, the data upgrade, SQL parameterisation, capabilities and CSP, the updater chain, and design-system compliance.

### P1
- [x] `docs/screenshots/*.png` on the public site showed the owner's real address, phone, bank details and a scannable QR slip — all four retaken in the StudioManager Demo build (fictional profile), and a real street address dropped from an expense-parser fixture
- [x] Redo after an undone delete re-finds by name and can destroy a different record — fixed in all four hooks, each with a collision test
- [x] QR payment slip swallows render errors — now surfaced to the user, the space-check patch restored in a finally, and the drawing code executed by a test
- [x] CI runs tsc, eslint and vitest on push and PRs (.github/workflows/ci.yml); Rust stays local, documented in the workflow
- [x] `widgets.tsx` now uses the shared useClients() hook, so the truncated query no longer poisons the cache

### P2
- [ ] Golden PDF snapshots record the runner's ICU number formatting (the Swiss U+2019 separator), so they are environment-dependent; CI runs on macOS to match, but injecting a fixed formatter in the tests would make them portable
- [x] `db/index.ts:245-264` re-creates a deleted client address on every startup and org switch — the copy into `client_addresses` now runs once (d65db56)
- [x] QR slip debtor can differ from the invoice header when a client has several addresses — the slip now pays from the invoice's own address (84284c8); since 3.5.0 the slip names the payer only for a Swiss address and leaves the box blank otherwise ([#152](https://github.com/lorisbriguet/StudioManager/pull/152)); a country column on client addresses is still to do (task 128)
- [x] Personal data purged from the public git history (2026-09-28): `scripts/migrate-data.mjs` and the two `attach-*.mjs` scripts dropped from every commit, the eight pre-28-September `docs/screenshots/*.png` blobs stripped, and the street address in the expense-parser fixture replaced — git-filter-repo, then a force-push of `main` and all 36 tags. HEAD's tree is byte-identical; one commit that only touched the stripped images was pruned. GitHub still serves the old objects by direct SHA until it garbage-collects: request drafted in the backup mirror at `~/Documents/GitHub/StudioManager-history-backup-20260928.git/GITHUB-SUPPORT-REQUEST.md`
- [x] No test varies quantities/rates/discount against the computed total; trustee PDFs and the exchange-rate freeze are untested — now `computeTotals.test.ts` (855cc18), `invoiceStoredRate.test.tsx` (stored rate kept on edit) and `trusteeExportFailures.test.tsx` (export, stored PDFs, receipts)
- [x] `SavedFilterBar.tsx:277-278` AND/OR has no i18n key; two screens leak English into French — now `filter_and` / `filter_or` (FR « ET » / « OU »)
- [x] Dashboard widget layout is not organisation-namespaced — layout, widgets, pinned notes and active preset are now `<key>:<organisation id>`; a global copy left by an older build moves to the open organisation on launch
- [x] Dashboard layout is destroyed by a narrow window — now saved only after a drag or resize at full width; narrower windows show a squeezed, view-only copy (no drag or resize) that is never saved. `DashboardPage.tsx:343-348` stores one layout under `lg` but persists whatever `onLayoutChange` reports, so at any smaller breakpoint react-grid-layout's bounds-corrected layout (clamped to 10, 6 or 4 columns) is written back over it. Seen in the demo build: picking a preset at a 1200 pt window left every widget stacked in one column, with `w:6` saved. Keep a layout per breakpoint, or only persist changes the user actually made
- [ ] Three bespoke modals lose Escape and focus trap; workload column menus are mouse-only
- [ ] Receipt filename extension is not sanitised
- [x] CHF formatting duplicated in seven places — every amount now goes through `formatMoney` / `formatMoneyPdf` in `src/lib/money.ts` (8a2e1ac, U1)

## Audit — round 3 (2026-08-31)

Three-lens audit (correctness/data, security/platform, UI/a11y/perf/tests) after v1.15.0. Clean bill: SQL parameterization, osascript runner, wiki allowlist, updater chain, capabilities scope, date/money handling, design-system compliance (0 violations), modal/menu focus management.

### Fixed (2026-08-31)
- [x] PII (IBAN, IDE, phone, address) hardcoded in `scripts/migrate-data.mjs` on a PUBLIC repo — dead one-time script deleted; [RELEASING.md](RELEASING.md) rule updated. NOTE: still in git history; purge with `git filter-repo` if desired (destructive, needs force-push).
- [x] Undo redo fragility — income/contact/address delete redos matched by reference/name instead of the restored id (wrong row deleted if duplicates); now capture `lastInsertId` like invoices (tests: undoRedoCapture.test.tsx; tauri-sql mock now returns the real execute() result shape)
- [x] Recurring-template create/delete undo pushes had no `redo` — Cmd+Shift+Z was a silent no-op
- [x] `execute_batch` unbounded — MAX_BATCH_STATEMENTS=10k guard
- [x] Test-run noise — unmocked `lib/log` in useRecurringCheck.test.tsx

### Open backlog
- [ ] Test coverage: `lib/undo.ts`, `lib/statusColors.ts`, `db/queries/*` have no direct tests (only indirect via hooks/pages) — prioritize undo + money/date queries
- [ ] `useListNavigation`: add `getRowProps(idx)` returning `aria-selected` so keyboard focus is announced (visual ring only today)
- [ ] `pragma_table_info('${table}')` interpolation in `db/index.ts` + `lib/backup.ts` — currently allowlisted/hardcoded (not exploitable), escape or validate as defense-in-depth
- [ ] Perf: memoize row components + `getTagColor`/`statusClasses` in Invoices/Expenses/NamedTable; consider lazy-loading Settings/Finances routes
- [ ] Unify receipt-filename sanitization with backup's stronger `safeName()` (shared `lib/pathSafety.ts`)
- [x] CSP `connect-src https://github.com` breadth — removed (2026-10-29): the update check runs in Rust, the frontend never fetched github.com
- [ ] Invoice PDF recomputes discount from `subtotal * discount_rate` at render — consider storing `discount_amount`

## Audit — round 4, exhaustive (2026-08-31)

Full-coverage pass: deterministic tooling (npm/cargo audit, knip, jscpd, clippy, license-checker, i18n key cross-check) + four agents reading every line of src/pages, src/components+hooks+stores+lib, src/db+src-tauri (~37k lines). Every P1 claim was re-verified by hand; six were rejected as false (discount math, pdfExtract timeout, React Query prefix invalidation ×2, toCHF zero-division, receipt path traversal).

### Clean bill
0 npm vulnerabilities · 0 RustSec vulnerabilities (17 unmaintained-crate warnings are Linux-only gtk deps) · clippy 0 warnings · licenses all permissive · 0 leaked listeners/intervals · design-system compliance 0 violations · transactions atomic (TransactionBatch everywhere it matters) · client cascade delete exemplary

### Dead weight (mechanical cleanup batch)
- [x] Unused npm deps: `@tanstack/react-table`, `@tanstack/react-virtual`, `@tauri-apps/plugin-window-state` (JS binding; Rust side stays)
- [x] Unused files: `scripts/attach-invoices.mjs`, `scripts/attach-receipts.mjs`, `scripts/eval-receipts.mjs` (keep? referenced in IDEAS receipts eval), `src/hooks/useAnimateIn.ts`, `src/lib/queryKeys.ts`
- [x] 4 dead DUPLICATE time queries in `db/queries/tasks.ts:188-289` (getTimeThisWeek etc.) — live versions are in timeEntries.ts; the dead ones even have divergent semantics (filter by task.updated_at) — delete before someone imports the wrong one
- [x] ~18 further unused exports + 9 unused types (knip 2026-08-31 output), incl. `isListInUse` stub that always returns false
- [x] 46 unused i18n keys (verify dynamic `t[expr]` access for: dark, light, annual, biannual before deleting)

### Correctness / UX (P2)
- [x] Silent-failure class: no global mutation onError and these lack local ones — Calendar event drag/resize, ClientDetail saveField + createContact, Wiki debounced article save, ProjectDetail delete, NamedTable save-as-list
- [x] Wiki debounced save: id checked at fire time and on the unmount flush, with onError surfacing (v2.1.0). Note: not reachable in today's UI - the editor fully remounts between articles - so this is defensive
- [x] Keyboard nav parity: Tasks/Projects/Clients wired to `useListNavigation` (v2.1.0)
- [x] Double-submit windows: Clients quick-create, TasksPage Enter and the Wiki new-article button guarded (v2.1.0); the Tasks "+" button and subtask create remain
- [x] Trustee export: failed invoice PDFs are counted and reported; the `exporting` flag already reset in a finally (v2.1.0)
- [x] ResourcesPage tag-loading effect: stale entry - the `cancelled` guard has been there since the file was written (verified v2.1.0)
- [x] IncomePage edit form renders category values raw - fixed, both sites now use the same translation (v2.1.0)
- [x] `createResource` inserts tags in a loop - now one statement (v2.1.0); blank tags are dropped rather than stored as empty rows
- [x] Missing indexes added (v2.1.0)
- [ ] SavedFilterBar portal menu lacks role/ARIA parity with ContextMenu

### Polish (P3)
- [x] Duplication debt (4.1%): PDFs and the Expenses/Income receipt preview extracted (v2.1.0); the invoice and quote forms deliberately left separate, see V2.1.0 above
- [x] Component bloat: NamedTable, ProjectDetailContent and SettingsPage all split (v2.1.0)
- [ ] Memoize per-row color/status computations (category IIFE in ExpensesPage, getTagColor, statusClasses); React.memo row components
- [ ] dirty-guard `confirming` flag → promise-based lock
- [ ] notifyError dedupe contract broken by interpolated message in useAutoBackup (latch already prevents spam)
- [ ] appleCalendar subtask sync builds task→project map by fetching all tasks — JOIN instead
- [ ] Dependency drift: ~28 patch/minor updates pending; majors (FullCalendar 7, react-table 9 → moot if dep deleted, TS 7) stay deferred

## Maintenance — dependency audit (2026-08-12)

### Do now (safe batch) — Done (2026-08-14)
- [x] `npm audit fix` — 14 vulnerabilities → 0
- [x] `npm update` — ~36 minor/patch bumps within current majors (incl. happy-dom CVE fixes, all Tauri plugins, React 19.2.8, TanStack Query 5.101, tiptap 3.30)
- [x] `cargo update` + rusqlite 0.31 → 0.32 (bundled SQLite 3.45 → 3.46.1). 0.33+ blocked: tauri-plugin-sql's sqlx pins libsqlite3-sys 0.30 and Cargo's `links` rule forbids two SQLite copies — done in 3.6.0 with plugin 2.7 (sqlx 0.9)
- [x] lucide-react 0.577 → 1.31 (no renamed icons in use)
- [x] @testing-library/jest-dom 6 → 7 (dev-only)

### Plan as own branch — Done (2026-08-14)
- [x] Vite 7 → 8 (Rolldown) + @vitejs/plugin-react 6 — bundling ~6.4s → ~0.8s, vitest 4.1 compatible unchanged
- [x] Replace tesseract.js with Apple Vision OCR (`VNRecognizeTextRequest`) via the `ocr_image_text` Rust command (fixed JXA script, argv-only, fr/de/en) — HEIC read natively so the sips conversion command was removed too; live-OCR unit test on a committed fixture. Re-run the receipt eval against recorded data to quantify accuracy vs tesseract

### Deferred — revisit later
- [ ] TypeScript 5.9 → 7.x (Go-native compiler, ~10x builds) — BLOCKED until TS 7.1 ships its stable API and typescript-eslint supports it
- [ ] FullCalendar 6 → 7 — new temporal-polyfill peer dep, package restructure, custom CSS breaks; upgrade only when v7 features are wanted
- [x] TanStack Table 8 → 9 — no longer applies: `@tanstack/react-table` was removed as unused (see Dead weight above)

## Bug fixes — reported (2026-08-12) — Done (2026-08-14)

- [x] Charges sociales (CS) not rendered in the Finances data visualization — social charges now returned as per-category rows (`social_charge_categories`) and included in the expense breakdown pie
- [x] Editing paid date: Enter key doesn't trigger save. App-wide sweep done: paid-date modal, workload column editor (name + formula), client detail fields and address editor all submit on Enter
- [x] Invoice export from preview with "mark as sent and export": export now re-fetches the updated invoice (fresh reference + stored PDF) instead of the stale closure copy; mutation errors close the modal with a toast. Stored PDFs also render with template/billing address/project/reminder props so they match the preview

## UX/UI improvements (2026-08-12) — Done (nudge shipped in v1.14.0)

- [x] "Detected from receipt" indicators — accent border + "From receipt" chip with one-click clear on OCR-prefilled fields (expense + income forms); marker clears on edit or suggestion pick
- [x] Supplier merge tool in Settings — suggested variant groups (token-subset heuristic) + manual multi-select, canonical pick, single-UPDATE relink with per-row undo
- [x] Untranslated-activity nudge — badge in Settings editor (and on first EN-client invoice) where name_fr === name_en
- [x] Stable chart colors per activity — hash of stable key (activity id / name / category code) instead of sorted index; also fixed client/category/project-time charts
- [x] Dashboard year switcher — header dropdown feeding a DashboardYearContext consumed by all 13 year-scoped widgets
- [x] YoY deltas on dashboard KPIs — "+X% vs last year" on Invoiced/Expenses/Net, hidden when the prior year is empty
- [x] One-click "mark paid today" on invoice/expense rows — already existed via context menus; the invoice row action now has undo (drafts excluded: no revert to draft once numbered)
- [x] Undo toast for expense/income deletion — already covered by the existing undoableFromStore pattern (verified)

## Security hardening (2026-08-12)

- [x] Retire arbitrary osascript execution (2026-08-14) — Calendar sync + PDF/HEIC extraction moved to Rust commands in `src-tauri/src/apple.rs` with fixed scripts; user data passed via argv only (`on run argv` / JXA `function run(argv)`), HEIC runs `sips` directly with no shell; `shell:allow-execute` dropped from capabilities (`shell:allow-open` kept for browser URLs). Mail sharing was already a Rust command
- ~~Notarize the app~~ — dropped: requires the paid Apple Developer Program, which we're not getting. Unsigned builds rely on the Gatekeeper bypass: right-click-open on macOS 12–14, System Settings → Privacy & Security → Open Anyway on macOS 15+ (documented in [docs/GUIDE.md](docs/GUIDE.md) and the [README](README.md))
- [x] Automate dependency auditing (2026-08-14) — weekly GitHub Action runs `npm audit` + `cargo audit`; two unfixable sqlx-transitive advisories ignored with reasons in `src-tauri/.cargo/audit.toml`
- [x] Smoke-test the osascript migration (2026-08-14): Calendar sync (timed + all-day + deletion), PDF receipt parsing, HEIC Vision OCR, Mail sharing, export dialogs, dashboard year switcher, supplier merge — all verified in the running app

## Audit — full app (2026-08-14)

Five-front audit (security, data integrity, frontend quality, performance, tests/Rust). Verdict: fundamentally healthy — zero critical findings; parameterized SQL, fixed-script argv-only osascript, path canonicalization, batch transactions and snapshot undo all confirmed solid. npm/cargo audits clean, 302+8 tests green, lint/tsc zero findings.

### P0 — correctness — Done (2026-08-14)
- [x] DB snapshots ignore SQLite WAL — snapshots now use VACUUM INTO, restore uses the SQLite online backup API (safe on a live DB), mode exits clean up -wal/-shm; proven by tmp-DB roundtrip tests incl. uncheckpointed-WAL capture (src-tauri/src/dbfiles.rs)
- [x] Supplier-merge undo is now a single TransactionBatch (restoreSupplierNames)
- [x] Recurring catch-up cap raises a toast + notification; malformed next_due skipped with a visible error; useRecurringCheck hook now tested (drafts per period, cap, corrupt-date guard)

### P1 — user-visible — Done (2026-08-14)
- [x] Draft-warning overlays now use the shared Modal (Escape/focus trap/restore); QuotePreviewPage's "mark sent & export" also got the fresh-reference fix invoices received earlier
- [x] "Receipt will be attached:" now i18n'd (receipt_will_be_attached)
- [x] Non-token colors replaced with warning/indigo/success tokens (SettingsPage mode controls, InvoicesPage recurring badge, widgets StatusDot)
- [x] Trustee export batch-fetches all line items in one query (rendering stays sequential — @react-pdf concurrent renders have wedged before)
- [x] Calendar sync batch-fetches project + task maps (no per-row lookups; tested)
- [x] Silent .catch(() => {}) now log (version, snapshot check, drag-drop listener)

### P2 — hardening/hygiene — Done (2026-08-14)
- [x] run_osascript: per-integration timeouts (kill after 15-30s), 16 MB output cap with pipe draining, commands moved to the blocking pool
- [x] share_pdf_via_mail converted to the fixed-script argv pattern (last interpolated AppleScript removed)
- [x] tiptap Link: explicit allowlist (https?:// and /wiki?) — javascript:/data:/file: can never be stored
- [x] Expense category lookups memoized as a Map
- [x] CREATE INDEX on hot columns (idempotent, ensureSchema)
- [x] Invoice delete redo tracks the restored row id
- [x] Finances page banner when counted foreign-currency invoices lack a CHF equivalent (form already blocks new ones)
- [x] Design-system: address dropzone → card radius; Settings sandbox controls kept as token-compliant custom buttons (small-button rounded-md is spec-compliant)
- [x] Shared useReceiptDrop + useDetectedFields hooks (−200 duplicated lines). File splits of SettingsPage/widgets deliberately skipped — churn outweighs benefit today

### P3 — missing tests + bundle — Done (2026-08-14)
- [x] Tests added: useRecurringCheck, backup I/O (in-memory fs: CSVs, rotation, safety backup, wipe order, empty-backup abort), dirty-guard, tab store, bulkPdfExport, Rust convert_placeholders (now skips $N inside string literals) + json_to_sql
- [x] Bundle: Calendar (274 kB) and Wiki (410 kB) lazy-loaded — main chunk 4.1 → 3.4 MB (gzip 1.31 → 1.11 MB). recharts stays (dashboard is the default route); PDF stack stays (woven through export paths — revisit only if it hurts)

### Receipt eval — Vision vs recorded data (2026-08-14, scripts/eval-receipts.mjs)
- Image receipts via Vision OCR (n=11): supplier 91%, amount 91%, date 64% — clearly better than the tesseract-era baseline (~70% amounts)
- PDF receipts via PDFKit text (n=112): supplier 59%, amount 67%, date 78% — parser headroom on older receipt layouts, not OCR
- [x] RESOLVED: 75 receipts + 22 invoice PDFs "missing" were stale absolute paths from the pre-rename bundle identifier (ch.lorisbriguet.studiomanager); the files were all present under ch.studiomanager.app. Live DB rewritten (123/123 verified resolving) and an idempotent ensureSchema migration now heals any DB restored from a pre-rename backup
- [x] Parser accuracy on older PDF receipt layouts (2026-08-14) — US MM/DD/YYYY dates (incl. trailing time), "DD Mon, YYYY", header/metadata-line skips for the supplier fallback. Remaining eval gap is ground-truth artifacts (recorded payment dates vs printed invoice dates, CHF card charges vs foreign totals, supplier nicknames) — not parser bugs

False alarms reviewed and rejected: $LAST_INSERT_ID injection (i64-only), localStorage mode switching (webview already has execute_batch by design), javascript:/file: URLs via shell.open (plugin's default validator blocks them), supplier-merge finance invalidation (finance never aggregates by supplier).

## UI design audit — round 2 (2026-08-14) — shipped in v1.15.0

Code-level review by three design lenses (visual language, layout consistency, interaction). Verdict: the token system is excellent (zero hardcoded grays, 301 token usages, full dark-mode parity, reduced-motion respected); the design debt sits in discoverability, paradigm consistency and micro-typography. A visual (screenshot) pass is still pending — needs Screen Recording permission or user-provided captures.

### Discoverability (highest impact)
- [x] Row-action menu trigger (Settings2) is invisible until hover on Invoices/Expenses/Quotes — make it persistently visible at rest (muted)
- [x] IncomePage has no row context menu at all (delete only) — bring it to parity with Expenses
- [x] Contact/address card edit affordances are hover-only — always-visible edit control

### Form paradigms & flows
- [x] Button order: inline Card forms put Save leftmost while modals put primary rightmost (macOS convention) — standardize primary-rightmost everywhere; consistent action placement on full-page forms
- [x] "Save & preview" on the invoice form to collapse the save → list → hover → menu → export flow

### Typography & tokens
- [x] Fold ad-hoc font sizes (text-[13px]/[11px]/[9px]) into the documented scale
- [x] Slightly darken --color-muted (borderline WCAG AA ~4.4:1 at the 10-11px sizes it dominates)
- [x] Document spacing rhythm + type scale in [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) (py-[7px]-style one-offs exist)

### Information architecture & guidance
- [x] SettingsPage: card-based sectioning per topic (currently one undifferentiated 1,679-line column)
- [x] FinancesPage: empty state for fresh profiles + clearer chart sectioning
- [x] First-run guidance for Dashboard/Calendar/Wiki (list pages already have good EmptyState CTAs)

### Keyboard & undo
- [x] Cmd+N for new invoice/expense/income; arrow-key row navigation + keyboard path to the row menu
- [x] Undo for recurring-template delete and contact/address operations (currently permanent)

Reviewer claims rejected: "radius hierarchy inverted" (frequency ≠ inversion), "PageHeader missing on half the pages" (spot-checked false; only Dashboard/Settings are custom, defensibly), "under-elevated" (flat border-defined depth with overlay-only shadows is a deliberate, good model).

## Planned — features (pre-1.12 backlog)

### Meetings block in projects
- Separate `meetings` table: title, date, start_time, end_time, location, attendees (JSON: contact IDs + free text names), project_id, tracked_minutes
- Status: upcoming/done — auto-flip based on date
- Project block: card layout (date, time, attendees, location) in modular project layout
- Calendar: meetings auto-appear in calendar view
- Time tracking: manual timer (same as tasks) + auto-log duration (end - start) when meeting is done
- Attendees: dropdown from client contacts + free text custom names
- Auto-invoicing: "Add meetings" button on invoice form compiles all project meetings into one line item (total hours x rate)

### System tray quick-add
- Tauri system tray / menu bar icon
- Actions: start timer (project → task picker), log time, create expense
- Accessible without opening the full app window

### Project profitability view
- Per-project P&L: invoiced amount vs. time cost (hours x rate) vs. expenses
- Display in project detail or as a dashboard widget

## Studio upkeep — later connectors

Follow-ups to [the Studio upkeep spec](docs/superpowers/specs/2026-10-28-studio-upkeep-design.md) (v1 ships Synology DSM and Bambu Lab cloud):

- [ ] Bambu Lab over the LAN only (MQTT, no cloud account), for people who keep the printer offline
- [ ] Prusa printers (PrusaLink / Connect): print hours and job state
- [ ] UniFi (network gear): firmware age and device health
- [x] Agent write access for upkeep (mark done, log a service) once the read tools have proven themselves

## Dashboard pages (set aside 2026-11-02)

- [ ] Several dashboard pages as tabs under the title, each its own widget grid, stored per organisation (also fixes the dashboard layout being shared between organisations through global localStorage keys). Mocked up and chosen during the [Network page](docs/superpowers/specs/2026-11-02-network-page-design.md) brainstorm, then replaced by that page.

## UI behaviors on Vercel's UI SDK (set aside 2026-11-20)

[UI SDK](https://github.com/vercel-labs/ui) (`@ui-sdk/react` + `@ui-sdk/core`) is a library of behaviors with no styles: keyboard navigation, focus, selection, dismissal, popups and their ARIA. Adopting it keeps the look and [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md); only the hand-written behavior inside `src/components/ui/` is replaced.

- Worth it: Modal, Popover, Dropdown, Select, ContextMenu, Tooltip and DatePicker (about 2,000 lines, mostly keyboard and focus code) map to its dialog, popover, menu, select, tooltip and date-picker. Checkbox, Toggle, SegmentedControl and tabs map too.
- Not worth it: Button, Badge, Card, Table, StatTile and the other purely visual blocks. dnd-kit and cmdk stay.
- Keep each component's name and props so the pages that import them don't change. The cost is the visual and keyboard check of every page, not the code: a few days for the overlays.
- Blocked: still in beta (`0.1.0-beta.13` on 2026-11-19, repo four weeks old, near-daily releases), untested in a Tauri WebKit webview.
- [ ] Revisit at 1.0. First step: a one-day trial swapping Dropdown (647 lines) on a branch, same props, checked against the dropdown spec.

## Low Priority

- [ ] Resizable side peek snap positions
- [ ] Mobile app companion
