/**
 * A wiki article that changed in the database while it is open in the editor:
 * an agent wrote it, or a decision was recorded in Needs you. Their text is
 * taken in and what was typed here since stays, so neither overwrites the other.
 */
import { createDocument, getHTMLFromFragment, type Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";

/**
 * What can change on its own: a list item with one paragraph, a paragraph, a
 * heading, a code block. Nested lists and quotes open and close as pieces too.
 */
const PIECE = /<li\b[^>]*><p\b[^>]*>(?:(?!<\/p>)[\s\S])*<\/p><\/li>|<(p|h[1-6]|pre)\b[^>]*>[\s\S]*?<\/\1>|<[^>]+>|[^<]+/g;
const pieces = (html: string): string[] => html.match(PIECE) ?? [];

/** Above this many comparisons the changed part counts as rewritten. */
const MAX_COMPARED = 4_000_000;

/** What `now` did to the pieces of `was`: which ones it kept, and what it added before each. */
function changes(was: string[], now: string[]) {
  const kept = new Set<number>();
  const added: string[][] = Array.from({ length: was.length + 1 }, () => []);
  let start = 0;
  while (start < was.length && start < now.length && was[start] === now[start]) kept.add(start++);
  let wasEnd = was.length;
  let nowEnd = now.length;
  while (wasEnd > start && nowEnd > start && was[wasEnd - 1] === now[nowEnd - 1]) {
    kept.add(--wasEnd);
    nowEnd--;
  }
  // In between: the longest common subsequence.
  const rows = wasEnd - start;
  const cols = nowEnd - start;
  if (rows * cols > MAX_COMPARED) {
    added[start] = now.slice(start, nowEnd);
    return { kept, added };
  }
  const longest = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = cols - 1; j >= 0; j--) {
      longest[i][j] =
        was[start + i] === now[start + j]
          ? longest[i + 1][j + 1] + 1
          : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  let [i, j, at] = [0, 0, start]; // `at`: just after the last piece kept
  while (i < rows || j < cols) {
    if (i < rows && j < cols && was[start + i] === now[start + j]) {
      kept.add(start + i);
      at = start + ++i;
      j++;
    } else if (j === cols || (i < rows && longest[i + 1][j] >= longest[i][j + 1])) i++;
    else added[at].push(now[start + j++]);
  }
  return { kept, added };
}

/**
 * `mine` and `theirs` both started from `base`: a text with both changes. Where
 * both wrote something at the same place, theirs comes first.
 */
export function mergeHtml(base: string, mine: string, theirs: string): string {
  const was = pieces(base);
  const my = changes(was, pieces(mine));
  const their = changes(was, pieces(theirs));
  const merged: string[] = [];
  for (let at = 0; at <= was.length; at++) {
    merged.push(...their.added[at]);
    if (my.added[at].join("") !== their.added[at].join("")) merged.push(...my.added[at]);
    if (my.kept.has(at) && their.kept.has(at)) merged.push(was[at]);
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

/**
 * Takes the text now `stored` into the editor and returns the result. `base` is
 * the stored text the editor started from: what was typed since stays. Only what
 * differs is replaced and the caret stays in its paragraph. It isn't an edit of
 * the user's: no autosave, and Undo leaves it alone.
 */
export function takeInStored(editor: Editor, base: string, stored: string): string {
  const { state } = editor;
  const { schema } = state.doc.type;
  // As the editor writes it: an agent's HTML has other line breaks and list items.
  const clean = (html: string) => getHTMLFromFragment(createDocument(html, schema).content, schema);
  const html = mergeHtml(clean(base), editorHtml(editor), clean(stored));
  if (editor.isDestroyed) {
    closed.set(editor, html);
    return html;
  }
  const next = createDocument(html, schema);
  const start = state.doc.content.findDiffStart(next.content);
  const end = state.doc.content.findDiffEnd(next.content);
  if (start === null || end === null) return html;

  // Repeated text can make the two ends cross.
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  let tr = state.tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
  if (!tr.doc.eq(next)) tr = state.tr.replaceWith(0, state.doc.content.size, next.content);

  const { empty, $head } = state.selection;
  if (empty) {
    const near = tr.mapping.map($head.pos);
    let at: number | null = null;
    tr.doc.descendants((node, pos) => {
      if (node.eq($head.parent) && (at === null || Math.abs(pos - near) < Math.abs(at - near))) at = pos;
    });
    if (at !== null) tr.setSelection(TextSelection.create(tr.doc, at + 1 + $head.parentOffset));
  }
  editor.view.dispatch(tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
  return html;
}
