import { describe, it, expect } from "vitest";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { editorHtml, mergeHtml, takeInStored } from "../lib/wikiMerge";

// Two people changed the same wiki text: `mine` is what is typed in the editor,
// `theirs` what an agent stored meanwhile, `base` the text both started from.

const list = (...items: string[]) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
const p = (...texts: string[]) => texts.map((t) => `<p>${t}</p>`).join("");

describe("mergeHtml", () => {
  it.each([
    ["only they changed", p("a", "b"), p("a", "b"), p("a", "b", "new"), p("a", "b", "new")],
    ["only I changed", p("a", "b"), p("a", "b!"), p("a", "b"), p("a", "b!")],
    ["both made the same change", p("a", "b"), p("a", "c"), p("a", "c"), p("a", "c")],
    ["different paragraphs", p("a", "b", "c"), p("a!", "b", "c"), p("a", "b", "c?"), p("a!", "b", "c?")],
    ["they changed several places around mine", p("a", "b", "c", "d"), p("a", "b", "c!", "d"), p("A", "b", "c", "D", "e"), p("A", "b", "c!", "D", "e")],
    ["different items of one list", list("a", "b", "c"), list("a!", "b", "c"), list("a", "b", "c", "new"), list("a!", "b", "c", "new")],
    ["both added at the end", p("a"), p("a", "mine"), p("a", "theirs"), p("a", "theirs", "mine")],
    ["both changed one paragraph", p("a", "b", "c"), p("a", "b mine", "c"), p("a", "b theirs", "c"), p("a", "b theirs", "b mine", "c")],
    ["they removed the paragraph I typed in", p("a", "b", "c"), p("a", "b mine", "c"), p("a", "c"), p("a", "b mine", "c")],
    ["I removed the paragraph they changed", p("a", "b", "c"), p("a", "c"), p("a", "b theirs", "c"), p("a", "b theirs", "c")],
    ["they rewrote the whole part I typed in: the old text stays gone", p("a", "b", "c", "d"), p("a", "b mine", "c", "d"), p("w", "x", "y"), p("w", "x", "y", "b mine")],
    ["an empty article", "", p("mine"), p("theirs"), p("theirs", "mine")],
  ])("%s", (_name, base, mine, theirs, merged) => {
    expect(mergeHtml(base, mine, theirs)).toBe(merged);
  });

  it("keeps nested lists, quotes and code in one piece", () => {
    const base = `<ul><li><p>top</p><ul><li><p>one</p></li></ul></li></ul><blockquote><p>quote</p></blockquote><pre><code class="language-ts">a &lt; b\n\nc</code></pre><hr>`;
    const mine = base.replace("one", "one, mine");
    const theirs = base.replace("quote</p>", "quote</p><p>more</p>").replace("<hr>", "<hr><p>end</p>");
    expect(mergeHtml(base, mine, theirs)).toBe(theirs.replace("one", "one, mine"));
  });

  it("never loses what either side added, whatever they did", () => {
    // Small seeded generator: a failure prints the texts, and the run repeats exactly.
    let seed = 20261231;
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    let count = 0;
    const edit = (texts: string[], who: string) => {
      const out = [...texts];
      for (let i = random(4); i > 0; i--) {
        const at = random(out.length + 1);
        const kind = random(3);
        if (kind === 0) out.splice(at, 0, `${who}${count++}`);
        else if (kind === 1) out.splice(at, 1);
        else if (at < out.length) out[at] = `${who}${count++}`;
      }
      return out;
    };
    for (let round = 0; round < 2000; round++) {
      const base = Array.from({ length: random(8) }, () => `old${random(5)}`);
      const mine = edit(base, "mine");
      const theirs = edit(base, "theirs");
      const wrap = random(2) ? (t: string[]) => p(...t) : (t: string[]) => list(...t);
      const merged = mergeHtml(wrap(base), wrap(mine), wrap(theirs));
      for (const added of [...mine, ...theirs].filter((t) => !t.startsWith("old"))) {
        expect(merged.split(`<p>${added}</p>`), JSON.stringify({ base, mine, theirs, merged })).toHaveLength(2);
      }
      expect(mergeHtml(wrap(base), wrap(mine), wrap(base))).toBe(wrap(mine));
      expect(mergeHtml(wrap(base), wrap(base), wrap(theirs))).toBe(wrap(theirs));
    }
  });

  it("stays quick on a long article", () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => `line ${i}`);
    const mine = [...lines]; mine[10_000] += " mine";
    const theirs = [...lines, "added"];
    const start = performance.now();
    const merged = mergeHtml(list(...lines), list(...mine), list(...theirs));
    expect(performance.now() - start).toBeLessThan(1000);
    expect(merged).toContain("line 10000 mine");
    expect(merged).toContain("<p>added</p>");
  });

  it("stays quick, and loses nothing, when a long article changed at both ends", () => {
    const lines = Array.from({ length: 20_000 }, (_, i) => `line ${i}`);
    const mine = [...lines]; mine[10_000] += " mine";
    const theirs = ["first", ...lines.slice(1), "last"];
    const start = performance.now();
    const merged = mergeHtml(p(...lines), p(...mine), p(...theirs));
    expect(performance.now() - start).toBeLessThan(1000);
    expect(merged).toBe(p(...theirs, "line 10000 mine"));
  });
});

describe("takeInStored, in a real editor", () => {
  const open = (content: string) => new Editor({ element: document.createElement("div"), extensions: [StarterKit], content });

  it("does not take an agent's way of writing HTML for a change", () => {
    const base = "<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n<p>end</p>\n";
    const editor = open(base);
    editor.chain().setTextSelection(6).insertContent(", mine").run();
    takeInStored(editor, base, base.replace("<li>two</li>", "<li>two, theirs</li>\n<li>three</li>"));
    expect(editor.getHTML()).toBe(`${list("one, mine", "two, theirs", "three")}<p>end</p>`);
  });

  it("shows an item added to a list you turned into paragraphs", () => {
    const base = list("one");
    const editor = open(base);
    editor.chain().setTextSelection(3).toggleBulletList().run();
    expect(editor.getHTML()).toBe("<p>one</p>");
    takeInStored(editor, base, list("one", "added"));
    expect(editor.getHTML()).toMatch(/^<p>one<\/p>.*added/);
  });

  it("goes on for the last save of an editor that is closed", () => {
    const editor = open(p("a"));
    editor.chain().setTextSelection(2).insertContent(", mine").run();
    editor.destroy();
    expect(takeInStored(editor, p("a"), p("a", "one"))).toBe(p("a, mine", "one"));
    expect(takeInStored(editor, p("a", "one"), p("a", "one", "two"))).toBe(p("a, mine", "one", "two"));
    expect(editorHtml(editor)).toBe(p("a, mine", "one", "two"));
  });
});
