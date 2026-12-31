import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, waitFor, fireEvent } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { Editor } from "@tiptap/react";
import { freshRealDb, rawDb, RealDatabase } from "./fixtures/realSqlite";
import { ArticleEditor, WikiPage, type WikiMode } from "../pages/WikiPage";
import { useDbChangedListener } from "../hooks/useDbChangedListener";
import { useAddDecision } from "../db/hooks/useNeedsYou";
import { useAppStore } from "../stores/app-store";
import { queryClient } from "../lib/queryClient";
import { flushAll } from "../lib/quitFlush";
import { notify } from "../lib/notify";
import { emit } from "../__mocks__/tauri-event";

vi.mock("@tauri-apps/plugin-sql", async () => ({ default: (await import("./fixtures/realSqlite")).RealDatabase }));
vi.mock("@tauri-apps/api/core", async (orig) => ({ ...(await orig<object>()), invoke: (await import("./fixtures/realSqlite")).realInvoke }));
vi.mock("../db/seeds/user-guide", () => ({ seedUserGuide: async () => {} }));

// 5-X2: an agent rewrites an article while it is open. The editor kept its old
// text, and the next key typed saved that text over the agent's.

const ID = 501;
const TEXT = "<h2>Plan</h2><p>First paragraph</p><p>Second paragraph</p>";

const stored = (id = ID) =>
  (rawDb().prepare("SELECT content FROM wiki_articles WHERE id = ?").get(id) as { content: string }).content;
/** An agent writes the article in the database; the app hears of it from `tell`. */
const agentWrites = (html: string, id = ID) =>
  void rawDb().prepare("UPDATE wiki_articles SET content = ? WHERE id = ?").run(html, id);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tell = () => act(async () => { emit("db-changed", ["put_wiki_article"]); await wait(60); });
const save = () => act(async () => { await flushAll(); await wait(20); });

const editor = () => (document.querySelector(".ProseMirror") as unknown as { editor: Editor }).editor;
const text = () => editor().getHTML();
/** Where the text of the paragraph that holds `words` ends. */
function endOf(words: string) {
  let at = -1;
  editor().state.doc.descendants((n, pos) => { if (n.isTextblock && n.textContent === words) at = pos + 1 + n.content.size; });
  return at;
}
/** Types at the end of the paragraph that holds `after`. */
const type = (added: string, after: string) =>
  act(() => { editor().chain().setTextSelection(endOf(after)).insertContent(added).run(); });
/** Types on, where the caret is. */
const typeOn = (added: string) => act(() => { editor().commands.insertContent(added); });
/** Presses Enter at the end of the paragraph that holds `after`. */
const enter = (after: string) => act(() => { editor().commands.setTextSelection(endOf(after)); editor().commands.enter(); });
const undo = () => act(() => { editor().commands.undo(); });
const redo = () => act(() => { editor().commands.redo(); });
const caretIn = () => editor().state.selection.$head.parent.textContent;

let decide: ReturnType<typeof useAddDecision>;
function Hooks() {
  useDbChangedListener(0);
  const add = useAddDecision();
  // eslint-disable-next-line react-hooks/globals -- the test calls the hook's mutation
  decide = add;
  return null;
}

async function open(mode: WikiMode = "editing") {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Hooks />
        <ArticleEditor articleId={ID} mode={mode} onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  await screen.findByDisplayValue("Decisions");
  await waitFor(() => expect(text()).toBe(stored()));
  return view;
}

