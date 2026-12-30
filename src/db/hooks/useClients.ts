import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as q from "../queries/clients";
import type { Client, ClientContact, ClientAddress } from "../../types/client";
import { useUndoStore } from "../../stores/undo-store";
import { getLabels } from "../../lib/notify";
import { qk, keyPrefix, invalidateMoney } from "../queryKeys";

// Every query family the deleteClient cascade touches — invalidated after
// delete, undo (restore) and redo so no stale rows linger anywhere.
const CLIENT_GRAPH_QUERY_KEYS = [
  "clients",
  "client-contacts",
  "client-addresses",
  "client-activity",
  "projects",
  "tasks",
  "subtasks",
  "workload-rows",
  "workload-config",
  "invoices",
  "quotes",
  "finance",
  "time-entries",
  "project-tables",
  "project-table-rows",
  "resources",
  "recurring_templates",
] as const;

export function useClients() {
  return useQuery({ queryKey: qk.clients.all, queryFn: q.getClients });
}

export function useClient(id: string) {
  return useQuery({
    queryKey: qk.clients.detail(id),
    queryFn: () => q.getClient(id),
    enabled: !!id,
  });
}

export function useClientContacts(clientId: string) {
  return useQuery({
    queryKey: qk.clients.contacts(clientId),
    queryFn: () => q.getClientContacts(clientId),
    enabled: !!clientId,
  });
}

export function useCreateClient() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_client" },
    mutationFn: async (data: Omit<Client, "created_at" | "updated_at">) => {
      await q.createClient(data);
      useUndoStore.getState().push({
        label: `${getLabels().undo_create_client} "${data.name}"`,
        execute: async () => {
          await q.deleteClient(data.id);
          qc.invalidateQueries({ queryKey: qk.clients.all });
        },
        redo: async () => {
          await q.createClient(data);
          qc.invalidateQueries({ queryKey: qk.clients.all });
        },
      });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.clients.all }),
  });
}

export function useUpdateClient() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_client" },
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: Partial<Omit<Client, "id" | "created_at" | "updated_at">>;
    }) => {
      const prev = await q.getClient(id);
      await q.updateClient(id, data);
      if (prev) {
        const prevData: Record<string, unknown> = {};
        for (const key of Object.keys(data)) {
          prevData[key] = (prev as unknown as Record<string, unknown>)[key];
        }
        useUndoStore.getState().push({
          label: `${getLabels().undo_update_client} "${prev.name}"`,
          execute: async () => {
            await q.updateClient(id, prevData as Partial<Omit<Client, "id" | "created_at" | "updated_at">>);
            qc.invalidateQueries({ queryKey: qk.clients.all });
          },
          redo: async () => {
            await q.updateClient(id, data);
            qc.invalidateQueries({ queryKey: qk.clients.all });
          },
        });
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.clients.all }),
  });
}

/** Archive or restore a client, with undo. */
export function useSetClientArchived() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.clients.all });
    // Restoring moves its recurring invoices to their next date.
    qc.invalidateQueries({ queryKey: qk.recurring.all });
  };
  return useMutation({
    meta: { errorLabel: "error_save_client" },
    mutationFn: async ({ id, archived }: { id: string; archived: boolean }) => {
      const prev = await q.getClient(id);
      await q.setClientArchived(id, archived);
      if (prev) {
        const l = getLabels();
        useUndoStore.getState().push({
          label: `${archived ? l.undo_archive_client : l.undo_restore_client} "${prev.name}"`,
          // Undo puts back the exact previous state (an already archived
          // client keeps its original date)
          execute: async () => {
            if (prev.archived_at) await q.updateClient(id, { archived_at: prev.archived_at });
            else await q.setClientArchived(id, false);
            refresh();
          },
          redo: async () => {
            await q.setClientArchived(id, archived);
            refresh();
          },
        });
      }
    },
    onSuccess: refresh,
  });
}

