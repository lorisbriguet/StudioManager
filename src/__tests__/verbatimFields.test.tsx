import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { AddRow, InlineRename, Textarea } from "../components/ui";
import { CaptureField } from "../components/agents/CaptureField";

vi.mock("../lib/log", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

const src = resolve(__dirname, "..");
afterEach(cleanup);

/**
 * macOS turns "--force" into a dash and straight quotes into curly ones as they are typed.
 * WebKit skips a field only when its spellcheck is off (Editor::markAllMisspellingsAndBadGrammarInRanges);
 * autocorrect="off" alone does not stop it.
 */
const off = (el: HTMLElement) => {
  expect(el).toHaveAttribute("spellcheck", "false");
  expect(el).toHaveAttribute("autocorrect", "off");
  expect(el).toHaveAttribute("autocapitalize", "off");
};

describe("text that goes to an agent, a command or a path stays as typed", () => {
  it("a Textarea marked verbatim, in every variant; others keep the macOS corrections", () => {
    render(
      <>
        <Textarea verbatim aria-label="args" />
        <Textarea verbatim variant="composer" aria-label="message" />
        <Textarea aria-label="notes" />
      </>
    );
    off(screen.getByLabelText("args"));
    off(screen.getByLabelText("message"));
    expect(screen.getByLabelText("notes")).not.toHaveAttribute("spellcheck");
  });

  it("AddRow and InlineRename pass it on; without it they keep the corrections", () => {
    render(
      <>
        <AddRow verbatim placeholder="new task" onAdd={() => {}} />
        <AddRow placeholder="new option" onAdd={() => {}} />
        <InlineRename verbatim value="a" label="task title" onSave={() => {}} onCancel={() => {}} />
        <InlineRename value="b" label="list name" onSave={() => {}} onCancel={() => {}} />
      </>
    );
    off(screen.getByRole("textbox", { name: "new task" }));
    off(screen.getByRole("textbox", { name: "task title" }));
    expect(screen.getByRole("textbox", { name: "new option" })).not.toHaveAttribute("spellcheck");
    expect(screen.getByRole("textbox", { name: "list name" })).not.toHaveAttribute("spellcheck");
  });

  it("the Capture field", () => {
    render(<CaptureField source="hotkey" />);
    off(screen.getByRole("textbox"));
  });

  // [file, text inside the field's tag]: each such field in the file must be marked.
  it.each([
    ["components/agents/AgentDetail.tsx", 'variant="composer"'],
    ["components/agents/StartAgentForm.tsx", "value={task}"],
    ["components/agents/StartAgentForm.tsx", "value={name}"],
    ["components/agents/DecideEntry.tsx", "value={draft}"],
    ["components/agents/CheckEntry.tsx", "value={note}"],
    ["components/agents/NeedsYouTab.tsx", "value={draft}"],
    ["components/agents/FileCaptureForm.tsx", "value={title}"],
    ["components/project/TaskAgentPanel.tsx", "value={draft}"],
    ["components/project/ProjectAgentSettings.tsx", "value={command}"],
    ["components/settings/HubForm.tsx", "value={argsText}"],
    ["components/settings/HubForm.tsx", "value={folder}"],
    ["components/settings/HubForm.tsx", "value={program}"],
    ["components/settings/RoutinesCard.tsx", "value={l.target}"],
    ["components/settings/RoutinesCard.tsx", "value={agentName}"],
    ["components/settings/RoutinesCard.tsx", "value={prompt}"],
    ["components/settings/RoutinesCard.tsx", "value={argsText}"],
    ["components/settings/RoutinesCard.tsx", "value={program}"],
    ["components/settings/RoutinesCard.tsx", "value={cwd}"],
    // Titles of tasks and subtasks: the first message of an agent started on one holds them.
    ["components/NewTaskModal.tsx", "value={title}"],
    ["components/project/ProjectTasksSection.tsx", "placeholder={t.new_task}"],
    ["components/project/ProjectTasksSection.tsx", "placeholder={t.new_subtask}"],
    ["components/project/ProjectTasksSection.tsx", "value={tk.title}"],
    ["components/project/ProjectTasksSection.tsx", "value={s.title}"],
    ["pages/TasksPage.tsx", "placeholder={t.new_task}"],
    ["pages/TasksPage.tsx", "placeholder={t.new_subtask}"],
    ["pages/TasksPage.tsx", "value={tk.title}"],
    ["pages/TasksPage.tsx", "value={s.title}"],
    ["pages/CalendarPage.tsx", "value={title}"],
    ["pages/CalendarPage.tsx", "value={subtaskTitle}"],
  ])("%s: the field with %s", (file, marker) => {
    const code = readFileSync(join(src, file), "utf8");
    // Each opening tag, up to the next tag of these kinds.
    const tags = code.split(/(?=<(?:Input|Textarea|AddRow|InlineRename)\b)/).slice(1);
    const fields = tags.filter((tag) => tag.slice(0, 1200).split(/\n\s*\/>|\s\/>\n/)[0].includes(marker));
    expect(fields.length).toBeGreaterThan(0);
    for (const f of fields) expect(f).toMatch(/^<\w+\s+verbatim\b/);
  });
});
