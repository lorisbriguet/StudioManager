import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as q from "../queries/projects";
import * as tq from "../queries/tasks";
import * as wq from "../queries/workload";
import type { Project } from "../../types/project";
import { useUndoStore } from "../../stores/undo-store";
import { getLabels } from "../../lib/notify";
import { qk } from "../queryKeys";

export function useProjects() {
  return useQuery({ queryKey: qk.projects.all, queryFn: q.getProjects });
}

export function useProjectsByClient(clientId: string) {
  return useQuery({
    queryKey: qk.projects.byClient(clientId),
    queryFn: () => q.getProjectsByClient(clientId),
    enabled: !!clientId,
  });
}

export function useProject(id: number) {
  return useQuery({
    queryKey: qk.projects.detail(id),
    queryFn: () => q.getProject(id),
    enabled: !!id,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_project" },
    mutationFn: async (data: Omit<Project, "id" | "created_at" | "updated_at">) => {
      const id = await q.createProject(data);
      useUndoStore.getState().push({
        label: `${getLabels().undo_create_project} "${data.name}"`,
        execute: async () => {
          await q.deleteProject(id);
          qc.invalidateQueries({ queryKey: qk.projects.all });
        },
        redo: async () => {
          await q.createProject(data);
          qc.invalidateQueries({ queryKey: qk.projects.all });
        },
      });
      return id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.projects.all }),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_project" },
    mutationFn: async ({
      id,
      data,
    }: {
      id: number;
      data: Partial<Omit<Project, "id" | "created_at" | "updated_at">>;
    }) => {
      const prev = await q.getProject(id);
      await q.updateProject(id, data);
      if (prev) {
        const prevData: Record<string, unknown> = {};
        for (const key of Object.keys(data)) {
          prevData[key] = (prev as unknown as Record<string, unknown>)[key];
        }
        useUndoStore.getState().push({
          label: `${getLabels().undo_update_project} "${prev.name}"`,
          execute: async () => {
            await q.updateProject(id, prevData as Partial<Omit<Project, "id" | "created_at" | "updated_at">>);
            qc.invalidateQueries({ queryKey: qk.projects.all });
            if ("status" in data) {
              qc.invalidateQueries({ queryKey: qk.tasks.all });
              qc.invalidateQueries({ queryKey: qk.subtasks.all });
            }
          },
        });
      }
    },
    onSuccess: (_result, { id, data }) => {
      // Opened again before it is read again, the project shows what was just
      // saved: its notes field keeps the text it opens with.
      qc.setQueryData<Project | null>(qk.projects.detail(id), (project) => project && { ...project, ...data });
      qc.invalidateQueries({ queryKey: qk.projects.all });
      // V1.11 C1: project status drives task/subtask visibility queries
      // (cancelled/completed projects' tasks are hidden), so status changes
      // must refresh task lists too — but only status changes; unconditional
      // invalidation would refetch every task list on each notes autosave.
      if ("status" in data) {
        qc.invalidateQueries({ queryKey: qk.tasks.all });
        qc.invalidateQueries({ queryKey: qk.subtasks.all });
      }
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_delete_project" },
    mutationFn: async (id: number) => {
      const prev = await q.getProject(id);
      // Snapshot tasks, subtasks, and workload rows before cascade delete destroys them
      const tasks = await tq.getTasksByProject(id);
      const subtasks = await tq.getSubtasksByProject(id);
      const workloadRows = await wq.getWorkloadRows(id);
      const workloadConfig = await wq.getProjectWorkloadConfig(id);
      await q.deleteProject(id);
      if (prev) {
        useUndoStore.getState().push({
          label: `${getLabels().undo_delete_project} "${prev.name}"`,
          execute: async () => {
            const { id: _id, created_at, updated_at, ...data } = prev;
            const newProjectId = await q.createProject(data);
            // Restore tasks with new project ID, mapping old task IDs to new ones
            const taskIdMap = new Map<number, number>();
            for (const task of tasks) {
              const { id: oldTaskId, created_at: _c, updated_at: _u, calendar_event_id: _cal, ...taskData } = task;
              const newTaskId = await tq.createTask({ ...taskData, project_id: newProjectId });
              taskIdMap.set(oldTaskId, newTaskId);
            }
            // Restore subtasks with mapped task IDs
            for (const sub of subtasks) {
              const newTaskId = taskIdMap.get(sub.task_id);
              if (!newTaskId) continue;
              const { id: _sid, created_at: _c, updated_at: _u, calendar_event_id: _cal, ...subData } = sub;
              await tq.createSubtask({ ...subData, task_id: newTaskId });
            }
            // Restore workload config
            if (workloadConfig.columns) {
              await wq.setProjectWorkloadConfig(newProjectId, workloadConfig.template_id, workloadConfig.columns);
            }
            // Restore workload cell data on recreated tasks
            for (const row of workloadRows) {
              const newTaskId = taskIdMap.get(row.id);
              if (!newTaskId) continue;
              await wq.updateWorkloadRow(newTaskId, {
                cells: row.cells,
                sort_order: row.sort_order,
                tracked_minutes: row.tracked_minutes,
                planned_minutes: row.planned_minutes,
              });
            }
            qc.invalidateQueries({ queryKey: qk.projects.all });
            qc.invalidateQueries({ queryKey: qk.tasks.all });
            qc.invalidateQueries({ queryKey: qk.subtasks.all });
            qc.invalidateQueries({ queryKey: qk.workload.all });
            qc.invalidateQueries({ queryKey: qk.workload.allConfig });
          },
        });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.projects.all });
      qc.invalidateQueries({ queryKey: qk.tasks.all });
      qc.invalidateQueries({ queryKey: qk.subtasks.all });
      qc.invalidateQueries({ queryKey: qk.workload.all });
      qc.invalidateQueries({ queryKey: qk.workload.allConfig });
    },
  });
}

export function useCreateProjectFromQuote() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_generate_project" },
    mutationFn: async (data: Parameters<typeof q.createProjectFromQuote>[0]) => {
      const projectId = await q.createProjectFromQuote(data);
      useUndoStore.getState().push({
        label: `${getLabels().undo_generate_project} "${data.name}"`,
        execute: async () => {
          await q.deleteProject(projectId);
          qc.invalidateQueries({ queryKey: qk.projects.all });
          qc.invalidateQueries({ queryKey: qk.tasks.all });
          qc.invalidateQueries({ queryKey: qk.workload.all });
          qc.invalidateQueries({ queryKey: qk.quotes.all });
        },
        redirectTo: "/quotes",
      });
      return projectId;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.projects.all });
      qc.invalidateQueries({ queryKey: qk.tasks.all });
      qc.invalidateQueries({ queryKey: qk.workload.all });
      qc.invalidateQueries({ queryKey: qk.quotes.all });
    },
  });
}
