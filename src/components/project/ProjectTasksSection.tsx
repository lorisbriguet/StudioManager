import { Fragment, useState, useCallback } from "react";
import { ChevronRight } from "lucide-react";
import { deleteWithUndo } from "../../lib/undo";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import {
  useCreateTask,
  useUpdateTask,
  useCreateSubtask,
  useUpdateSubtask,
  useDeleteTask,
  useDeleteSubtask,
  useReorderSubtasks,
} from "../../db/hooks/useTasks";
import { TaskDatePicker } from "../TaskDatePicker";
import { effectivePriority, type TaskPriority } from "../../types/task";
import { useTimerActions } from "../../hooks/useTimerActions";
import { useT } from "../../i18n/useT";
import { PriorityBadge } from "./PriorityBadge";
import { SortableSubtaskRow } from "./SortableSubtaskRow";
import {
  AddRow,
  Checkbox,
  ICONS,
  IconButton,
  FilterChip,
  EditTrigger,
  InlineRename,
  EmptyState,
  ContextMenu,
  type ContextMenuState,
} from "../ui";
import { useDraftKeys } from "../../stores/draft-store";
import { useStartAgentOn } from "../../hooks/useStartAgentOn";
import { StageChip, AgentResultButton } from "./StageChip";
import { TaskAgentPanel } from "./TaskAgentPanel";
import { agentMenuItems, type AgentTarget } from "../../lib/agentStart";