/** The whole wiki, with the article open. */
function openPage() {
  localStorage.clear();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/wiki?article=${ID}`]}>
        <Hooks />
        <WikiPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await freshRealDb();
  rawDb().exec("DELETE FROM wiki_articles");
  rawDb().prepare("INSERT INTO wiki_articles (id, title, content) VALUES (?, 'Decisions', ?)").run(ID, TEXT);
  queryClient.clear();
  useAppStore.setState({ language: "EN" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("an agent changes the open article", () => {
  it.each(["reading", "editing"] as const)("shows the new text in %s mode, and leaves it as it was written", async (mode) => {
    const info = vi.spyOn(notify, "info");
    await open(mode);
    const theirs = `${TEXT}\n<ul>\n<li>Added by an agent</li>\n</ul>\n`;
    agentWrites(theirs);
    await tell();
    expect(text()).toContain(`${TEXT}<ul><li><p>Added by an agent</p></li></ul>`);
    await save();
    expect(stored()).toBe(theirs);
    expect(info).not.toHaveBeenCalled();
  });

  it("keeps the agent's text when you type afterwards", async () => {
    await open();
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await tell();
    type(" and mine", "First paragraph");
    await save();
    expect(stored()).toBe("<h2>Plan</h2><p>First paragraph and mine</p><p>Second paragraph</p><p>Added by an agent</p>");
  });

  it("leaves the caret in its paragraph when text around it changes", async () => {
    await open();
    act(() => { editor().commands.setTextSelection(editor().state.doc.content.size - 4); });
    expect(caretIn()).toBe("Second paragraph");
    const before = editor().state.selection.$head.parentOffset;
    agentWrites("<h2>New plan</h2><p>A line above</p><p>First paragraph</p><p>Second paragraph</p><p>A line below</p>");
    await tell();
    expect(caretIn()).toBe("Second paragraph");
    expect(editor().state.selection.$head.parentOffset).toBe(before);
  });
});

describe("an agent changes the article while you type in it", () => {
  const both = "<h2>Plan</h2><p>First paragraph</p><p>Second paragraph, typed</p><p>Added by an agent</p>";

  it("keeps both changes and says so", async () => {
    const info = vi.spyOn(notify, "info");
    await open();
    type(", typed", "Second paragraph");
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await tell();
    expect(text()).toBe(both);
    expect(caretIn()).toBe("Second paragraph, typed");
    expect(info).toHaveBeenCalledExactlyOnceWith('"Decisions" was changed elsewhere while you were typing. Both changes are kept.');
    await save();
    expect(stored()).toBe(both);
  });

  it("keeps both when your text is saved before the app hears of the agent's", async () => {
    await open();
    type(", typed", "Second paragraph");
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await save();
    expect(stored()).toBe(both);
    expect(text()).toBe(both);
  });

  it("keeps both when you leave the article at that moment", async () => {
    const view = await open();
    type(", typed", "Second paragraph");
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    view.unmount();
    await act(async () => { await wait(50); });
    expect(stored()).toBe(both);
  });

  it("keeps both versions of a paragraph you both changed", async () => {
    await open();
    type(", typed", "Second paragraph");
    agentWrites("<h2>Plan</h2><p>First paragraph</p><p>Second paragraph, reworded</p>");
    await save();
    expect(stored()).toBe("<h2>Plan</h2><p>First paragraph</p><p>Second paragraph, typed</p><p>Second paragraph, reworded</p>");
  });

  it("does not go back to an older text that was read before your save and arrives after it", async () => {
    await open();
    const { select } = RealDatabase.prototype;
    const slow = vi.spyOn(RealDatabase.prototype, "select").mockImplementation(async function (this: RealDatabase, sql, params) {
      const rows = await select.call(this, sql, params);
      if (sql.includes("a.id = $1")) await wait(80);
      return rows as never;
    });
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await act(async () => { emit("db-changed", ["put_wiki_article"]); await wait(20); });
    expect(slow.mock.calls.some(([sql]) => sql.includes("a.id = $1"))).toBe(true); // on its way
    type(", typed", "Second paragraph");
    await save();
    expect(text()).toBe(both);
    await act(async () => { await wait(250); });
    expect(text()).toBe(both);
    expect(stored()).toBe(both);
  });

  it("reads the agent's text again once your own save is written", async () => {
    await open();
    const { execute, select } = RealDatabase.prototype;
    vi.spyOn(RealDatabase.prototype, "execute").mockImplementation(async function (this: RealDatabase, sql, params) {
      await wait(60);
      return execute.call(this, sql, params);
    });
    let reads = 0;
    vi.spyOn(RealDatabase.prototype, "select").mockImplementation(async function (this: RealDatabase, sql, params) {
      const rows = await select.call(this, sql, params);
      if (sql.includes("a.id = $1") && ++reads === 2) await wait(200); // after the save, if it didn't wait for it
      return rows as never;
    });
    type(", typed", "Second paragraph");
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await act(async () => { emit("db-changed", ["put_wiki_article"]); await Promise.all([flushAll(), wait(450)]); });
    expect(reads).toBeGreaterThan(1);
    expect(text()).toBe(both);
    expect(stored()).toBe(both);
  });

  it("puts a link you are picking where you typed [[, although the text moved", async () => {
    rawDb().exec("INSERT INTO wiki_articles (id, title, content) VALUES (502, 'Budget', '<p>x</p>')");
    await open();
    type(" [[", "First paragraph");
    const picker = await screen.findByRole("combobox", { name: "Link to article" });
    agentWrites(`<p>A line above</p>${TEXT}`);
    await tell();
    fireEvent.change(picker, { target: { value: "Budget" } });
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(text()).toMatch(
      /^<p>A line above<\/p><h2>Plan<\/h2><p>First paragraph <a [^>]*href="\/wiki\?article=502"[^>]*>Budget<\/a><\/p><p>Second paragraph<\/p>$/
    );
  });

  it("does not cut into a line rewritten while you were picking a link", async () => {
    rawDb().exec("INSERT INTO wiki_articles (id, title, content) VALUES (502, 'Budget', '<p>x</p>')");
    await open();
    type(" [[", "First paragraph");
    const picker = await screen.findByRole("combobox", { name: "Link to article" });
    await save();
    agentWrites("<h2>Plan</h2><p>Another text</p><p>Second paragraph</p>");
    await tell();
    fireEvent.change(picker, { target: { value: "Budget" } });
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(text().replace(/<a .*?>Budget<\/a>/, "")).toBe("<h2>Plan</h2><p>Another text</p><p>Second paragraph</p>");
    expect(text()).toContain("Budget</a>");
  });

  it("stores what you see when the agent deletes the list you type in", async () => {
    agentWrites("<p>Before</p><ul><li><p>One</p></li></ul>");
    await open();
    type(", typed", "One");
    agentWrites("<p>Before</p>");
    await save();
    expect(stored()).toBe(text());
    expect(stored()).toContain("One, typed");
  });

  it("undoes your own typing only", async () => {
    await open();
    type(", typed", "Second paragraph");
    agentWrites(`${TEXT}<p>Added by an agent</p>`);
    await tell();
    act(() => { editor().commands.undo(); });
    expect(text()).toBe(`${TEXT}<p>Added by an agent</p>`);
    await save();
    expect(stored()).toBe(`${TEXT}<p>Added by an agent</p>`);
  });
});

describe("Undo and Redo after an agent's change", () => {
  const THEIRS = "<p>Added by an agent</p>";

  it("take back a new line of yours, not the agent's next to it", async () => {
    await open();
    enter("Second paragraph");
    typeOn("My new line");
    agentWrites(`${TEXT}${THEIRS}`);
    await tell();
    expect(text()).toBe(`${TEXT}<p>My new line</p>${THEIRS}`);
    undo();
    expect(text()).toBe(`${TEXT}${THEIRS}`);
    await save();
    expect(stored()).toBe(`${TEXT}${THEIRS}`);
    redo();
    expect(text()).toBe(`${TEXT}<p>My new line</p>${THEIRS}`);
  });

  it("the same when you typed slowly", async () => {
    await open();
    enter("Second paragraph");
    await act(async () => { await wait(520); }); // a step of its own for Undo
    typeOn("My new line");
    agentWrites(`${TEXT}${THEIRS}`);
    await tell();
    undo();
    undo();
    expect(text()).toBe(`${TEXT}${THEIRS}`);
  });

  it("the same in a list, where a decision is added", async () => {
    const list = (...items: string[]) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
    agentWrites(list("One", "Two"));
    await open();
    enter("Two");
    typeOn("Mine");
    agentWrites(list("One", "Two", "A decision"));
    await tell();
    expect(text()).toBe(`${list("One", "Two", "Mine", "A decision")}<p></p>`); // the editor ends a text with a paragraph
    undo();
    expect(text()).toBe(`${list("One", "Two", "A decision")}<p></p>`);
  });

  it("keep the agent's version of a paragraph you both changed", async () => {
    await open();
    type(", typed", "Second paragraph");
    agentWrites(TEXT.replace("Second paragraph", "Second paragraph, reworded"));
    await tell();
    undo();
    expect(text()).toContain("<p>Second paragraph, reworded</p>");
    expect(text()).not.toContain("typed");
  });

  it("take back your typing between two changes of the agent's", async () => {
    await open();
    type(", typed", "First paragraph");
    agentWrites(`<p>Above</p>${TEXT}<p>Below</p>`);
    await tell();
    undo();
    expect(text()).toBe(`<p>Above</p>${TEXT}<p>Below</p>`);
  });

  it("start afresh when they would take the agent's text along", async () => {
    await open();
    enter("Second paragraph");
    typeOn("One");
    act(() => { editor().commands.enter(); });
    typeOn("Two");
    await save();
    const theirs = `${TEXT}<p>One</p>${THEIRS}<p>Two</p>`; // between two lines typed in one go
    agentWrites(theirs);
    await tell();
    undo();
    expect(text()).toBe(theirs);
    type("!", "Two");
    undo();
    expect(text()).toBe(theirs);
  });

  it("start afresh when Redo would take it along", async () => {
    await open();
    act(() => { editor().chain().setTextSelection({ from: 8, to: editor().state.doc.content.size - 1 }).deleteSelection().run(); });
    undo();
    expect(text()).toBe(TEXT);
    const theirs = TEXT.replace("<p>Second", `${THEIRS}<p>Second`);
    agentWrites(theirs);
    await tell();
    redo();
    expect(text()).toBe(theirs);
  });
});

describe("the caret after an agent's change", () => {
  it("stays behind a space you typed", async () => {
    await open();
    type(" and more ", "Second paragraph");
    agentWrites(`<p>Above</p>${TEXT}<p>Added by an agent</p>`);
    await tell();
    typeOn("words");
    expect(text()).toBe(`<p>Above</p><h2>Plan</h2><p>First paragraph</p><p>Second paragraph and more words</p><p>Added by an agent</p>`);
  });

  it("does not bring back a line that was saved with a space at its end", async () => {
    await open();
    type(" and more ", "Second paragraph");
    await save();
    const theirs = "<h2>Plan</h2><p>First paragraph</p><p>Reworded</p>";
    agentWrites(theirs);
    await tell();
    expect(text()).toBe(theirs);
  });

  it("stays at its word when the agent rewords the paragraph", async () => {
    await open();
    act(() => { editor().commands.setTextSelection(endOf("First paragraph") - "paragraph".length); });
    agentWrites(`<p>Above</p>${TEXT.replace("First paragraph", "First paragraph, reworded")}<p>Below</p>`);
    await tell();
    typeOn("long ");
    expect(text()).toContain("<p>First long paragraph, reworded</p>");
  });

  it("stays in your list item when the agent changes that list and the line above it, and Undo works", async () => {
    const list = (...items: string[]) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
    agentWrites(`<p>As of Monday</p>${list("One", "Two")}<p>End</p>`);
    await open();
    type(", typed", "One");
    agentWrites(`<p>As of Tuesday</p><p>New</p>${list("One", "Two, done", "Three")}<p>End</p>`);
    await tell();
    typeOn("!");
    expect(text()).toBe(`<p>As of Tuesday</p><p>New</p>${list("One, typed!", "Two, done", "Three")}<p>End</p>`);
    undo();
    expect(text()).toBe(`<p>As of Tuesday</p><p>New</p>${list("One", "Two, done", "Three")}<p>End</p>`);
  });

  it("stays in your line when the agent makes the list around it a numbered one", async () => {
    agentWrites("<ul><li><p>One</p></li><li><p>Two</p></li></ul><p>End</p>");
    await open();
    type(", typed", "One");
    agentWrites("<p>Above</p><ol><li><p>One</p></li><li><p>Two</p></li></ol><p>End</p>");
    await tell();
    typeOn("!");
    expect(text()).toContain("<p>One, typed!</p>");
  });

  it("goes along, to the same letter, when the agent moves your line", async () => {
    agentWrites("<ul><li><p>One</p><ul><li><p>Deep</p></li><li><p>Mine</p></li></ul></li></ul><p>End</p>");
    await open();
    act(() => { editor().commands.setTextSelection(endOf("Mine") - 1); });
    agentWrites("<ul><li><p>One</p><ul><li><p>Deep</p></li></ul></li><li><p>Mine</p></li></ul><p>End</p>");
    await tell();
    typeOn("!");
    expect(text()).toContain("<p>Min!e</p>");
  });

  it("keeps the words you selected", async () => {
    await open();
    act(() => { editor().commands.setTextSelection({ from: endOf("First paragraph") - "paragraph".length, to: endOf("First paragraph") }); });
    agentWrites(`<p>Above</p>${TEXT}<p>Below</p>`);
    await tell();
    typeOn("line");
    expect(text()).toBe(`<p>Above</p>${TEXT.replace("First paragraph", "First line")}<p>Below</p>`);
  });
});

describe("your own saves", () => {
  it("keep what you type while they are being written, once", async () => {
    const info = vi.spyOn(notify, "info");
    await open();
    type(", one", "Second paragraph");
    const { execute } = RealDatabase.prototype;
    let typing = true;
    vi.spyOn(RealDatabase.prototype, "execute").mockImplementation(async function (this: RealDatabase, sql, params) {
      if (typing && sql.includes("UPDATE wiki_articles")) {
        typing = false;
        type(", two", "Second paragraph, one");
      }
      return execute.call(this, sql, params);
    });
    await save();
    expect(stored()).toContain("<p>Second paragraph, one</p>");
    await act(async () => { await wait(50); });
    expect(text()).toBe("<h2>Plan</h2><p>First paragraph</p><p>Second paragraph, one, two</p>");
    await save();
    expect(stored()).toBe(text());
    expect(info).not.toHaveBeenCalled();
  });

  it("never count as someone else's, however fast they follow each other", async () => {
    const info = vi.spyOn(notify, "info");
    await open();
    await act(async () => {
      editor().chain().setTextSelection(5).insertContent("A").run();
      const first = flushAll();
      editor().chain().insertContent("B").run();
      const second = flushAll();
      editor().chain().insertContent("C").run();
      await Promise.all([first, second, flushAll()]);
      await wait(50);
    });
    expect(stored()).toBe("<h2>PlanABC</h2><p>First paragraph</p><p>Second paragraph</p>");
    expect(text()).toBe(stored());
    expect(info).not.toHaveBeenCalled();
  });

  it("are waited for when you leave the article and quit at once", async () => {
    const view = await open();
    type(", typed", "Second paragraph");
    const { execute } = RealDatabase.prototype;
    vi.spyOn(RealDatabase.prototype, "execute").mockImplementation(async function (this: RealDatabase, sql, params) {
      await wait(40);
      return execute.call(this, sql, params);
    });
    view.unmount();
    await wait(10);
    await flushAll();
    expect(stored()).toContain("Second paragraph, typed");
  });

  it("give up, and say so once, when the article changes at every try", async () => {
    const error = vi.spyOn(notify, "error").mockImplementation(() => {});
    const info = vi.spyOn(notify, "info");
    await open();
    type(", typed", "Second paragraph");
    const { execute } = RealDatabase.prototype;
    let writes = 0;
    vi.spyOn(RealDatabase.prototype, "execute").mockImplementation(async function (this: RealDatabase, sql, params) {
      if (sql.includes("UPDATE wiki_articles")) agentWrites(`${TEXT}<p>Agent ${++writes}</p>`);
      return execute.call(this, sql, params);
    });
    let ok: boolean | undefined;
    await act(async () => { ok = await flushAll(); });
    expect(ok).toBe(false);
    expect(writes).toBe(5);
    expect(error).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Second paragraph, typed"); // still there, for the next try
    expect(text()).toContain("Agent 5");
  });

  it("have nothing to write once the article is deleted", async () => {
    const error = vi.spyOn(notify, "error").mockImplementation(() => {});
    await open();
    type(", typed", "Second paragraph");
    rawDb().prepare("DELETE FROM wiki_articles WHERE id = ?").run(ID);
    let ok: boolean | undefined;
    await act(async () => { ok = await flushAll(); });
    expect(ok).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });

  it("tries again on leaving when the autosave failed", async () => {
    vi.spyOn(notify, "error").mockImplementation(() => {});
    const view = await open();
    type(", typed", "Second paragraph");
    rawDb().exec("CREATE TRIGGER locked BEFORE UPDATE ON wiki_articles BEGIN SELECT RAISE(ABORT, 'database is locked'); END");
    let ok: boolean | undefined;
    await act(async () => { ok = await flushAll(); });
    expect(ok).toBe(false);
    expect(await flushAll()).toBe(false); // still not saved: nothing may close on it
    rawDb().exec("DROP TRIGGER locked");
    view.unmount();
    await act(async () => { await wait(50); });
    expect(stored()).toContain("Second paragraph, typed");
  });
});

describe("the rest of the app", () => {
  it("shows a decision recorded in Needs you in the open Decisions article", async () => {
    rawDb().exec("INSERT INTO clients (id, name) VALUES ('C-1', 'Client')");
    const project = rawDb().prepare("INSERT INTO projects (client_id, name) VALUES ('C-1', 'Site')").run().lastInsertRowid;
    rawDb().prepare("UPDATE wiki_articles SET project_id = ? WHERE id = ?").run(project, ID);
    await open("reading");
    await act(async () => {
      await decide.mutateAsync({ projectId: Number(project), date: "2026-12-31", text: "Ship it" });
      await wait(50);
    });
    expect(stored()).toContain("Ship it");
    expect(text()).toContain("Ship it");
  });

  it("counts the words of the new text", async () => {
    openPage();
    await screen.findByText(/^5 words/);
    act(() => { editor().chain().setTextSelection(5).insertContent(" now").run(); });
    await screen.findByText(/^6 words/);
    await save();
    agentWrites("<p>Only three words</p>");
    await tell();
    expect(await screen.findByText(/^3 words/)).toBeInTheDocument();
  });
});

describe("Link it, on another article that mentions this one", () => {
  const NOTES = 502;
  const linked = `<p>See <a href="/wiki?article=${ID}">Decisions</a></p>`;
  let undo: () => Promise<void> | void;

  async function linkIt() {
    vi.spyOn(notify, "undo").mockImplementation((_message, rollback) => { undo = rollback; });
    fireEvent.click(await screen.findByRole("button", { name: "Link it" }));
    await act(async () => { await wait(50); });
  }

  beforeEach(() => {
    rawDb().prepare("INSERT INTO wiki_articles (id, title, content) VALUES (?, 'Notes', '<p>See Decisions</p>')").run(NOTES);
  });

  it("keeps what an agent just added there, also when you undo the link", async () => {
    openPage();
    await screen.findByRole("button", { name: "Link it" });
    agentWrites("<p>See Decisions</p><p>Added by an agent</p>", NOTES);
    await linkIt();
    expect(stored(NOTES)).toBe(`${linked}<p>Added by an agent</p>`);
    await act(async () => { await undo(); });
    expect(stored(NOTES)).toBe("<p>See Decisions</p><p>Added by an agent</p>");
  });

  it("does not say it is linked when the mention is gone by then", async () => {
    openPage();
    await screen.findByRole("button", { name: "Link it" });
    agentWrites("<p>Reworded by an agent</p>", NOTES);
    await linkIt();
    expect(notify.undo).not.toHaveBeenCalled();
    expect(stored(NOTES)).toBe("<p>Reworded by an agent</p>");
    expect(screen.queryByRole("button", { name: "Link it" })).toBeNull();
  });

  it("does not undo over a later change", async () => {
    const error = vi.spyOn(notify, "error").mockImplementation(() => {});
    openPage();
    await linkIt();
    agentWrites(`${linked}<p>Added by an agent</p>`, NOTES);
    await act(async () => { await Promise.resolve(undo()).catch(() => {}); });
    expect(stored(NOTES)).toBe(`${linked}<p>Added by an agent</p>`);
    expect(error).toHaveBeenCalled();
  });
});
