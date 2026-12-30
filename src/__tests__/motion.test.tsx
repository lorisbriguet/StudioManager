import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BulkActionBar, IconButton, ICONS, Modal, PageSpinner, Popover, QueryState, TableSkeleton, type QueryLike } from "../components/ui";
import { useCountUp } from "../hooks/useCountUp";
import { exitRow, MOTION } from "../lib/motion";

const css = readFileSync("src/index.css", "utf8");
const source = (file: string) => readFileSync(`src/${file}`, "utf8");

type Fake = { el: Element; frames: Keyframe[]; ms: number; finish: () => void; cancel: ReturnType<typeof vi.fn> };
let animations: Fake[] = [];

beforeEach(() => {
  animations = [];
  Element.prototype.animate = function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const cancel = vi.fn();
    animations.push({ el: this, frames, ms: Number(options.duration), finish, cancel });
    return { finished, cancel } as unknown as Animation;
  } as typeof Element.prototype.animate;
});
afterEach(() => {
  Element.prototype.animate = undefined as unknown as typeof Element.prototype.animate;
  document.documentElement.classList.remove("reduce-motion");
  document.querySelectorAll(".exit-copy").forEach((n) => n.remove());
  vi.useRealTimers();
});

const flush = () => act(async () => {});
const copy = () => document.querySelector<HTMLElement>(".exit-copy");

