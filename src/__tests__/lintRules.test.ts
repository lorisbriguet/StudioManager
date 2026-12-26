import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const eslint = new ESLint();
// Written in two parts, so that this file passes the rule it tests
const size = (value: string) => `text-${value}`;

async function messages(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((m) => m.message).join("\n");
}

describe("lint rules for shared components", () => {
  it("refuses a component file, accepts the ui index", async () => {
    const page = "src/pages/Sample.tsx";
    expect(await messages('export { Button } from "../components/ui/Button";\n', page)).toMatch(/ui index/);
    expect(await messages('export { Button } from "../components/ui";\n', page)).toBe("");
  });

  it("lets the ui files import each other", async () => {
    expect(await messages('export { Button } from "./Button";\n', "src/components/ui/Sample.tsx")).toBe("");
    expect(await messages('export { Button } from "../ui/Button";\n', "src/components/ui/Sample.tsx")).toBe("");
  });

  it("still keeps sonner out of the ui files", async () => {
    expect(await messages('export { toast } from "sonner";\n', "src/components/ui/Sample.tsx")).toMatch(/notify/);
  });

  it("refuses an off-scale text size, in a string or a template", async () => {
    const page = "src/pages/Sample.tsx";
    expect(await messages(`export const a = "p-2 ${size("[11px]")}";\n`, page)).toMatch(/Off-scale text/);
    expect(await messages(`export const a = (b: string) => \`${size("[0.8rem]")} \${b}\`;\n`, page)).toMatch(/Off-scale text/);
    expect(await messages('export const a = "text-[10px] text-xs";\n', page)).toBe("");
  });
});
