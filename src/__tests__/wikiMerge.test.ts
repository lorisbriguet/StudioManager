import { describe, it, expect } from "vitest";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { closeHistory } from "@tiptap/pm/history";
import { editorHtml, mergeHtml, takeInStored } from "../lib/wikiMerge";

// Two people changed the same wiki text: `mine` is what is typed in the editor,
// `theirs` what an agent stored meanwhile, `base` the text both started from.

const list = (...items: string[]) => `<ul>${items.map((i) => `<li><p>${i}</p></li>`).join("")}</ul>`;
const p = (...texts: string[]) => texts.map((t) => `<p>${t}</p>`).join("");
/** Small seeded generator: a failure prints the texts, and the run repeats exactly. */
const seeded = (seed: number) => (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * n);
};

describe("mergeHtml", () => {
  it.each([
    ["only they changed", p("a", "b"), p("a", "b"), p("a", "b", "new"), p("a", "b", "new")],
    ["only I changed", p("a", "b"), p("a", "b!"), p("a", "b"), p("a", "b!")],
    ["both made the same change", p("a", "b"), p("a", "c"), p("a", "c"), p("a", "c")],
    ["different paragraphs", p("a", "b", "c"), p("a!", "b", "c"), p("a", "b", "c?"), p("a!", "b", "c?")],
    ["they changed several places around mine", p("a", "b", "c", "d"), p("a", "b", "c!", "d"), p("A", "b", "c", "D", "e"), p("A", "b", "c!", "D", "e")],
    ["different items of one list", list("a", "b", "c"), list("a!", "b", "c"), list("a", "b", "c", "new"), list("a!", "b", "c", "new")],
    ["both added at the end", p("a"), p("a", "mine"), p("a", "theirs"), p("a", "mine", "theirs")],
    ["both changed one paragraph", p("a", "b", "c"), p("a", "b mine", "c"), p("a", "b theirs", "c"), p("a", "b mine", "b theirs", "c")],
    ["they removed the paragraph I typed in", p("a", "b", "c"), p("a", "b mine", "c"), p("a", "c"), p("a", "b mine", "c")],
    ["I removed the paragraph they changed", p("a", "b", "c"), p("a", "c"), p("a", "b theirs", "c"), p("a", "b theirs", "c")],
    ["they rewrote the whole part I typed in: the old text stays gone", p("a", "b", "c", "d"), p("a", "b mine", "c", "d"), p("w", "x", "y"), p("w", "x", "y", "b mine")],
    ["an empty article", "", p("mine"), p("theirs"), p("mine", "theirs")],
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
    const random = seeded(20261231);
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

  it("leaves the spaces you typed, which are no change by themselves", () => {
    expect(mergeHtml(p("a"), p("a"), p("a", "new"), p("a "))).toBe(p("a ", "new"));
    expect(mergeHtml(p("a"), p("a"), p("reworded"), p("a "))).toBe(p("reworded"));
    expect(mergeHtml(p("a"), p("a", "b"), p("a", "new"), p("not the same text"))).toBe(p("a", "b", "new"));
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

  it("never loses a word of either side, whatever they did, nor when you undo or redo everything after it", () => {
    const random = seeded(20261231);
    let count = 0;
    const edit = (editor: Editor, who: string) => {
      const places: number[] = [];
      editor.state.doc.descendants((n, pos) => { if (n.isTextblock) for (let i = 0; i <= n.content.size; i++) places.push(pos + 1 + i); });
      const from = places[random(places.length)];
      const to = places.find((at) => at >= from + random(20)) ?? from;
      editor.commands.setTextSelection({ from, to });
      const word = ` ${who}${count++}x `;
      [
        () => editor.commands.insertContent(word), // over what is selected
        () => { editor.commands.setTextSelection(editor.state.selection.$to.end()); editor.commands.enter(); editor.commands.insertContent(word); },
        () => editor.commands.insertContent(p(word, `${who}${count++}x`)),
        () => editor.commands.deleteSelection(),
        () => editor.commands.toggleBulletList(),
        () => editor.commands.undo(),
      ][random(who === "mine" ? 6 : 5)]();
      if (random(3) === 0) editor.view.dispatch(closeHistory(editor.state.tr)); // a pause: the next edit is undone on its own
    };
    const added = (html: string, base: string) => (html.match(/(mine|theirs)\d+x/g) ?? []).filter((word) => !base.includes(word));
    const agent = open("");
    for (let round = 0; round < 25; round++) {
      const editor = open(`${p("a line", "another line")}${list("one", "two")}${p("the end")}`);
      let base = editor.getHTML();
      for (let step = 0; step < 3; step++) {
        for (let i = random(4); i > 0; i--) edit(editor, "mine");
        if (random(3) === 0) base = editor.getHTML(); // saved
        agent.commands.setContent(base);
        for (let i = random(3); i >= 0; i--) edit(agent, "theirs");
        const [mine, theirs] = [editor.getHTML(), agent.getHTML()];
        const merged = takeInStored(editor, base, theirs);
        const seen = JSON.stringify({ base, mine, theirs, merged });
        expect(editor.getHTML(), seen).toBe(merged);
        for (const word of [...added(mine, base), ...added(theirs, base)]) expect(merged, seen).toContain(word);
        const now = editor.state;
        for (const command of ["undo", "redo"] as const) {
          while (editor.commands[command]());
          for (const word of added(theirs, base)) expect(editor.getHTML(), seen).toContain(word);
          editor.view.updateState(now);
        }
        base = theirs;
      }
    }
  });

  it.each([["aa", "aaa"], ["aaa", "aa"], ["a b a b", "a b"], ["", "a"], ["a", ""]])("takes in repeated text: %j becomes %j", (was, now) => {
    const editor = open(p(was, "end"));
    expect(takeInStored(editor, p(was, "end"), p(now, "end"))).toBe(p(now, "end"));
    expect(editor.getHTML()).toBe(p(now, "end"));
  });

  describe("the caret", () => {
    /** Types "!" where the caret stands after the agent's text came in. The caret: "|" in `was`. */
    const typed = (was: string, now: string) => {
      const editor = open(was);
      let caret = 0;
      editor.state.doc.descendants((node, pos) => { if (node.text?.includes("|")) caret = pos + node.text.indexOf("|"); });
      editor.commands.deleteRange({ from: caret, to: caret + 1 });
      editor.commands.setTextSelection(caret);
      takeInStored(editor, was.replace("|", ""), now);
      editor.commands.insertContent("!");
      return editor.getHTML();
    };

    it("stays in the second of equal lines when their list becomes another kind", () => {
      expect(typed(`${list("same", "sa|me", "same")}<p>end</p>`, `<p>new</p>${list("same", "same", "same").replace(/ul>/g, "ol>")}<p>end</p>`))
        .toBe(`<p>new</p>${list("same", "sa!me", "same").replace(/ul>/g, "ol>")}<p>end</p>`);
    });

    it("stays in a line that becomes a heading", () => {
      expect(typed("<p>Ti|tle</p><p>end</p>", "<h2>Title</h2><p>end</p>")).toBe("<h2>Ti!tle</h2><p>end</p>");
    });

    it("stays in an empty line the agent writes in, though another one is empty too", () => {
      expect(typed("<p>a</p><p>|</p><p>b</p><p></p><p>end</p>", "<p>a</p><p>filled</p><p>b</p><p></p><p>end</p>"))
        .toBe("<p>a</p><p>filled!</p><p>b</p><p></p><p>end</p>");
    });

    it("stays near a line the agent deletes, though an equal one is further down", () => {
      expect(typed("<p>sa|me</p><p>b</p><p>c</p><p>same</p>", "<p>b</p><p>c</p><p>same</p>")).toBe("<p>!b</p><p>c</p><p>same</p>");
    });

    it("goes along when the agent moves the line into a list, also in the place of another one", () => {
      expect(typed(`<p>a li|ne</p>${list("one")}<p>end</p>`, `${list("a line", "one")}<p>end</p>`)).toBe(`${list("a li!ne", "one")}<p>end</p>`);
      expect(typed(`<p>a li|ne</p>${list("one")}<p>end</p>`, `${list("a line")}<p>end</p>`)).toBe(`${list("a li!ne")}<p>end</p>`);
    });

    it.each([
      ["in one line", 3, 5, "on"],
      ["over two lines", 4, 12, "netw"],
    ])("keeps what is selected %s", (_name, from, to, words) => {
      const editor = open(`${list("one", "two")}<p>end</p>`);
      const selected = () => editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to);
      editor.commands.setTextSelection({ from, to });
      expect(selected()).toBe(words);
      takeInStored(editor, `${list("one", "two")}<p>end</p>`, `<p>new</p>${list("one", "two").replace(/ul>/g, "ol>")}<p>end</p>`);
      expect(selected()).toBe(words);
    });

    it("leaves a rule selected", () => {
      const editor = open("<p>a</p><hr><p>end</p>");
      editor.commands.setNodeSelection(3);
      takeInStored(editor, "<p>a</p><hr><p>end</p>", "<p>new</p><p>a</p><hr><p>end</p>");
      editor.commands.deleteSelection();
      expect(editor.getHTML()).toBe("<p>new</p><p>a</p><p>end</p>");
    });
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
