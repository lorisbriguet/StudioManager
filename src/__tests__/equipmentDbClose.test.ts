import { describe, it, expect, vi, beforeEach } from "vitest";

// Behaves like the SQL plugin: connections are kept by path, and close()
// with no name closes every one of them.
const { open, FakeDb } = vi.hoisted(() => {
  const open = new Set<string>();
  class FakeDb {
    constructor(readonly path: string) {}
    static async load(path: string) { open.add(path); return new FakeDb(path); }
    async close(db?: string) { if (db) open.delete(db); else open.clear(); return true; }
    async select() {
      if (!open.has(this.path)) throw new Error("attempted to acquire a connection on a closed pool");
      return [];
    }
    async execute() { return { rowsAffected: 0, lastInsertId: 0 }; }
  }
  return { open, FakeDb };
});
vi.mock("@tauri-apps/plugin-sql", () => ({ default: FakeDb }));

import { closeDb, closeEquipmentDb, getDb, getEquipmentDb, switchDb } from "../db";
import { useOrgStore } from "../stores/org-store";
import type { OrgPrefs } from "../lib/orgs";

const org = (id: string, equipmentFrom?: string) => ({ id, name: id, createdAt: "", prefs: { equipmentFrom } as OrgPrefs });
const borrowed = "sqlite:orgs/stud/studiomanager.db";
const own = "sqlite:orgs/pers/studiomanager.db";

beforeEach(async () => {
  await closeDb();
  useOrgStore.setState({ activeId: "pers", organisations: [org("stud"), org("pers", "stud")], pendingPrefs: null });
});

describe("closing the borrowed equipment database", () => {
  it("leaves the organisation's own database open, so Upkeep can show its own machines", async () => {
    await getDb();
    await getEquipmentDb();
    // Settings: back to its own machines.
    useOrgStore.setState({ organisations: [org("stud"), org("pers")] });
    await closeEquipmentDb();
    expect([...open]).toEqual([own]);
    await expect((await getEquipmentDb()).select("SELECT 1")).resolves.toEqual([]);
  });

  it("test mode closes the organisation's own database only; the borrowed one still answers after", async () => {
    await getDb();
    await getEquipmentDb();
    await switchDb("test.db");
    expect(open.has(own)).toBe(false);
    expect(open.has(borrowed)).toBe(true);
    await switchDb("studiomanager.db");
    await expect((await getEquipmentDb()).select("SELECT 1")).resolves.toEqual([]);
  });

  it("an organisation switch closes both", async () => {
    await getDb();
    await getEquipmentDb();
    await closeDb();
    expect(open.size).toBe(0);
  });
});
