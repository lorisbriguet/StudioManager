import { useEffect, useState, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { NavLink, useNavigate, useLocation } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { BrandLogo, BrandMark } from "../BrandLogo";
import { OrgSwitcher } from "./OrgSwitcher";
import { OrgCreateDialog } from "../OrgCreateDialog";
import { useAppStore } from "../../stores/app-store";
import { useOpenTab } from "../../hooks/useOpenTab";
import { confirmIfDirty } from "../../lib/dirty-guard";
import { useUnreadNotificationCount } from "../../db/hooks/useNotifications";
import { useUpkeepOverview } from "../../db/hooks/useUpkeep";
import { usePaperlessInbox } from "../../db/hooks/usePaperlessInbox";
import { useNeedsYouCount } from "../../db/hooks/useNeedsYou";
import { setNeedsCount } from "../../lib/agents";
import { useTimerActions } from "../../hooks/useTimerActions";
import { useT } from "../../i18n/useT";
import type { UIKey } from "../../i18n/ui";
import { BOTTOM_BAR, CountBadge, ICONS, IconButton, Tooltip, navIcon, navItemClass } from "../ui";

type NavItem = { to: string; icon: LucideIcon; labelKey: UIKey };
type SidebarItem = NavItem | { divider: true };

const navItems: SidebarItem[] = [
  { to: "/", icon: ICONS.dashboard, labelKey: "dashboard" },
  { to: "/clients", icon: ICONS.client, labelKey: "clients" },
  { to: "/projects", icon: ICONS.project, labelKey: "projects" },
  { to: "/tasks", icon: ICONS.task, labelKey: "tasks" },
  { to: "/calendar", icon: ICONS.calendar, labelKey: "calendar" },
  { divider: true },
  { to: "/wiki", icon: ICONS.wikiArticle, labelKey: "wiki" },
  { to: "/agents", icon: ICONS.agents, labelKey: "agents" },
  { to: "/network", icon: ICONS.network, labelKey: "network" },
  { to: "/resources", icon: ICONS.resource, labelKey: "resources" },
  { to: "/upkeep", icon: ICONS.upkeep, labelKey: "upkeep" },
  { divider: true },
  { to: "/invoices", icon: ICONS.invoice, labelKey: "invoices" },
  { to: "/quotes", icon: ICONS.quote, labelKey: "quotes" },
  { to: "/expenses", icon: ICONS.expense, labelKey: "expenses" },
  { to: "/income", icon: ICONS.income, labelKey: "income" },
  { to: "/finances", icon: ICONS.finances, labelKey: "finances" },
  { divider: true },
  { to: "/notifications", icon: ICONS.notifications, labelKey: "notifications" },
  { to: "/profile", icon: ICONS.profile, labelKey: "profile" },
  { to: "/settings", icon: ICONS.settings, labelKey: "settings" },
];

/** A label that stays in place while the width moves: out in the first 80 ms, back once the width has landed. */
const fade = (shown: boolean) =>
  `transition-opacity duration-instant ${shown ? "opacity-100 delay-normal" : "opacity-0"}`;

export function Sidebar() {
  const collapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const showTasksPage = useAppStore((s) => s.showTasksPage);
  const showIncome = useAppStore((s) => s.showIncome);
  const agentsEnabled = useAppStore((s) => s.agentsEnabled);
  const showNetworkPage = useAppStore((s) => s.showNetworkPage);
  const { data: unreadCount = 0 } = useUnreadNotificationCount();
  const { overdueCount } = useUpkeepOverview();
  // Paperless documents waiting to be checked on the Expenses page (not linked or dismissed).
  const toCheckCount = usePaperlessInbox().items.filter((i) => i.state === "new").length;
  // What waits in Agents › Needs you: the badge here and the number beside the menu bar icon.
  const needsYouCount = useNeedsYouCount();
  const agentsCount = agentsEnabled ? needsYouCount : 0;
  useEffect(() => {
    setNeedsCount(agentsCount).catch(() => {});
  }, [agentsCount]);
  const openTab = useOpenTab();
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();

  // Filter visible nav items (non-divider only for keyboard nav)
  const visibleLinks = useMemo(() => {
    return navItems.filter((item): item is NavItem => {
      if ("divider" in item) return false;
      if (item.labelKey === "tasks" && !showTasksPage) return false;
      if (item.labelKey === "income" && !showIncome) return false;
      if (item.labelKey === "agents" && !agentsEnabled) return false;
      if (item.labelKey === "network" && !showNetworkPage) return false;
      return true;
    });
  }, [showTasksPage, showIncome, agentsEnabled, showNetworkPage]);

  const navRef = useRef<HTMLElement>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const navLinks = () => Array.from(navRef.current?.querySelectorAll<HTMLElement>("[data-nav-link]") ?? []);

  // Up/Down go through the pages while a sidebar link has the focus (Tab, or
  // Left in Settings and Profile). Anywhere else the arrows belong to the page.
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const links = navLinks();
    const idx = links.indexOf(e.target as HTMLElement);
    if (idx === -1) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const len = visibleLinks.length;
      const next = (idx + (e.key === "ArrowDown" ? 1 : -1) + len) % len;
      const { to } = visibleLinks[next];
      void confirmIfDirty(to).then((ok) => {
        if (!ok) return;
        links[next].focus();
        links[next].scrollIntoView?.({ block: "nearest" });
        navigate(to);
      });
    } else if (e.key === "ArrowRight" && ["/settings", "/profile"].includes(visibleLinks[idx].to)) {
      // Into the page's own sidebar, which listens while nothing has the focus.
      e.preventDefault();
      const { to } = visibleLinks[idx];
      void confirmIfDirty(to).then((ok) => {
        if (!ok) return;
        links[idx].blur();
        navigate(to);
      });
    } else if (e.key === "Escape") {
      links[idx].blur();
    }
  };

  // Settings and Profile hand the focus back with Left.
  useEffect(() => {
    const handler = () => {
      navLinks()[visibleLinks.findIndex((item) => item.to === location.pathname)]?.focus();
    };
    window.addEventListener("sidebar-focus", handler);
    return () => window.removeEventListener("sidebar-focus", handler);
  }, [visibleLinks, location.pathname]);

  // All items (including dividers) for rendering
  const allVisible = useMemo(() => {
    return navItems.filter((item) => {
      if ("divider" in item) return true;
      if (item.labelKey === "tasks" && !showTasksPage) return false;
      if (item.labelKey === "income" && !showIncome) return false;
      if (item.labelKey === "agents" && !agentsEnabled) return false;
      if (item.labelKey === "network" && !showNetworkPage) return false;
      return true;
    });
  }, [showTasksPage, showIncome, agentsEnabled, showNetworkPage]);

  return (
    <aside
      aria-label={t.sidebar}
      className={`flex flex-col border-r border-sidebar-border bg-sidebar h-full overflow-hidden transition-[width] duration-normal ease-move ${
        collapsed ? "w-16" : "w-56"
      }`}
    >
      <div className="relative flex items-center h-14 shrink-0 border-b border-sidebar-border">
        <span aria-hidden={collapsed || undefined} className={`absolute left-5.5 ${fade(!collapsed)}`}><BrandLogo className="h-6" /></span>
        <span aria-hidden={!collapsed || undefined} className={`absolute left-5 ${fade(collapsed)}`}><BrandMark className="h-3.5" /></span>
      </div>
      <div className="px-2 pt-2">
        <OrgSwitcher collapsed={collapsed} onCreate={() => setCreateOpen(true)} />
      </div>
      <OrgCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} />
      <nav ref={navRef} onKeyDown={handleKeyDown} aria-label={t.main_navigation} className="flex-1 py-2 overflow-y-auto">
        {allVisible.map((item, i) => {
          if ("divider" in item) {
            return (
              <div key={`d-${i}`} className="my-2 mx-3 border-t border-[var(--color-border-divider)]" />
            );
          }
          const label = t[item.labelKey];
          const isNotifications = item.labelKey === "notifications";
          const isUpkeep = item.labelKey === "upkeep";
          const isExpenses = item.labelKey === "expenses";
          const isAgents = item.labelKey === "agents";
          const badgeCount = isNotifications
            ? unreadCount
            : isUpkeep
              ? overdueCount
              : isExpenses
                ? toCheckCount
                : isAgents
                  ? agentsCount
                  : 0;
          // Collapsed, the link is only an icon: it takes its name from aria-label and shows it in a Tooltip.
          const collapsedName = badgeCount > 0 ? `${label} (${badgeCount})` : label;
          const link = (
            <NavLink
              key={item.to}
              to={item.to}
              aria-label={collapsed ? collapsedName : undefined}
              data-nav-link
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  void openTab(item.to);
                }
              }}
              className={({ isActive }) =>
                `${navItemClass({ active: isActive, size: "md", fill: false })} mx-2 overflow-hidden`
              }
            >
              <span className="relative">
                {navIcon(item.icon)}
                {badgeCount > 0 && (
                  <CountBadge value={badgeCount} tone="danger" max={9} className="absolute -top-1.5 -right-1.5" />
                )}
              </span>
              <span className={`whitespace-nowrap ${fade(!collapsed)}`}>{label}</span>
            </NavLink>
          );
          return collapsed ? (
            <Tooltip key={item.to} content={collapsedName}>
              {link}
            </Tooltip>
          ) : (
            link
          );
        })}
      </nav>
      <TimerIndicator collapsed={collapsed} />
      <div className={`${BOTTOM_BAR} border-sidebar-border px-2`}>
        <IconButton
          icon={collapsed ? ICONS.expandSidebar : ICONS.collapseSidebar}
          label={collapsed ? t.expand_sidebar : t.collapse_sidebar}
          title={`${collapsed ? t.expand_sidebar : t.collapse_sidebar} (⌘B)`}
          onClick={toggleSidebar}
          className="mx-auto"
        />
      </div>
    </aside>
  );
}

