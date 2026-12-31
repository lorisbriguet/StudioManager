import { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, useNavigate } from "react-router-dom";
import Database from "@tauri-apps/plugin-sql";
import type { Editor } from "@tiptap/react";
import { ArticleEditor } from "../pages/WikiPage";
import { useAppStore } from "../stores/app-store";
import { useOrgStore } from "../stores/org-store";
import { closeDb, getDb, switchDb } from "../db";
import { queryClient } from "../lib/queryClient";
import { switchOrganisation, defaultSwitchDeps } from "../lib/switchOrganisation";
import { exitPresentationMode, exitTestMode } from "../lib/modes";
import { notify } from "../lib/notify";
import { setInvokeHandler } from "../__mocks__/tauri-api";

// 5-X1: article ids start at 1 in every organisation, and test mode works on a
// copy. Text typed just before the database was swapped used to be saved after
// it, over the article with the same id in the next one.

const A = "sqlite:orgs/orgA/studiomanager.db";
const B = "sqlite:orgs/orgB/studiomanager.db";

const article = {
  id: 1, folder_id: null, project_id: null, title: "Article One", content: "<p>old text</p>",
  sort_order: 0, created_at: "", updated_at: "", project_name: null,
};

/** Article texts saved, and the database each went to. */
let saves: { url: string; text: unknown }[] = [];
let log: string[] = [];
let locked = false;

function select(sql: string) {
  const flat = sql.replace(/\s+/g, " ");
  if (flat.includes("FROM wiki_articles a") && flat.includes("WHERE a.id = $1")) return [article];
  if (flat.includes("FROM wiki_articles a")) return [{ ...article, tags_csv: null }];
  return [];
}

const openDatabase = async (url?: string) =>
  ({
    path: url,
    select: async (sql: string) => select(sql),
    close: async () => { log.push(`close ${url}`); return true; },
    execute: async (sql: string, params: unknown[]) => {
      if (sql.includes("UPDATE wiki_articles")) {
        if (locked) throw new Error("database is locked");
        saves.push({ url: url!, text: params[0] });
        log.push(`save ${url}`);
      }
      return { rowsAffected: 1, lastInsertId: 1 };
    },
  }) as unknown as Database;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const editor = () => (document.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
const type = (text: string) => act(() => { editor().commands.insertContentAt(1, text); });

let go: (path: string) => void = () => {};
function Nav() {
  const navigate = useNavigate();
  useEffect(() => { go = navigate; }, [navigate]);
  return null;
}

async function openArticle() {
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/wiki"]}>
        <Nav />
        <Routes>
          <Route path="/wiki" element={<ArticleEditor articleId={1} onBack={() => {}} />} />
          <Route path="/" element={<p>home</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  await screen.findByDisplayValue("Article One");
  await waitFor(() => expect(editor().getHTML()).toBe("<p>old text</p>"));
}

/** The real switch; only Rust's part is played here, `during` runs while it works. */
async function switchToB(during: () => void | Promise<void> = () => {}) {
  await act(async () => {
    await switchOrganisation("orgB", {
      ...defaultSwitchDeps((p) => go(p), async () => true),
      switchCmd: async () => {
        await during();
        await wait(20);
        return { version: 1, activeId: "orgB", organisations: [] };
      },
    });
    await wait(50);
  });
  expect(screen.getByText("home")).toBeInTheDocument();
}

beforeEach(async () => {
  useAppStore.setState({ language: "EN", testMode: false, presentationMode: false, activeTimer: null });
  useOrgStore.setState({ activeId: "orgA", organisations: [], switching: false });
  queryClient.clear();
  await closeDb();
  vi.spyOn(Database, "load").mockImplementation(openDatabase);
  await getDb();
  saves = [];
  log = [];
  locked = false;
});

afterEach(async () => {
  cleanup();
  setInvokeHandler(async () => undefined);
  await switchDb("studiomanager.db");
  await closeDb();
  vi.restoreAllMocks();
});

describe("wiki text and the organisation switch", () => {
  it("saves what was just typed in its own organisation, before the switch", async () => {
    await openArticle();
    type("TYPED ");
    await switchToB();
    expect(saves).toEqual([{ url: A, text: "<p>TYPED old text</p>" }]);
  });

  it("stays in the organisation, with the text on screen, when the text can't be saved", async () => {
    await openArticle();
    type("TYPED ");
    locked = true;
    const switchCmd = vi.fn(async () => ({ version: 1, activeId: "orgB", organisations: [] }));
    await act(async () => {
      const done = await switchOrganisation("orgB", { ...defaultSwitchDeps((p) => go(p), async () => true), switchCmd });
      expect(done).toBe(false);
    });
    expect(switchCmd).not.toHaveBeenCalled();
    expect(useOrgStore.getState().activeId).toBe("orgA");
    expect(editor().getHTML()).toBe("<p>TYPED old text</p>");
  });

  it("never writes text typed during the switch into the next organisation, and says it isn't saved", async () => {
    const error = vi.spyOn(notify, "error");
    await openArticle();
    await switchToB(() => { editor().commands.insertContentAt(1, "TOO LATE "); });
    expect(saves).toEqual([]);
    expect(error).toHaveBeenCalledExactlyOnceWith("Couldn't save the article", expect.any(Error));
  });

  it("opens the next organisation's database even when a query runs during the switch", async () => {
    await openArticle();
    await switchToB(() => getDb().then(() => {}, () => {}));
    expect(((await getDb()) as unknown as { path: string }).path).toBe(B);
  });
});

describe("wiki text and the modes", () => {
  it.each([
    { mode: "test", file: "studiomanager_test.db", exit: exitTestMode },
    { mode: "presentation", file: "studiomanager_presentation.db", exit: exitPresentationMode },
  ])("keeps what was just typed out of the real data when $mode mode ends", async ({ mode, file, exit }) => {
    await switchDb(file);
    setInvokeHandler(async (cmd) => { if (cmd === `exit_${mode}_mode`) log.push("mode data deleted"); });
    await openArticle();
    type("TRYING THINGS ");
    log = [];
    await act(async () => { await exit(); });
    cleanup(); // the window reloads: the editor closes and writes what still waits
    await wait(20);
    const url = `sqlite:orgs/orgA/${file}`;
    expect(log).toEqual([`save ${url}`, "mode data deleted", `close ${url}`]);
  });
});
