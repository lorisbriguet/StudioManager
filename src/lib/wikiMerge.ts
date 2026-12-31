/**
 * A wiki article that changed in the database while it is open in the editor:
 * an agent wrote it, or a decision was recorded in Needs you. Their text is
 * taken in and what was typed here since stays, so neither overwrites the other.
 */
import { createDocument, getHTMLFromFragment, type Editor } from "@tiptap/react";
import { redo, undo } from "@tiptap/pm/history";
import type { Node as Block, ResolvedPos } from "@tiptap/pm/model";
import { TextSelection, type Selection, type Transaction } from "@tiptap/pm/state";
import type { Mapping } from "@tiptap/pm/transform";

/**
 * What can change on its own: a list item with one paragraph, a paragraph, a
 * heading, a code block. Nested lists and quotes open and close as pieces too.
 */
const PIECE = /<li\b[^>]*><p\b[^>]*>(?:(?!<\/p>)[\s\S])*<\/p><\/li>|<(p|h[1-6]|pre)\b[^>]*>[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g;
const pieces = (html: string): string[] => html.match(PIECE) ?? [];

/** Above this many comparisons the changed part counts as rewritten. */
const MAX_COMPARED = 4_000_000;

/** What `now` did to `was`: what it kept, and what it added before each. Both as places in `now`. */
function changes<T>(was: readonly T[], now: readonly T[], same = (a: T, b: T) => a === b) {
  const kept = new Map<number, number>();
  const added: number[][] = Array.from({ length: was.length + 1 }, () => []);
  let start = 0;
  while (start < was.length && start < now.length && same(was[start], now[start])) {
    kept.set(start, start);
    start++;
  }
  let wasEnd = was.length;
  let nowEnd = now.length;
  while (wasEnd > start && nowEnd > start && same(was[wasEnd - 1], now[nowEnd - 1])) kept.set(--wasEnd, --nowEnd);
  // In between: the longest common subsequence.
  const rows = wasEnd - start;
  const cols = nowEnd - start;
  if (rows * cols > MAX_COMPARED) {
    added[start] = Array.from({ length: cols }, (_, j) => start + j);
    return { kept, added };
  }
  const longest = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      longest[i][j] = same(was[start + i], now[start + j])
        ? longest[i + 1][j + 1] + 1
        : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  let [i, j, at] = [0, 0, start]; // `at`: just after the last piece kept
  while (i < rows || j < cols) {
    if (i < rows && j < cols && same(was[start + i], now[start + j])) {
      kept.set(start + i, start + j++);
      at = start + ++i;
    } else if (j === cols || (i < rows && longest[i + 1][j] >= longest[i][j + 1])) i++;
    else added[at].push(start + j++);
  }
  return { kept, added };
}

/**
 * `mine` and `theirs` both started from `base`: a text with both changes. Where
 * both wrote something at the same place mine comes first, so the line being
 * typed doesn't move. `typed` is `mine` with the spaces that reading HTML drops,
 * such as one at the end of a line, before the caret: no change, but they stay.
 */
export function mergeHtml(base: string, mine: string, theirs: string, typed = mine): string {
  const was = pieces(base);
  const read = pieces(mine);
  const exact = pieces(typed);
  const written = pieces(theirs);
  const my = changes(was, read);
  const their = changes(was, written);
  const myPiece = (i: number) => (exact.length === read.length ? exact : read)[i];
  const merged: string[] = [];
  for (let at = 0; at <= was.length; at++) {
    const added = their.added[at].map((i) => written[i]).join("");
    merged.push(...my.added[at].map(myPiece));
    if (added !== my.added[at].map((i) => read[i]).join("")) merged.push(added);
    const kept = my.kept.get(at);
    if (kept !== undefined && their.kept.has(at)) merged.push(myPiece(kept));
  }
  return merged.join("");
}

/** A closed editor can't change any more, but its last save may still take text in: the result. */
const closed = new WeakMap<Editor, string>();

/** The editor's text, also once it is closed (its own getHTML() needs the schema it let go of). */
export function editorHtml(editor: Editor): string {
  if (!editor.isDestroyed) return editor.getHTML();
  const { doc } = editor.state;
  return closed.get(editor) ?? getHTMLFromFragment(doc.content, doc.type.schema);
}

const equal = (a: Block, b: Block) => a.eq(b);
const alike = (a: Block, b: Block) => a.sameMarkup(b);

/**
 * Turns the blocks `now`, the first one at `pos`, into `next`, from the last one back. What is the
 * same in both isn't touched: the caret, a selection and Undo keep their place in it. In what is
 * left, a block of the same kind (a list, say) is changed from within.
 */
function replaceBlocks(tr: Transaction, now: readonly Block[], next: readonly Block[], pos: number, same = equal) {
  const { kept, added } = changes(now, next, same);
  const starts = [pos];
  for (const block of now) starts.push(starts[starts.length - 1] + block.nodeSize);
  let end = now.length;
  for (let at = end; at >= 0; at--) {
    if (at > 0 && !kept.has(at - 1)) continue; // the changed blocks start further up
    const blocks = added[at].map((i) => next[i]);
    if (end > at || blocks.length > 0) {
      if (same === equal) replaceBlocks(tr, now.slice(at, end), blocks, starts[at], alike);
      else tr.replaceWith(starts[at], starts[end], blocks);
    }
    if (at > 0 && same === alike) replaceInside(tr, now[at - 1], next[kept.get(at - 1)!], starts[at - 1] + 1);
    end = at - 1;
  }
}

function replaceInside(tr: Transaction, now: Block, next: Block, pos: number) {
  if (!now.isTextblock) return replaceBlocks(tr, now.children, next.children, pos);
  const from = now.content.findDiffStart(next.content);
  const to = now.content.findDiffEnd(next.content);
  if (from === null || to === null) return;
  // Repeated text can make the two ends cross.
  const overlap = Math.max(0, from - Math.min(to.a, to.b));
  tr.replace(pos + from, pos + to.a + overlap, next.slice(from, to.b + overlap));
}

/**
 * The line with the caret can be gone where it was and be somewhere else with the same text (its
 * list became another kind, say): the caret goes along, and so does each end of a selection. The
 * second of several equal lines is still the second one.
 */
function keepCaret(tr: Transaction, selection: Selection) {
  if (!(selection instanceof TextSelection)) return;
  const along = ($end: ResolvedPos) => {
    const same = (block: Block | null) => !!block?.isTextblock && block.content.eq($end.parent.content);
    /** Where the lines with this text start that `other` doesn't have in the same place. */
    const only = (doc: Block, other: Block, mapping: Mapping) => {
      const starts: number[] = [];
      doc.descendants((block, pos) => {
        if (!same(block)) return;
        const there = mapping.mapResult(pos);
        if (there.deleted || !same(other.nodeAt(there.pos))) starts.push(pos + 1);
      });
      return starts;
    };
    const at = only(tr.doc, tr.before, tr.mapping.invert())[only(tr.before, tr.doc, tr.mapping).indexOf($end.start())];
    return tr.doc.resolve(at === undefined ? tr.mapping.map($end.pos) : at + $end.parentOffset);
  };
  tr.setSelection(TextSelection.between(along(selection.$anchor), along(selection.$head)));
}

/**
 * Undo and Redo start afresh when they would take the text just `stored` along:
 * it can have come in the middle of what was typed, or deleted, here in one go.
 */
function keepFromUndo(editor: Editor, base: string, stored: string) {
  const was = new Set(pieces(base));
  const theirs = pieces(stored).filter((piece) => !was.has(piece));
  const stays = [undo, redo].every((command) => {
    let last = editor.state;
    while (command(last, (tr) => { last = last.apply(tr); }));
    const left = getHTMLFromFragment(last.doc.content, last.schema);
    return theirs.every((piece) => left.includes(piece));
  });
  if (stays) return;
  const { plugins } = editor.state;
  editor.unregisterPlugin("history");
  editor.view.updateState(editor.state.reconfigure({ plugins }));
}

/**
 * Takes the text now `stored` into the editor and returns the result. `base` is
 * the stored text the editor started from: what was typed since stays. It isn't
 * an edit of the user's: no autosave, and Undo never removes it.
 */
export function takeInStored(editor: Editor, base: string, stored: string): string {
  const { state } = editor;
  const { schema } = state.doc.type;
  const write = (doc: Block) => getHTMLFromFragment(doc.content, schema);
  // As the editor writes it: an agent's HTML has other line breaks and list items.
  const clean = (html: string) => write(createDocument(html, schema));
  const [was, mine, theirs] = [clean(base), editorHtml(editor), clean(stored)];
  const next = createDocument(mergeHtml(was, clean(mine), theirs, mine), schema, { preserveWhitespace: "full" });
  if (editor.isDestroyed) {
    closed.set(editor, write(next));
    return write(next);
  }
  const { tr } = state;
  replaceInside(tr, state.doc, next, 0);
  if (tr.docChanged) {
    keepCaret(tr, state.selection);
    editor.view.dispatch(tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
    keepFromUndo(editor, was, theirs);
  }
  return editor.getHTML();
}