export function useDeleteClient() {
  const qc = useQueryClient();
  const invalidateGraph = () => {
    for (const key of CLIENT_GRAPH_QUERY_KEYS) {
      qc.invalidateQueries({ queryKey: keyPrefix(key) });
    }
    // The client's invoices and expenses leave the dashboard figures too.
    invalidateMoney(qc);
  };
  return useMutation({
    // A refused delete (issued invoices) is an AppError: the toast says why.
    meta: { errorLabel: "error_delete_client" },
    mutationFn: async (id: string) => {
      // Snapshot the FULL graph before the cascade destroys it, so undo
      // restores every project/task/invoice/quote/etc. with original IDs.
      // Accepted non-transactional read window: the snapshot is 15 separate
      // SELECTs plus a gap before the delete batch, so background writers
      // (e.g. syncTaskCalendar) landing in that window are deleted but not
      // snapshotted — fine for a single-user desktop app.
      const snap = await q.snapshotClientGraph(id);
      await q.deleteClient(id);
      if (snap) {
        useUndoStore.getState().push({
          label: `${getLabels().undo_delete_client} "${snap.client.name}"`,
          execute: async () => {
            await q.restoreClientGraph(snap);
            invalidateGraph();
          },
          redo: async () => {
            await q.deleteClient(id);
            invalidateGraph();
          },
        });
      }
    },
    onSuccess: invalidateGraph,
  });
}

export function useCreateClientContact() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_contact" },
    mutationFn: async (data: Omit<ClientContact, "id">) => {
      await q.createClientContact(data);
      // Find newly created contact to get its ID for undo
      const contacts = await q.getClientContacts(data.client_id);
      const created = contacts.find(
        (c) => c.first_name === data.first_name && c.last_name === data.last_name && c.email === data.email
      );
      if (created) {
        useUndoStore.getState().push({
          label: `${getLabels().undo_create_contact} "${data.first_name} ${data.last_name}"`,
          execute: async () => {
            await q.deleteClientContact(created.id);
            qc.invalidateQueries({ queryKey: qk.clients.contacts(data.client_id) });
          },
          redo: async () => {
            await q.createClientContact(data);
            qc.invalidateQueries({ queryKey: qk.clients.contacts(data.client_id) });
          },
        });
      }
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.client_id) }),
  });
}

export function useUpdateClientContact() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_contact" },
    mutationFn: async (vars: {
      id: number;
      clientId: string;
      data: Partial<Omit<ClientContact, "id" | "client_id">>;
    }) => {
      const prev = await q.getClientContact(vars.id);
      await q.updateClientContact(vars.id, vars.data);
      if (prev) {
        const prevData: Record<string, unknown> = {};
        for (const key of Object.keys(vars.data)) {
          prevData[key] = (prev as unknown as Record<string, unknown>)[key];
        }
        useUndoStore.getState().push({
          label: `${getLabels().undo_update_contact} "${prev.first_name} ${prev.last_name}"`,
          execute: async () => {
            await q.updateClientContact(vars.id, prevData as Partial<Omit<ClientContact, "id" | "client_id">>);
            qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) });
          },
          redo: async () => {
            await q.updateClientContact(vars.id, vars.data);
            qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) });
          },
        });
      }
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) }),
  });
}

export function useDeleteClientContact() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_delete_contact" },
    mutationFn: async (vars: { id: number; clientId: string }) => {
      const prev = await q.getClientContact(vars.id);
      await q.deleteClientContact(vars.id);
      if (prev) {
        const { id: _id, ...data } = prev;
        // Redo targets exactly the id the restore produced — a field-match
        // lookup could hit a duplicate contact with the same name/email.
        let restoredId: number | null = null;
        useUndoStore.getState().push({
          label: `${getLabels().undo_delete_contact} "${prev.first_name} ${prev.last_name}"`,
          execute: async () => {
            restoredId = await q.createClientContact(data as Omit<ClientContact, "id">);
            qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) });
          },
          redo: async () => {
            if (restoredId !== null) {
              await q.deleteClientContact(restoredId);
              qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) });
            }
          },
        });
      }
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: qk.clients.contacts(vars.clientId) }),
  });
}