function TimerIndicator({ collapsed }: { collapsed: boolean }) {
  const { activeTimer, stopAndSave } = useTimerActions();
  const t = useT();
  const [elapsed, setElapsed] = useState("");

  useEffect(() => {
    if (!activeTimer) return;
    const tick = () => {
      const diff = Math.floor((Date.now() - activeTimer.startedAt) / 1000);
      const h = Math.floor(diff / 3600);
      const m = Math.floor((diff % 3600) / 60);
      const s = diff % 60;
      setElapsed(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeTimer]);

  if (!activeTimer) return null;

  return (
    <div className="px-3 py-2 border-t border-sidebar-border">
      <div className="flex items-center gap-2 text-xs">
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-danger opacity-45" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--color-danger)]" />
        </span>
        {!collapsed && (
          <>
            <div className="flex flex-col min-w-0 flex-1">
              <span className="font-medium text-[var(--color-danger-text)] tabular-nums">{elapsed}</span>
              {activeTimer.projectName && (
                <span className="text-muted truncate">{activeTimer.projectName}</span>
              )}
            </div>
            <IconButton
              icon={ICONS.stopTimer}
              label={t.stop_timer}
              color="danger"
              onClick={() => stopAndSave()}
            />
          </>
        )}
      </div>
    </div>
  );
}
