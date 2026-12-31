import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, cleanup } from "@testing-library/react";
import { emit } from "../__mocks__/tauri-event";
import { setInvokeHandler } from "../__mocks__/tauri-api";

// 5-U14: a click on a link in the agent terminal asked "Do you want to navigate
// to …?" and then opened nothing: the terminal library calls window.open(), and
// the app has no other window. Real terminal, real mouse events.

const shellOpen = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("@tauri-apps/plugin-shell", async (orig) => ({
  ...(await orig<typeof import("../__mocks__/tauri-api")>()),
  open: shellOpen,
}));
vi.mock("../lib/notify", async (orig) => ({
  ...(await orig<typeof import("../lib/notify")>()),
  ...(await import("../__mocks__/notify")).notifyMockModule(),
}));

import { TerminalPanel } from "../components/agents/TerminalPanel";
import { AGENTS_TERM } from "../lib/agents";
import { notify } from "../lib/notify";

const PR = "https://example.com/pull/12";
/** A link the way Claude prints it: the text shown is not the address. */
const link = (text: string, url: string) => `\x1b]8;;${url}\x07${text}\x1b]8;;\x07`;

const CHAR = { width: 10, height: 20 };
/** Claude's full screen view reads the mouse itself: the terminal then selects nothing. */
const READS_MOUSE = "\x1b[?1002h\x1b[?1006h";
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const screenEl = () => document.querySelector<HTMLElement>(".xterm-screen")!;

/** Opens the panel on an agent whose terminal holds `output`. */
async function show(output: string) {
  setInvokeHandler(async (cmd) => (cmd === "agents_term_open" ? 7 : undefined));
  render(<TerminalPanel shortId="abcd1234" onClose={() => {}} />);
  await wait(20);
  screenEl().style.padding = "0px"; // happy-dom has no default for it
  await act(async () => { await emit(AGENTS_TERM, { termId: 7, data: btoa(output) }); });
  await wait(50);
}

/** The mouse on the middle of a character; columns and lines count from 1. */
function mouse(type: string, column: number, line = 1, init: MouseEventInit = {}) {
  const at = { clientX: (column - 0.5) * CHAR.width, clientY: (line - 0.5) * CHAR.height };
  screenEl().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, ...at, ...init }));
}
function click(column: number, line = 1, init: MouseEventInit = {}) {
  for (const type of ["mousemove", "mousedown", "mouseup"]) mouse(type, column, line, init);
}

let question: ReturnType<typeof vi.fn>;
beforeEach(() => {
  shellOpen.mockClear();
  vi.mocked(notify.error).mockClear();
  question = vi.fn(() => true);
  vi.stubGlobal("confirm", question);
  // The terminal measures 32 characters at once.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(32 * CHAR.width);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(CHAR.height);
});

afterEach(() => {
  cleanup();
  setInvokeHandler(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a link in the agent terminal", () => {
  it("opens in the browser, without a question", async () => {
    await show(`${link("PR 12", PR)} is ready`);
    click(2);
    expect(question).not.toHaveBeenCalled();
    expect(shellOpen).toHaveBeenCalledExactlyOnceWith(PR);
    click(10); // "ready"
    expect(shellOpen).toHaveBeenCalledTimes(1);
  });

  it("can be an address printed as plain text, also over two lines", async () => {
    const long = `${PR}/${"a".repeat(80)}`;
    await show(`See ${PR}.\r\nThen ${long}.`);
    click(8);
    expect(shellOpen).toHaveBeenLastCalledWith(PR);
    click(3, 3);
    expect(shellOpen).toHaveBeenLastCalledWith(long);
    expect(shellOpen).toHaveBeenCalledTimes(2);
  });

  it("shows its address while the mouse is on it", async () => {
    await show(link("PR 12", PR));
    mouse("mousemove", 2);
    expect(screenEl().closest("[title]")?.getAttribute("title")).toBe(PR);
    mouse("mousemove", 20);
    expect(screenEl().closest("[title]")).toBeNull();
  });

  it.each([
    ["the terminal selects", ""],
    ["the program reads the mouse", READS_MOUSE],
  ])("does not open when you select it to copy it, nor twice on a double click: %s", async (_name, mode) => {
    await show(`${mode}See ${PR}`);
    mouse("mousemove", 5);
    mouse("mousedown", 5);
    mouse("mousemove", 20);
    mouse("mouseup", 20);
    expect(shellOpen).not.toHaveBeenCalled();
    click(8);
    mouse("mousedown", 8, 1, { detail: 2 });
    mouse("mouseup", 8, 1, { detail: 2 });
    expect(shellOpen).toHaveBeenCalledTimes(1);
  });

  it("opens when the mouse moves a little during the click", async () => {
    await show(`See ${PR}`);
    // Over the middle of a letter: that selects it.
    mouse("mousemove", 8.9);
    mouse("mousedown", 8.9);
    mouse("mousemove", 9.1);
    mouse("mouseup", 9.1);
    expect(shellOpen).toHaveBeenCalledExactlyOnceWith(PR);
  });

  it("opens on a click with Cmd, not on a right click or with another key", async () => {
    await show(`See ${PR}`);
    click(8, 1, { button: 2 });
    for (const key of ["ctrlKey", "altKey", "shiftKey"]) click(8, 1, { [key]: true });
    expect(shellOpen).not.toHaveBeenCalled();
    click(8, 1, { metaKey: true });
    expect(shellOpen).toHaveBeenCalledExactlyOnceWith(PR);
  });

  it("says so when it can't be opened", async () => {
    shellOpen.mockRejectedValueOnce(new Error("no browser"));
    await show(link("PR 12", PR));
    click(2);
    await wait(0);
    expect(notify.error).toHaveBeenCalledExactlyOnceWith("Couldn't open the link", expect.any(Error));
  });
});