// ── Client Addresses ───────────────────────────────────────

export function useClientAddresses(clientId: string) {
  return useQuery({
    queryKey: qk.clients.addresses(clientId),
    queryFn: () => q.getClientAddresses(clientId),
    enabled: !!clientId,
  });
}

export function useCreateClientAddress() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_address" },
    mutationFn: async (data: Omit<ClientAddress, "id">) => {
      const newId = await q.createClientAddress(data);
      useUndoStore.getState().push({
        label: `${getLabels().undo_create_address} "${data.label}"`,
        execute: async () => {
          await q.deleteClientAddress(newId);
          qc.invalidateQueries({ queryKey: qk.clients.addresses(data.client_id) });
        },
        redo: async () => {
          await q.createClientAddress(data);
          qc.invalidateQueries({ queryKey: qk.clients.addresses(data.client_id) });
        },
      });
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.client_id) }),
  });
}

export function useUpdateClientAddress() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_save_address" },
    mutationFn: async (vars: {
      id: number;
      clientId: string;
      data: Partial<Omit<ClientAddress, "id" | "client_id">>;
    }) => {
      const prev = await q.getClientAddress(vars.id);
      await q.updateClientAddress(vars.id, vars.data);
      if (prev) {
        const prevData: Record<string, unknown> = {};
        for (const key of Object.keys(vars.data)) {
          prevData[key] = (prev as unknown as Record<string, unknown>)[key];
        }
        useUndoStore.getState().push({
          label: `${getLabels().undo_update_address} "${prev.label}"`,
          execute: async () => {
            await q.updateClientAddress(vars.id, prevData as Partial<Omit<ClientAddress, "id" | "client_id">>);
            qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.clientId) });
          },
          redo: async () => {
            await q.updateClientAddress(vars.id, vars.data);
            qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.clientId) });
          },
        });
      }
    },
    onSuccess: (_d, vars) =>
      qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.clientId) }),
  });
}

export function useDeleteClientAddress() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorLabel: "error_delete_address" },
    mutationFn: async (vars: { id: number; clientId: string }) => {
      const prev = await q.getClientAddress(vars.id);
      await q.deleteClientAddress(vars.id);
      if (prev) {
        const { id: _id, ...data } = prev;
        // Deleting the client's own address also clears it on the client row.
        const clearedOwn = await q.clearOwnAddressAfterDelete(vars.clientId, prev);
        const refresh = () => {
          qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.clientId) });
          if (clearedOwn) qc.invalidateQueries({ queryKey: qk.clients.all });
        };
        // Redo targets exactly the id the restore produced — a field-match
        // lookup could hit a duplicate address with the same label.
        let restoredId: number | null = null;
        useUndoStore.getState().push({
          label: `${getLabels().undo_delete_address} "${prev.label}"`,
          execute: async () => {
            restoredId = await q.createClientAddress(data as Omit<ClientAddress, "id">);
            if (clearedOwn) await q.setOwnAddress(vars.clientId, clearedOwn);
            refresh();
          },
          redo: async () => {
            if (restoredId !== null) {
              await q.deleteClientAddress(restoredId);
              if (clearedOwn) {
                await q.setOwnAddress(vars.clientId, { address_line1: "", address_line2: "", postal_city: "" });
              }
              refresh();
            }
          },
        });
      }
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: qk.clients.addresses(vars.clientId) });
      qc.invalidateQueries({ queryKey: qk.clients.all });
    },
  });
}

// ── Client Activity Timeline ─────────────────────────────────

export function useClientActivity(clientId: string) {
  return useQuery({
    queryKey: qk.clients.activity(clientId),
    queryFn: () => q.getClientActivity(clientId),
    enabled: !!clientId,
  });
}

export { getNextClientId } from "../queries/clients";
