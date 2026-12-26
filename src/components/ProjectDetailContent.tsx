import { formatMoney } from "../lib/money";
import { documentDisplayRef, statusLabel } from "../lib/documentDisplay";
import { InvoiceAmount } from "./invoice/InvoiceAmount";
import { useState, useCallback, useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { notify } from "../lib/notify";
import { useProject, useUpdateProject } from "../db/hooks/useProjects";
import { useClient } from "../db/hooks/useClients";
import { useTasksByProject, useSubtasksByProject } from "../db/hooks/useTasks";
import { WorkloadTable } from "./workload/WorkloadTable";
import { ProjectBlockLayout } from "./ProjectBlockLayout";
import type { BlockType } from "../types/project";
import { WorkloadColumnEditor } from "./workload/WorkloadColumnEditor";
import {
  useProjectWorkloadConfig,
  useSetProjectWorkloadConfig,
} from "../db/hooks/useWorkload";
import type { WorkloadColumn } from "../types/workload";
import { DEFAULT_WORKLOAD_COLUMNS } from "../types/workload";
import type { ProjectStatus } from "../types/project";
import { ContextMenu, type ContextMenuState } from "./ui/ContextMenu";
import { useInvoices, useInvoicesByProject, useUpdateInvoice } from "../db/hooks/useInvoices";
import { useQuotes, useQuotesByProject, useUpdateQuote } from "../db/hooks/useQuotes";
import { Badge, Button, DatePicker, ICONS, InlineRename, PageHeader, Select, Textarea, EmptyState, QueryError, DetailSkeleton, ListSkeleton } from "./ui";
import { ProgressBar } from "./ui/Feedback";
import { invoiceStatusVariant, quoteStatusVariant } from "../lib/statusColors";
import { useOpenTab } from "../hooks/useOpenTab";
import { open as openDirectory } from "@tauri-apps/plugin-dialog";
import { revealPath } from "../lib/openExternal";
import { useT } from "../i18n/useT";
import { undoableFromStore, undoTop } from "../lib/undo";
import { ProjectResources } from "./project/ProjectResources";
import { ProjectWikiBlock } from "./project/ProjectWikiBlock";
import { ProjectTasksSection } from "./project/ProjectTasksSection";
import { ProjectNamedTables } from "./project/ProjectNamedTables";
import { EquipmentBlock } from "./upkeep/EquipmentBlock";
import { useChanged } from "../hooks/useChanged";
import { useAppStore } from "../stores/app-store";
import { ProjectAgentSettings } from "./project/ProjectAgentSettings";

interface Props {
  projectId: number;
  /** In a peek panel: the title is a level-2 h2 (the host page owns the h1). */
  compact?: boolean;
  /** Full page: the header's back button. */
  onBack?: () => void;
  /** Full page: extra header actions after the status (delete). */
  actions?: ReactNode;
}

export function ProjectDetailContent({ projectId, compact, onBack, actions }: Props) {
  const projectQuery = useProject(projectId);
  const { data: project } = projectQuery;
  const { data: client } = useClient(project?.client_id ?? "");
  const { data: tasks } = useTasksByProject(projectId);
  const updateProject = useUpdateProject();
  const { data: allSubtasks } = useSubtasksByProject(projectId);

  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? "active");
  const [renaming, setRenaming] = useState(false);
  const [sectionCtxMenu, setSectionCtxMenu] = useState<ContextMenuState<string> | null>(null);
  const openTab = useOpenTab();
  const [editingColumn, setEditingColumn] = useState<{
    column: WorkloadColumn | null;
    index: number;
  } | null>(null);
  const { data: wlConfig } = useProjectWorkloadConfig(projectId);
  const setWlConfig = useSetProjectWorkloadConfig(projectId);
  const t = useT();
  const agentsEnabled = useAppStore((s) => s.agentsEnabled);

  const { data: projectInvoices } = useInvoicesByProject(projectId);
  const { data: projectQuotes } = useQuotesByProject(projectId);
  const { data: allInvoices } = useInvoices();
  const { data: allQuotes } = useQuotes();
  const updateInvoice = useUpdateInvoice();
  const updateQuote = useUpdateQuote();
  const navigate = useNavigate();

  // Unassigned invoices/quotes for this client (no project_id or different project)
  const unlinkedInvoices = useMemo(() =>
    (allInvoices ?? []).filter((inv) => inv.client_id === project?.client_id && inv.project_id == null),
    [allInvoices, project?.client_id]
  );
  const unlinkedQuotes = useMemo(() =>
    (allQuotes ?? []).filter((qt) => qt.client_id === project?.client_id && qt.project_id == null),
    [allQuotes, project?.client_id]
  );

  const wlColumns = wlConfig?.columns ?? DEFAULT_WORKLOAD_COLUMNS;
  const wlTemplateId = wlConfig?.template_id ?? null;

  const handleSaveColumn = useCallback(
    (col: WorkloadColumn) => {
      let next = [...wlColumns];
      if (editingColumn && editingColumn.column) {
        // Editing existing
        next[editingColumn.index] = col;
      } else {
        // Adding new
        next.push(col);
      }
      // Only one column can be the calendar color source — clear others
      if (col.calendarColor) {
        next = next.map((c) =>
          c.key === col.key ? c : { ...c, calendarColor: false }
        );
      }
      setWlConfig.mutate({ templateId: wlTemplateId, columns: next });
    },
    [wlColumns, wlTemplateId, editingColumn, setWlConfig]
  );

  const handleDeleteColumn = useCallback(() => {
    if (editingColumn === null) return;
    const next = wlColumns.filter((_, i) => i !== editingColumn.index);
    // The config mutation pushes its own undo entry.
    const before = undoTop();
    setWlConfig.mutate(
      { templateId: wlTemplateId, columns: next },
      { onSuccess: () => undoableFromStore(t.column_deleted, before) }
    );
  }, [wlColumns, wlTemplateId, editingColumn, setWlConfig, t]);

  if (useChanged(project) && project) setStatus(project.status);

  // A bad id never runs the query: straight to "not found".
  if (project === undefined && projectId) {
    return projectQuery.isError ? (
      <QueryError message={t.load_error_project} onRetry={projectQuery.refetch} retrying={projectQuery.isFetching} />
    ) : (
      <DetailSkeleton />
    );
  }
  if (!project) {
    return (
      <EmptyState
        size={compact ? "sm" : "lg"}
        icon={ICONS.project}
        message={t.project_not_found}
        hint={t.not_found_hint}
        action={compact ? undefined : <Button variant="secondary" onClick={onBack ?? (() => navigate("/projects"))}>{t.back_to_projects}</Button>}
      />
    );
  }

  const totalCount = tasks?.length ?? 0;
  // Weighted progress: each task = 1/totalTasks weight, subdivided by subtasks
  const progress = (() => {
    if (!tasks || tasks.length === 0) return 0;
    const weight = 1 / tasks.length;
    let sum = 0;
    for (const tk of tasks) {
      const subs = allSubtasks?.filter((s) => s.task_id === tk.id) ?? [];
      if (subs.length === 0) {
        if (tk.status === "done") sum += weight;
      } else {
        const doneSubs = subs.filter((s) => s.status === "done").length;
        sum += weight * (doneSubs / subs.length);
      }
    }
    return Math.round(sum * 100);
  })();

  const renderBlock = (type: BlockType): React.ReactNode => {
    switch (type) {
      case "notes":
        return (
          <div>
            <Textarea
              placeholder={t.notes}
              aria-label={t.notes}
              defaultValue={project.notes ?? ""}
              onBlur={(e) => {
                const val = e.target.value;
                if (val !== (project.notes ?? "")) {
                  updateProject.mutate({ id: projectId, data: { notes: val } });
                }
              }}
            />
          </div>
        );
      case "tasks":
        return <ProjectTasksSection projectId={projectId} project={project} tasks={tasks ?? []} allSubtasks={allSubtasks ?? []} compact={compact} />;
      case "workload":
        return (
          <>
            <WorkloadTable
              projectId={projectId}
              onEditColumn={(col, idx) => setEditingColumn({ column: col, index: idx })}
            />
            {editingColumn !== null && (
              <WorkloadColumnEditor
                column={editingColumn.column}
                existingKeys={wlColumns.map((c) => c.key)}
                onSave={handleSaveColumn}
                onDelete={editingColumn.column ? handleDeleteColumn : undefined}
                onClose={() => setEditingColumn(null)}
              />
            )}
          </>
        );
      case "resources":
        return <ProjectResources projectId={projectId} />;
      case "named_tables":
        return <ProjectNamedTables projectId={projectId} />;
      case "invoices":
        return (
          <div className="text-sm">
            {projectInvoices === undefined ? (
              <ListSkeleton size="sm" rows={2} />
            ) : projectInvoices.length === 0 ? (
              <EmptyState size="sm" icon={ICONS.invoice} message={t.no_invoices_yet} />
            ) : (
              <div className="divide-y divide-[var(--color-border-divider)]">
                {projectInvoices.map((inv) => (
                  <button
                    key={inv.id}
                    onClick={() => navigate(`/invoices/${inv.id}/preview`)}
                    className="w-full flex items-center gap-2 py-1.5 text-left hover:bg-[var(--color-hover-row)] rounded-md px-1 transition-colors"
                  >
                    <span className="text-sm truncate">{documentDisplayRef(inv, t)}</span>
                    <InvoiceAmount invoice={inv} className="text-xs text-muted" />
                    <Badge variant={invoiceStatusVariant(inv.status)} className="ml-auto">{statusLabel(inv.status, t)}</Badge>
                  </button>
                ))}
              </div>
            )}
            {unlinkedInvoices.length > 0 && (
              <div className="mt-2">
                <Select
                  value=""
                  aria-label={t.link_invoice.replace(/\.+$/, "")}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) updateInvoice.mutate({ id, data: { project_id: projectId } });
                  }}
                >
                  <option value="">{t.link_invoice}</option>
                  {unlinkedInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.reference.startsWith("DRAFT") ? t.draft : inv.reference} — {formatMoney(inv.total, inv.currency ?? "CHF")}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="mt-2">
              <Button
                variant="secondary"
                icon={ICONS.add}
                onClick={() => navigate(`/invoices/new?project=${projectId}`)}
              >
                {t.new_invoice}
              </Button>
            </div>
          </div>
        );
      case "quotes":
        return (
          <div className="text-sm">
            {projectQuotes === undefined ? (
              <ListSkeleton size="sm" rows={2} />
            ) : projectQuotes.length === 0 ? (
              <EmptyState size="sm" icon={ICONS.quote} message={t.no_quotes_yet} />
            ) : (
              <div className="divide-y divide-[var(--color-border-divider)]">
                {projectQuotes.map((qt) => (
                  <button
                    key={qt.id}
                    onClick={() => navigate(`/quotes/${qt.id}/preview`)}
                    className="w-full flex items-center gap-2 py-1.5 text-left hover:bg-[var(--color-hover-row)] rounded-md px-1 transition-colors"
                  >
                    <span className="text-sm truncate">{documentDisplayRef(qt, t)}</span>
                    <span className="text-xs text-muted">{formatMoney(qt.total, qt.currency)}</span>
                    <Badge variant={quoteStatusVariant(qt.status)} className="ml-auto">{statusLabel(qt.status, t)}</Badge>
                  </button>
                ))}
              </div>
            )}
            {unlinkedQuotes.length > 0 && (
              <div className="mt-2">
                <Select
                  value=""
                  aria-label={t.link_quote.replace(/\.+$/, "")}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    if (id) updateQuote.mutate({ id, data: { project_id: projectId } });
                  }}
                >
                  <option value="">{t.link_quote}</option>
                  {unlinkedQuotes.map((qt) => (
                    <option key={qt.id} value={qt.id}>
                      {qt.reference.startsWith("DRAFT") ? t.draft : qt.reference} — {formatMoney(qt.total, qt.currency)}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="mt-2">
              <Button
                variant="secondary"
                icon={ICONS.add}
                onClick={() => navigate(`/quotes/new?project=${projectId}`)}
              >
                {t.new_quote}
              </Button>
            </div>
          </div>
        );
      case "wiki":
        return <ProjectWikiBlock projectId={projectId} />;
      case "equipment":
        return <EquipmentBlock projectId={projectId} />;
      default:
        return null;
    }
  };

  return (
      <div>
        <PageHeader
          as={compact ? "h2" : "h1"}
          title={renaming ? (
            <InlineRename
              value={project.name}
              label={t.rename}
              onSave={(name) => {
                updateProject.mutate({ id: projectId, data: { name } });
                setRenaming(false);
              }}
              onCancel={() => setRenaming(false)}
            />
          ) : (
            <button type="button" title={t.rename} onClick={() => setRenaming(true)} className="block max-w-full truncate text-left cursor-text rounded focus-accent">
              {project.name}
            </button>
          )}
          back={onBack}
          meta={client && (
            <Link to={`/clients/${client.id}`} className="hover:text-accent-text">
              {client.name}
            </Link>
          )}
          actions={<>
          <Select
            value={status}
            aria-label={t.status}
            onChange={(e) => {
              const v = e.target.value as ProjectStatus;
              setStatus(v);
              updateProject.mutate(
                { id: projectId, data: { status: v } },
                { onSuccess: () => notify.success(t.status_updated) }
              );
            }}
            fullWidth={false}
          >
            <option value="active">{t.active}</option>
            <option value="completed">{t.completed}</option>
            <option value="on_hold">{t.on_hold}</option>
            <option value="cancelled">{t.cancelled}</option>
          </Select>
          {actions}
          </>}
        />

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-4 text-xs">
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-muted">{t.start}</span>
            <DatePicker
              variant="bare"
              fullWidth={false}
              value={project.start_date || null}
              onChange={(v) =>
                updateProject.mutate({
                  id: projectId,
                  data: { start_date: v },
                })
              }
              aria-label={t.start}
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-muted">{t.deadline}</span>
            <DatePicker
              variant="bare"
              fullWidth={false}
              value={project.deadline || null}
              onChange={(v) =>
                updateProject.mutate({
                  id: projectId,
                  data: { deadline: v },
                })
              }
              aria-label={t.deadline}
            />
          </div>
          {project.folder_path ? (
            <Button
              variant="link"
              icon={ICONS.openFolder}
              onClick={() => revealPath(project.folder_path!).catch((e) => notify.error(t.failed_open_folder, e))}
              className="text-muted hover:text-[var(--color-text-secondary)] cursor-pointer"
            >
              {t.folder}
            </Button>
          ) : (
            <Button
              variant="link"
              icon={ICONS.openFolder}
              onClick={async () => {
                const dir = await openDirectory({ directory: true, title: t.set_folder });
                if (typeof dir === "string") {
                  updateProject.mutate({ id: projectId, data: { folder_path: dir } });
                }
              }}
              className="text-muted hover:text-[var(--color-text-secondary)]"
            >
              {t.set_folder}
            </Button>
          )}
        </div>

        {agentsEnabled && <ProjectAgentSettings key={project.id} project={project} />}

        {totalCount > 0 && (
          <ProgressBar value={progress} label={t.progress} showValue className="mb-4" />
        )}

        <ProjectBlockLayout project={project} projectId={projectId} renderBlock={renderBlock} headingAs={compact ? "h3" : "h2"} />

        {sectionCtxMenu && (
          <ContextMenu
            x={sectionCtxMenu.x}
            y={sectionCtxMenu.y}
            onClose={() => setSectionCtxMenu(null)}
            items={[
              { label: t.open_in_new_tab, icon: ICONS.newTab, onClick: () => void openTab(`/projects/${projectId}`, project?.name ?? "") },
            ]}
          />
        )}
      </div>
  );
}

