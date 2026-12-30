import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, cleanup } from "@testing-library/react";
import { Pencil } from "lucide-react";
import { Button, Checkbox, IconButton, Radio, SegmentedControl, SortHeader, Table, Tag, Toggle } from "../components/ui";

afterEach(cleanup);

const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");

/** Controls drawn under 24px carry the hit-area class, which grows what can be clicked, not what is seen. */
describe("24px targets", () => {
  it("the hit area is a centred ::after of at least --hit-min (24px)", () => {
    expect(css).toMatch(/--hit-min:\s*24px/);
    const rule = css.slice(css.indexOf("@utility hit-area"));
    expect(rule).toMatch(/&::after/);
    expect(rule).toMatch(/width:\s*max\(100%, var\(--hit-min\)\)/);
    expect(rule).toMatch(/height:\s*max\(100%, var\(--hit-min\)\)/);
  });

  it.each([
    ["checkbox", <Checkbox aria-label="x" checked={false} onChange={() => {}} />, "checkbox"],
    ["radio", <Radio aria-label="x" checked={false} onChange={() => {}} />, "radio"],
    ["toggle", <Toggle ariaLabel="x" checked={false} onChange={() => {}} />, "switch"],
    ["small icon button", <IconButton icon={Pencil} label="x" size="xs" />, "button"],
    ["tag remove button", <Tag name="x" onRemove={() => {}} />, "button"],
    ["link button", <Button variant="link">x</Button>, "button"],
  ] as const)("%s", (_name, ui, role) => {
    render(ui);
    expect(screen.getByRole(role).className).toMatch(/(^| )hit-area( |$)/);
  });

  it("segments and sort headers", () => {
    render(
      <>
        <SegmentedControl aria-label="v" value="a" onChange={() => {}} options={[{ value: "a", label: "A" }]} />
        <table><thead><tr><SortHeader label="Name" sortKey="n" current={{ key: "n", dir: "asc" }} onSort={() => {}} /></tr></thead></table>
      </>
    );
    expect(screen.getByRole("radio").className).toMatch(/(^| )hit-area( |$)/);
    expect(screen.getByRole("button", { name: "Name" }).className).toMatch(/(^| )hit-area( |$)/);
  });

  it("a floating icon button stays pinned to its corner", () => {
    render(<IconButton icon={Pencil} label="x" size="xs" floating />);
    const cls = screen.getByRole("button").className;
    expect(cls).toMatch(/(^| )absolute( |$)/);
    expect(cls).not.toMatch(/(^| )relative( |$)/);
  });

  // `relative` comes after `absolute` in the stylesheet, so with both the
  // button stays in the flow: a 24px band at the top of every dashboard card.
  it.each(["absolute top-1 right-1", "fixed top-0"])("a caller's own position wins (%s)", (className) => {
    render(<IconButton icon={Pencil} label="x" size="xs" className={className} />);
    expect(screen.getByRole("button").className).not.toMatch(/(^| )relative( |$)/);
  });

  it("row actions sit 4px apart, so their 24px areas don't overlap", () => {
    render(<Table><Table.Body><Table.Row><Table.Actions><IconButton icon={Pencil} label="x" size="xs" /></Table.Actions></Table.Row></Table.Body></Table>);
    expect(screen.getByRole("button").parentElement!.className).toMatch(/(^| )gap-1( |$)/);
  });
});