export function ProjectTasksSection({ projectId, project, tasks, allSubtasks }: {
  projectId: number;
  project: { name: string };
  tasks: import("../../types/task").Task[];
  allSubtasks: import("../../types/task").Subtask[];
  compact?: boolean;
}) {
  const t = useT();
  const draftKey = useDraftKeys();
  const createTask = useCreateTask();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createSubtask = useCreateSubtask();
  const updateSubtask = useUpdateSubtask();
  const deleteSubtask = useDeleteSubtask();
  const reorderSubtasks = useReorderSubtasks();
  const { activeTimer, toggleTimer } = useTimerActions();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const [taskFilter, setTaskFilter] = useState<"todo" | "done" | "all">("todo");
  const [expandedTasks, setExpandedTasks] = useState<Set<number>>(new Set());
  const [editingTask, setEditingTask] = useState<number | null>(null);
  const [editingSubtask, setEditingSubtask] = useState<number | null>(null);
  const [hoveredSubtask, setHoveredSubtask] = useState<number | null>(null);
  // Subtasks whose stage chip opened their agent panel.
  const [openSubPanels, setOpenSubPanels] = useState<Set<number>>(new Set());
  const toggleSubPanel = (id: number) =>
    setOpenSubPanels((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const { enabled: agentsOn, start: startAgentOn } = useStartAgentOn();
  // Rows have no menu of their own; the agent item is the only entry, so no handler while agents are off.
  const [agentMenu, setAgentMenu] = useState<ContextMenuState<AgentTarget> | null>(null);
  const openAgentMenu = (target: AgentTarget) =>
    agentsOn
      ? (e: React.MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          setAgentMenu({ x: e.clientX, y: e.clientY, item: target });
        }
      : undefined;

  const totalCount = tasks.length;

  const addTask = (title: string) =>
    createTask.mutateAsync({
        project_id: projectId,
        title,
        description: "",
        status: "todo",
        priority: "low",
        due_date: null,
        end_date: null,
        start_time: null,
        end_time: null,
        reminder: null,
        scheduled_start: null,
        scheduled_end: null,
        notes: "",
        sort_order: totalCount,
      });

  const handleTimerToggle = useCallback(async (taskId: number) => {
    await toggleTimer(taskId, projectId, project.name);
  }, [toggleTimer, projectId, project.name]);

  return (
    <div>
      <div className="flex justify-end mb-2">
        <div className="flex gap-1">
          {(["todo", "done", "all"] as const).map((f) => (
            <FilterChip key={f} active={taskFilter === f} onClick={() => setTaskFilter(f)}>
              {f === "todo" ? t.todo : f === "done" ? t.done : t.all}
            </FilterChip>
          ))}
        </div>
      </div>

      <AddRow verbatim className="mb-3" placeholder={t.new_task} draftKey={draftKey("task", projectId)} onAdd={addTask} />

      <div className="space-y-0.5">
        {tasks.filter((tk) => taskFilter === "all" ? true : taskFilter === "done" ? tk.status === "done" : tk.status !== "done").map((tk) => {
          const subtasks = allSubtasks.filter((s) => s.task_id === tk.id);
          const filteredSubtasks = taskFilter === "all" ? subtasks : subtasks.filter((s) => taskFilter === "done" ? s.status === "done" : s.status !== "done");
          const isExpanded = expandedTasks.has(tk.id);
          const doneSubtasks = subtasks.filter((s) => s.status === "done").length;

          return (
            <div key={tk.id}>
              <div className="flex items-center gap-2 py-1.5 group/task" onContextMenu={openAgentMenu({ kind: "task", id: tk.id })}>
                <IconButton
                  onClick={() => {
                    const next = new Set(expandedTasks);
                    if (next.has(tk.id)) next.delete(tk.id);
                    else next.add(tk.id);
                    setExpandedTasks(next);
                  }}
                  size="xs"
                  label={isExpanded ? t.collapse : t.expand}
                  icon={ChevronRight}
                  iconClassName={`transition-transform ${isExpanded ? "rotate-90" : ""}`}
                />
                <Checkbox
                  checked={tk.status === "done"}
                  aria-label={`${t.mark_done}: ${tk.title}`}
                  onChange={(e) => {
                    if (e.target.checked) e.target.classList.add("check-pop");
                    updateTask.mutate({ id: tk.id, data: { status: tk.status === "done" ? "todo" : "done" } });
                  }}
                  onAnimationEnd={(e) => (e.target as HTMLElement).classList.remove("check-pop")}
                />
                {editingTask === tk.id ? (
                  <InlineRename
                    verbatim
                    value={tk.title}
                    label={t.rename}
                    onSave={(title) => {
                      updateTask.mutate({ id: tk.id, data: { title } });
                      setEditingTask(null);
                    }}
                    onCancel={() => setEditingTask(null)}
                    className="flex-1 text-sm"
                  />
                ) : (
                  <EditTrigger
                    onEdit={() => setEditingTask(tk.id)}
                    className={`flex-1 text-sm cursor-text ${tk.status === "done" ? "line-through text-muted" : ""}`}
                  >
                    {tk.title}
                  </EditTrigger>
                )}
                <StageChip kind="task" id={tk.id} stage={tk.stage} status={tk.status} />
                {subtasks.length > 0 && <span className="text-xs text-muted">{doneSubtasks}/{subtasks.length}</span>}
                <PriorityBadge
                  priority={effectivePriority(tk.priority, tk.due_date, tk.end_date)}
                  onClick={() => {
                    const next = PRIORITY_CYCLE[(PRIORITY_CYCLE.indexOf(tk.priority) + 1) % PRIORITY_CYCLE.length];
                    updateTask.mutate({ id: tk.id, data: { priority: next } });
                  }}
                />
                <TaskDatePicker
                  dueDate={tk.due_date} endDate={tk.end_date} startTime={tk.start_time}
                  endTime={tk.end_time} reminder={tk.reminder}
                  onChange={(vals) => updateTask.mutate({ id: tk.id, data: vals })}
                />
                <IconButton
                  icon={activeTimer?.taskId === tk.id ? ICONS.stopTimer : ICONS.startTimer}
                  label={activeTimer?.taskId === tk.id ? t.stop_timer : t.start_timer}
                  size="xs"
                  tone="accent"
                  color={activeTimer?.taskId === tk.id ? "danger" : undefined}
                  onClick={() => handleTimerToggle(tk.id)}
                  className={
                    activeTimer?.taskId === tk.id
                      ? ""
                      : "opacity-0 pointer-events-none group-hover/task:opacity-100 group-hover/task:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto"
                  }
                />
                <IconButton size="xs"
                  icon={ICONS.delete}
                  label={t.delete}
                  tone="danger"
                  onClick={() => deleteWithUndo(deleteTask, tk.id, t.toast_task_deleted)}
                  reveal="task" className="pointer-events-none group-hover/task:pointer-events-auto"
                />
              </div>
              {isExpanded && (
                <div className="ml-9 border-l border-[var(--color-border-divider)] pl-3 pb-1">
                  <TaskAgentPanel kind="task" item={tk} />
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => setHoveredSubtask(null)} onDragEnd={(event: DragEndEvent) => {
                    // Rows move under a stationary cursor — clear the hover
                    // state so no handle sticks around (#335)
                    setHoveredSubtask(null);
                    const { active, over } = event;
                    if (!over || active.id === over.id) return;
                    const ids = subtasks.map((s) => s.id);
                    const fromIdx = ids.indexOf(Number(active.id));
                    const toIdx = ids.indexOf(Number(over.id));
                    if (fromIdx !== -1 && toIdx !== -1) {
                      ids.splice(fromIdx, 1);
                      ids.splice(toIdx, 0, Number(active.id));
                      reorderSubtasks.mutate(ids);
                    }
                  }}>
                  <SortableContext items={filteredSubtasks.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                  {filteredSubtasks.map((s) => (
                    <Fragment key={s.id}>
                    <SortableSubtaskRow id={s.id} hovered={hoveredSubtask === s.id} onHoverChange={setHoveredSubtask} onContextMenu={openAgentMenu({ kind: "subtask", id: s.id })}>
                      <Checkbox
                        checked={s.status === "done"}
                        aria-label={`${t.mark_done}: ${s.title}`}
                        onChange={(e) => {
                          if (e.target.checked) e.target.classList.add("check-pop");
                          updateSubtask.mutate({ id: s.id, data: { status: s.status === "done" ? "todo" : "done" } });
                        }}
                        onAnimationEnd={(e) => (e.target as HTMLElement).classList.remove("check-pop")}
                      />
                      {editingSubtask === s.id ? (
                        <InlineRename
                          verbatim
                          value={s.title}
                          label={t.rename}
                          onSave={(title) => {
                            updateSubtask.mutate({ id: s.id, data: { title } });
                            setEditingSubtask(null);
                          }}
                          onCancel={() => setEditingSubtask(null)}
                          className="flex-1 text-xs"
                        />
                      ) : (
                        <EditTrigger
                          onEdit={() => setEditingSubtask(s.id)}
                          className={`flex-1 text-xs cursor-text ${s.status === "done" ? "line-through text-muted" : ""}`}
                        >
                          {s.title}
                        </EditTrigger>
                      )}
                      <StageChip kind="subtask" id={s.id} stage={s.stage} status={s.status} onClick={() => toggleSubPanel(s.id)} />
                      <AgentResultButton id={s.id} stage={s.stage} status={s.status} result={s.result} onClick={() => toggleSubPanel(s.id)} />
                      <TaskDatePicker
                        dueDate={s.due_date} endDate={s.end_date} startTime={s.start_time}
                        endTime={s.end_time} reminder={s.reminder}
                        onChange={(vals) => updateSubtask.mutate({ id: s.id, data: vals })}
                      />
                      <IconButton size="xs"
                        icon={ICONS.delete}
                        label={t.delete}
                        tone="danger"
                        onClick={() => deleteWithUndo(deleteSubtask, s.id, t.toast_subtask_deleted)}
                        reveal="sub" className="pointer-events-none group-hover/sub:pointer-events-auto"
                      />
                    </SortableSubtaskRow>
                    {openSubPanels.has(s.id) && <TaskAgentPanel kind="subtask" item={s} />}
                    </Fragment>
                  ))}
                  </SortableContext>
                  </DndContext>
                  <AddRow
                    verbatim
                    className="mt-1"
                    placeholder={t.new_subtask}
                    draftKey={draftKey("subtask", tk.id)}
                    onAdd={(title) =>
                      createSubtask.mutateAsync({ task_id: tk.id, title, status: "todo", due_date: null, end_date: null, start_time: null, end_time: null, reminder: null, sort_order: subtasks.length })
                    }
                  />
                </div>
              )}
            </div>
          );
        })}
        {tasks.length === 0 ? (
          <EmptyState size="sm" icon={ICONS.task} message={t.no_tasks_yet} />
        ) : taskFilter !== "all" && tasks.every((tk) => (tk.status === "done") !== (taskFilter === "done")) && (
          <EmptyState size="sm" message={taskFilter === "todo" ? t.project_tasks_all_done : t.project_tasks_none_done} />
        )}
      </div>
      {agentMenu && (
        <ContextMenu
          x={agentMenu.x}
          y={agentMenu.y}
          onClose={() => setAgentMenu(null)}
          items={agentMenuItems(agentsOn, startAgentOn, agentMenu.item)}
        />
      )}
    </div>
  );
}

const PRIORITY_CYCLE: TaskPriority[] = ["low", "medium", "high"];
