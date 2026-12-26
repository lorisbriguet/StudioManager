import { formatMoney } from "../lib/money";
import { isDraftDocument } from "../lib/draftDocument";
import { statusLabel } from "../lib/documentDisplay";
import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Command } from "cmdk";
import type { LucideIcon } from "lucide-react";
import { useAppStore } from "../stores/app-store";
import { confirmIfDirty } from "../lib/dirty-guard";
import { newEntityFor, requestNewItem } from "../lib/newEntity";
import { useT } from "../i18n/useT";
import { Modal, Kbd, ICONS, ICON_SIZE, ICON_STROKE, MENU_GROUP_LABEL } from "./ui";
import { useClients } from "../db/hooks/useClients";
import { useProjects } from "../db/hooks/useProjects";
import { useInvoices } from "../db/hooks/useInvoices";
import { useMachines } from "../db/hooks/useUpkeep";
import { useChanged } from "../hooks/useChanged";
import { pickableClients } from "../types/client";

export function CommandPalette() {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const close = useAppStore((s) => s.closeCommandPalette);
  const toggle = useAppStore((s) => s.toggleCommandPalette);
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();
  const [search, setSearch] = useState("");

  // However it was closed (Esc, a click outside, Cmd+K), it opens empty.
  if (useChanged(open) && open) setSearch("");

  const { data: clients } = useClients();
  const { data: projects } = useProjects();
  const { data: invoices } = useInvoices();
  const { data: machines } = useMachines();

  // Cmd+K to toggle
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [toggle]);

  const go = async (path: string) => {
    // Close first so the unsaved-changes dialog isn't shown under the palette
    close();
    if (await confirmIfDirty(path)) navigate(path);
  };

  // The same "new item" as Cmd+N on that page (lib/newEntity.ts).
  const goNew = async (page: string) => {
    const entity = newEntityFor(page);
    if (!entity) return;
    if (entity.kind === "task") {
      // The New task form opens over the current page, nothing to leave;
      // on a project page it preselects that project, like Cmd+N there.
      const here = newEntityFor(location.pathname);
      close();
      useAppStore.getState().openNewTask(here?.kind === "task" ? here.projectId : entity.projectId);
    } else if (entity.kind === "route") {
      await go(entity.to);
    } else {
      close();
      if (!(await confirmIfDirty(page))) return;
      requestNewItem(page);
      navigate(page);
    }
  };

  return (
    <Modal open={open} onClose={close} position="top" size="md" padding={false} aria-label={t.search_or_jump}>
      <Command
        className="overflow-hidden"
        shouldFilter={true}
      >
        <div className="flex items-center gap-2 px-4 border-b border-[var(--color-border-divider)]">
          <ICONS.search size={ICON_SIZE.callout} className="text-muted shrink-0" />
          <Command.Input
            value={search}
            onValueChange={setSearch}
            placeholder={t.search_or_jump}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            className="w-full py-3 text-base outline-none bg-transparent border-none"
            autoFocus
          />
          <Kbd>Esc</Kbd>
        </div>

        <Command.List className="max-h-80 overflow-y-auto p-2">
          <Command.Empty className="py-6 text-center text-sm text-muted">
            {t.no_results}
          </Command.Empty>

          {/* Quick actions */}
          <Command.Group heading={<GroupHeading>{t.quick_actions}</GroupHeading>}>
            <PaletteItem icon={ICONS.add} label={t.new_task_action} onSelect={() => goNew("/tasks")} />
            <PaletteItem icon={ICONS.add} label={t.new_client} onSelect={() => goNew("/clients")} />
            <PaletteItem icon={ICONS.add} label={t.new_project} onSelect={() => goNew("/projects")} />
            <PaletteItem icon={ICONS.add} label={t.new_invoice} onSelect={() => goNew("/invoices")} />
            <PaletteItem icon={ICONS.add} label={t.new_quote} onSelect={() => goNew("/quotes")} />
            <PaletteItem icon={ICONS.add} label={t.new_expense} onSelect={() => goNew("/expenses")} />
            <PaletteItem icon={ICONS.add} label={t.new_income} onSelect={() => goNew("/income")} />
            <PaletteItem icon={ICONS.add} label={t.new_article} onSelect={() => goNew("/wiki")} />
          </Command.Group>

          {/* Navigation */}
          <Command.Group heading={<GroupHeading>{t.navigate}</GroupHeading>}>
            <PaletteItem icon={ICONS.dashboard} label={t.dashboard} onSelect={() => go("/")} />
            <PaletteItem icon={ICONS.client} label={t.clients} onSelect={() => go("/clients")} />
            <PaletteItem icon={ICONS.project} label={t.projects} onSelect={() => go("/projects")} />
            <PaletteItem icon={ICONS.task} label={t.tasks} onSelect={() => go("/tasks")} />
            <PaletteItem icon={ICONS.calendar} label={t.calendar} onSelect={() => go("/calendar")} />
            <PaletteItem icon={ICONS.invoice} label={t.invoices} onSelect={() => go("/invoices")} />
            <PaletteItem icon={ICONS.quote} label={t.quotes} onSelect={() => go("/quotes")} />
            <PaletteItem icon={ICONS.expense} label={t.expenses} onSelect={() => go("/expenses")} />
            <PaletteItem icon={ICONS.finances} label={t.finances} onSelect={() => go("/finances")} />
            <PaletteItem icon={ICONS.profile} label={t.profile} onSelect={() => go("/profile")} />
            <PaletteItem icon={ICONS.settings} label={t.settings} onSelect={() => go("/settings")} />
          </Command.Group>

          {/* Clients search */}
          {pickableClients(clients).length > 0 && (
            <Command.Group heading={<GroupHeading>{t.clients}</GroupHeading>}>
              {pickableClients(clients).map((c) => (
                <PaletteItem
                  key={c.id}
                  icon={ICONS.client}
                  label={c.name}
                  subtitle={c.id}
                  onSelect={() => go(`/clients/${c.id}`)}
                />
              ))}
            </Command.Group>
          )}

          {/* Projects search */}
          {projects && projects.length > 0 && (
            <Command.Group heading={<GroupHeading>{t.projects}</GroupHeading>}>
              {projects.map((p) => (
                <PaletteItem
                  key={p.id}
                  icon={ICONS.project}
                  label={p.name}
                  subtitle={statusLabel(p.status, t)}
                  onSelect={() => go(`/projects/${p.id}`)}
                />
              ))}
            </Command.Group>
          )}

          {/* Machines search */}
          {machines && machines.length > 0 && (
            <Command.Group heading={<GroupHeading>{t.upkeep_tab_machines}</GroupHeading>}>
              {machines.map((m) => (
                <PaletteItem
                  key={m.id}
                  icon={ICONS.upkeep}
                  label={m.name}
                  subtitle={[m.maker, m.model].filter(Boolean).join(" ")}
                  onSelect={() => go(`/upkeep/machines/${m.id}`)}
                />
              ))}
            </Command.Group>
          )}

          {/* Invoices search */}
          {invoices && invoices.length > 0 && (
            <Command.Group heading={<GroupHeading>{t.invoices}</GroupHeading>}>
              {invoices.map((inv) => (
                <PaletteItem
                  key={inv.id}
                  icon={ICONS.invoice}
                  label={isDraftDocument(inv)
                    ? [t.draft, clients?.find((c) => c.id === inv.client_id)?.name].filter(Boolean).join(" · ")
                    : inv.reference}
                  subtitle={formatMoney(inv.total, inv.currency || "CHF")}
                  onSelect={() => go(`/invoices/${inv.id}/edit`)}
                />
              ))}
            </Command.Group>
          )}
        </Command.List>

        <div className="flex items-center gap-4 px-4 py-2 border-t border-[var(--color-border-divider)] text-[10px] text-muted">
          <span className="flex items-center gap-1">
            <Kbd>&uarr;&darr;</Kbd>
            {t.palette_navigate}
          </span>
          <span className="flex items-center gap-1">
            <Kbd>&crarr;</Kbd>
            {t.palette_open}
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd>
            {t.palette_close}
          </span>
        </div>
      </Command>
    </Modal>
  );
}

/** A group heading: the menu group label (SECTION_LABEL), as in every other menu. */
function GroupHeading({ children }: { children: string }) {
  return <span className={`block ${MENU_GROUP_LABEL}`}>{children}</span>;
}

function PaletteItem({
  icon: Icon,
  label,
  subtitle,
  onSelect,
}: {
  icon: LucideIcon;
  label: string;
  subtitle?: string;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      onSelect={onSelect}
      className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm cursor-pointer hover:bg-[var(--color-hover-row)] data-[selected=true]:bg-[var(--color-accent-light)] data-[selected=true]:text-accent-text"
    >
      <div className="w-7 h-7 rounded-md bg-[var(--color-input-bg)] flex items-center justify-center shrink-0">
        <Icon size={ICON_SIZE.callout} strokeWidth={ICON_STROKE.nav} />
      </div>
      <span className="flex-1">{label}</span>
      {subtitle && <span className="text-xs text-muted">{subtitle}</span>}
    </Command.Item>
  );
}