describe("motion tokens", () => {
  it.each([
    ["--duration-instant", "80ms"],
    ["--duration-fast", "120ms"],
    ["--duration-normal", "200ms"],
    ["--duration-slow", "280ms"],
    ["--duration-exit", "160ms"],
    ["--delay-loading", `${MOTION.loadingDelay}ms`],
    ["--ease-enter", "cubic-bezier(0.16, 1, 0.3, 1)"],
    ["--ease-exit", MOTION.easeExit],
    ["--ease-move", MOTION.easeMove],
  ])("%s is %s", (name, value) => {
    expect(css).toContain(`${name}: ${value};`);
  });

  it("is used by every named animation, and the unused ones are gone", () => {
    const uses = [...css.matchAll(/^\s*animation:([^;]+);/gm)].map((m) => m[1]).filter((v) => !/none|infinite/.test(v));
    expect(uses.length).toBeGreaterThan(5);
    for (const use of uses) expect(use).toMatch(/var\(--duration-/);
    expect(css).not.toMatch(/stroke-draw|strike-sweep|sidebar-indicator|drag-lift|task-exit/);
  });

  it("leaves Tailwind's transition classes in charge on buttons and links", () => {
    expect(css).toMatch(/@layer base \{\s*table tbody tr \{[^}]*\}\s*button, a, select, \[role="button"\] \{\s*transition:/);
  });

  it("no component sets its own duration", () => {
    for (const file of ["components/ui/Toggle.tsx", "components/ui/Feedback.tsx", "components/layout/Sidebar.tsx"]) {
      expect(source(file)).not.toMatch(/transition-all|duration-\d/);
    }
  });

  it("the wiki does not play the page transition a second time", () => {
    expect(source("pages/WikiPage.tsx")).not.toContain("page-transition");
  });
});

describe("closing panels fade out", () => {
  const modal = (open: boolean) => (
    <Modal open={open} onClose={() => {}} title="Receipt">
      <iframe title="pdf" src="about:blank" />
      <input name="amount" id="amount" />
    </Modal>
  );

  it("a modal leaves an inert copy that fades, then goes", async () => {
    const { rerender } = render(modal(true));
    rerender(modal(false));
    await flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    const left = copy()!;
    expect(left).toHaveAttribute("inert");
    expect(left.querySelector("[role], [aria-modal], [id], [name], [src]")).toBeNull();
    expect(animations).toHaveLength(1);
    expect(animations[0]).toMatchObject({ el: left, ms: MOTION.exit.modal });
    expect(animations[0].frames[1]).toEqual({ opacity: 0 });
    animations[0].finish();
    await flush();
    expect(copy()).toBeNull();
  });

  it("a popover and the bulk bar do too, each with its own time", async () => {
    const { rerender, unmount } = render(<BulkActionBar count={2} actions={[]} onClear={() => {}} />);
    rerender(<BulkActionBar count={0} actions={[]} onClear={() => {}} />);
    await flush();
    expect(animations.map((a) => a.ms)).toEqual([MOTION.exit.bar]);
    unmount();
    const pop = render(<Popover at={{ x: 10, y: 10 }} onClose={() => {}}>menu</Popover>);
    pop.unmount();
    await flush();
    expect(animations.map((a) => a.ms)).toEqual([MOTION.exit.bar, MOTION.exit.popover]);
  });

  it("with reduced motion they just go", async () => {
    document.documentElement.classList.add("reduce-motion");
    const { rerender } = render(modal(true));
    rerender(modal(false));
    await flush();
    expect(copy()).toBeNull();
  });

  it("the modal backdrop only fades, it does not slide", () => {
    render(modal(true));
    const backdrop = screen.getByRole("dialog").parentElement!;
    expect(backdrop.className).not.toContain("animate-in");
    expect(backdrop.className).toContain("animate-popover");
  });
});

describe("exitRow", () => {
  it("fades the row, then collapses it", async () => {
    const row = document.body.appendChild(document.createElement("div"));
    let done = false;
    void exitRow(row).then(() => (done = true));
    expect(animations.map((a) => a.ms)).toEqual([160]);
    animations[0].finish();
    await flush();
    expect(animations.map((a) => a.ms)).toEqual([160, 120]);
    expect(done).toBe(false);
    animations[1].finish();
    await flush();
    expect(done).toBe(true);
    row.remove();
  });

  it("shows the row again when it is still there a second later (the save failed)", async () => {
    vi.useFakeTimers();
    const row = document.body.appendChild(document.createElement("div"));
    const exit = exitRow(row);
    animations[0].finish();
    await vi.advanceTimersByTimeAsync(0);
    animations[1].finish();
    await exit;
    expect(animations[0].cancel).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(animations[1].cancel).toHaveBeenCalled();
    row.remove();
  });

  it("does not wait with reduced motion", async () => {
    document.documentElement.classList.add("reduce-motion");
    await exitRow(document.createElement("div"));
    expect(animations).toHaveLength(0);
  });

  it("is how both kinds of row leave the Tasks page", () => {
    expect(source("pages/TasksPage.tsx")).not.toMatch(/task-exit|setTimeout/);
  });
});

describe("useCountUp", () => {
  // The built stylesheet writes the reduced duration as 0s, so it can't be the test.
  it("jumps to the number when Reduce motion is on", async () => {
    document.documentElement.classList.add("reduce-motion");
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const Total = () => <output>{useCountUp(100, 60_000)}</output>;
    render(<Total />);
    act(() => vi.advanceTimersToNextFrame());
    expect(screen.getByRole("status")).toHaveTextContent(/^100$/);
  });

  const Amount = ({ to }: { to: number }) => <output>{useCountUp(to, 600)}</output>;
  const shown = () => Number(screen.getByRole("status").textContent);
  const fakeFrames = () =>
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  const run = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it("goes back to the number it came from when the target returns to it mid-way", () => {
    fakeFrames();
    const { rerender } = render(<Amount to={0} />);
    rerender(<Amount to={1000} />);
    run(200);
    const partial = shown();
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(1000);
    rerender(<Amount to={0} />);
    run(1000);
    expect(shown()).toBe(0);
  });

  it("starts from the number on screen when the target changes mid-way", () => {
    fakeFrames();
    const { rerender } = render(<Amount to={1000} />);
    run(300);
    const partial = shown();
    rerender(<Amount to={2000} />);
    run(20);
    expect(shown()).toBeGreaterThanOrEqual(partial);
    run(1000);
    expect(shown()).toBe(2000);
  });

  it("ends on the target after Reduce motion was on, then off", () => {
    fakeFrames();
    document.documentElement.classList.add("reduce-motion");
    const { rerender } = render(<Amount to={500} />);
    run(50);
    expect(shown()).toBe(500);
    document.documentElement.classList.remove("reduce-motion");
    rerender(<Amount to={0} />);
    run(1000);
    expect(shown()).toBe(0);
  });
});

describe("tooltips", () => {
  it("opens at once while another one is open", () => {
    vi.useFakeTimers();
    render(
      <>
        <IconButton icon={ICONS.edit} label="Edit" />
        <IconButton icon={ICONS.delete} label="Delete" />
      </>
    );
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Edit" }));
    act(() => vi.advanceTimersByTime(399));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Edit");
    fireEvent.mouseLeave(screen.getByRole("button", { name: "Edit" }));
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Delete");
  });
});

describe("loading states", () => {
  const query = (data?: string[]): QueryLike<string[]> => ({ data, isPending: !data, isError: false, refetch: () => {} });
  const page = (data?: string[]) => (
    <QueryState query={query(data)} skeleton={<div>skeleton</div>}>
      {(rows) => <div>{rows.join()}</div>}
    </QueryState>
  );

  it("skeletons and the page spinner wait before they show", () => {
    const { container } = render(<><TableSkeleton /><PageSpinner /></>);
    expect(container.children[0]).toHaveClass("loading-appear");
    expect(container.children[1]).toHaveClass("loading-appear");
    expect(css).toMatch(/\.loading-appear \{\s*animation:[^;]*var\(--delay-loading\) both;/);
  });

  it("data that comes before the skeleton shows is there at once", () => {
    vi.useFakeTimers();
    const { rerender } = render(page());
    act(() => vi.advanceTimersByTime(MOTION.loadingDelay - 10));
    rerender(page(["a"]));
    expect(screen.getByText("a")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText("a")).toBeInTheDocument();
  });

  it("a skeleton that shows stays 300 ms, then the content fades in", () => {
    vi.useFakeTimers();
    const { rerender } = render(page());
    act(() => vi.advanceTimersByTime(MOTION.loadingDelay + 20));
    rerender(page(["a"]));
    expect(screen.getByText("skeleton")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(MOTION.loadingMin - 30));
    expect(screen.queryByText("a")).toBeNull();
    act(() => vi.advanceTimersByTime(50));
    expect(screen.getByText("a").parentElement).toHaveClass("content-appear");
    expect(screen.queryByText("skeleton")).toBeNull();
  });
});
