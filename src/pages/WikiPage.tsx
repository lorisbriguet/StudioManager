import { useState, useLayoutEffect, useMemo, useCallback, useRef, useEffect, useId, type ReactNode } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import { useSearchParams } from "react-router-dom";
import { openExternal } from "../lib/openExternal";
import { isAllowedWikiLink, parseWikiArticleId, parseWikiFileKey, slashCommandQuery, wikiFileHref } from "../lib/wikiLinks";
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Code,
  Minus,
  PanelLeft,
  PanelRight,
  type LucideIcon,
} from "lucide-react";
import { deleteWithUndo } from "../lib/undo";
import { useT } from "../i18n/useT";
import { getLabels, notify } from "../lib/notify";
import { logError } from "../lib/log";
import { editorHtml, takeInStored } from "../lib/wikiMerge";
import { useChanged, useChangedOrMount } from "../hooks/useChanged";
import { scrollBehavior } from "../lib/motion";
import {
  ICONS,
  Badge,
  Button,
  Dropdown,
  EmptyState,
  FORM_WIDTH,
  PageHeader,
  Popover,
  IconButton,
  SectionLabel,
  Input,
  HEADING_1,
  MenuItem,
  Select,
  Skeleton,
} from "../components/ui";
import { WIKI_HEADER_ROW } from "../components/wiki/wikiLayout";
import { TagInput } from "../components/shared/TagInput";
import { undoable } from "../lib/undo";
import {
  useWikiFolders,
  useWikiArticles,
  useWikiArticle,
  useCreateWikiArticle,
  useUpdateWikiArticle,
  useDeleteWikiArticle,
  useWikiArticleTags,
  useSetWikiArticleTags,
  useAllWikiTags,
} from "../db/hooks/useWiki";
import { useProjects } from "../db/hooks/useProjects";
import type { WikiFolder } from "../types/wiki";
import { useOrgStore } from "../stores/org-store";
import { buildLinkIndex, linkFirstMention, wordCount } from "../lib/wikiGraph";
import { WikiExplorer } from "../components/wiki/WikiExplorer";
import { WikiGraph } from "../components/wiki/WikiGraph";
import type { GraphBox } from "../components/wiki/GraphView";
import { WikiSidePanel, DocSidePanel } from "../components/wiki/WikiSidePanel";
import { projectColors } from "../components/wiki/wikiColors";
import { closeView, EMPTY_TABS, leaveGraph, openInView, pruneTabs, singleView, tabArticleId, tabRef, type TabsState, type WikiRef } from "../lib/wikiTabs";
import { useProjectDocs, type ProjectDoc } from "../db/hooks/useProjectDocs";
import { DocView } from "../components/wiki/DocView";
import { useNewItem } from "../hooks/useNewItem";
import { useKeepCurrent } from "../hooks/useKeepCurrent";
import { registerFlush } from "../lib/quitFlush";

// ─── Slash Command Menu ───────────────────────────────────────────
interface SlashMenuItem {
  label: string;
  icon: LucideIcon;
  action: (editor: ReturnType<typeof useEditor>) => void;
  /** If true, the action is handled specially by the ArticleEditor */
  special?: string;
}

function getSlashCommands(t: ReturnType<typeof useT>): SlashMenuItem[] {
  return [
    {
      label: t.heading_1,
      icon: Heading1,
      action: (editor) => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
    },
    {
      label: t.heading_2,
      icon: Heading2,
      action: (editor) => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: t.heading_3,
      icon: Heading3,
      action: (editor) => editor?.chain().focus().toggleHeading({ level: 3 }).run(),
    },
    {
      label: t.bulleted_list,
      icon: List,
      action: (editor) => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      label: t.wiki_numbered_list,
      icon: ListOrdered,
      action: (editor) => editor?.chain().focus().toggleOrderedList().run(),
    },
    {
      label: t.wiki_quote,
      icon: Quote,
      action: (editor) => editor?.chain().focus().toggleBlockquote().run(),
    },
    {
      label: t.wiki_code_block,
      icon: Code,
      action: (editor) => editor?.chain().focus().toggleCodeBlock().run(),
    },
    {
      label: t.wiki_divider,
      icon: Minus,
      action: (editor) => editor?.chain().focus().setHorizontalRule().run(),
    },
    {
      label: t.wiki_link,
      icon: ICONS.link,
      action: () => { /* handled specially via LinkInsertPopup */ },
      special: "link",
    },
  ];
}

// ─── Link Insert Popup ───────────────────────────────────────────
interface LinkTarget {
  /** `a:<id>` for an article, the file key for a project file. */
  key: string;
  title: string;
  project_id: number | null;
  project_name?: string;
  href: string;
  file?: boolean;
}

/** Where a popup opened at the caret goes: below it, or above (`flipTop`)
 *  when the window has no room below. */
type CaretPos = { top: number; left: number; flipTop: number };

/** Link picker, opened by /link or by typing [[ (then `initialQuery` is
 *  set and articles show before anything is typed). */
function LinkInsertPopup({
  position,
  articles,
  currentArticleId,
  currentProjectId,
  initialQuery,
  onInsert,
  onCreate,
  onClose,
}: {
  position: CaretPos;
  articles: LinkTarget[];
  currentArticleId: number;
  currentProjectId: number | null;
  initialQuery?: string;
  onInsert: (href: string, text: string) => void;
  onCreate?: (title: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState(initialQuery ?? "");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const bracket = initialQuery !== undefined;

  const isUrl = /^https?:\/\//.test(query.trim());
  const q = query.trim().toLowerCase();

  const matchedArticles = useMemo(() => {
    if (isUrl || (!q && !bracket)) return [];
    // Same project first, then titles that start with the query.
    const rank = (a: LinkTarget) =>
      (a.project_id === currentProjectId ? 0 : 2) + (a.title.toLowerCase().startsWith(q) ? 0 : 1);
    return articles
      .filter((a) => a.key !== `a:${currentArticleId}` && (!q || a.title.toLowerCase().includes(q)))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 8);
  }, [q, isUrl, bracket, articles, currentArticleId, currentProjectId]);

  const canCreate =
    !!onCreate &&
    !isUrl &&
    q !== "" &&
    !articles.some((a) => !a.file && a.title.toLowerCase() === q && a.project_id === currentProjectId);
  const optionCount = matchedArticles.length + (canCreate ? 1 : 0);

  if (useChanged(query)) setSelectedIdx(0);

  const choose = (i: number) => {
    if (i < matchedArticles.length) {
      const article = matchedArticles[i];
      onInsert(article.href, article.file ? article.title.split("/").pop()! : article.title);
    } else if (canCreate) {
      onCreate!(query.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "Enter") {
      e.preventDefault();
      // A pasted URL is its own link text.
      if (isUrl) onInsert(query.trim(), query.trim());
      else if (optionCount > 0) choose(selectedIdx);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (optionCount > 0) setSelectedIdx((i) => (i + 1) % optionCount);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (optionCount > 0) setSelectedIdx((i) => (i - 1 + optionCount) % optionCount);
    }
  };

  const optionId = (i: number) => `${listId}-${i}`;
  return (
    <Popover
      // Under the caret: `position.top` is the caret's bottom + 4.
      at={{ x: position.left, y: position.top - 4 }}
      onClose={() => onClose()}
      padding="none"
      className="w-80 overflow-hidden"
      role="dialog"
      aria-label={t.wiki_link_to_article}
    >
      <div className="px-3 pt-3 pb-2">
        <Input
          ref={inputRef}
          data-autofocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t.link_url_or_article}
          aria-label={t.wiki_link_to_article}
          role="combobox"
          aria-expanded={optionCount > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={optionCount > 0 ? optionId(selectedIdx) : undefined}
        />
      </div>
      {isUrl && (
        <div className="px-3 pb-2">
          <span className="text-xs text-muted">{t.press_enter_to_insert}</span>
        </div>
      )}
      {optionCount > 0 && (
        <div className="border-t border-[var(--color-border-divider)] py-1 max-h-64 overflow-y-auto">
          <SectionLabel as="span" className="block px-3 py-1">{t.wiki_link_to_article}</SectionLabel>
          <div role="listbox" className="px-1" id={listId} aria-label={t.wiki_link_to_article}>
            {matchedArticles.map((article, i) => (
              <MenuItem
                key={article.key}
                id={optionId(i)}
                icon={article.file ? ICONS.file : ICONS.wikiArticle}
                role="option"
                aria-selected={i === selectedIdx}
                active={i === selectedIdx}
                tabIndex={-1}
                trailing={
                  article.project_id != null && article.project_id === currentProjectId
                    ? t.wiki_this_project
                    : article.project_name
                }
                onMouseEnter={() => setSelectedIdx(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(i);
                }}
              >
                {article.title}
              </MenuItem>
            ))}
            {canCreate && (
              <MenuItem
                id={optionId(matchedArticles.length)}
                icon={ICONS.add}
                role="option"
                aria-selected={selectedIdx === matchedArticles.length}
                active={selectedIdx === matchedArticles.length}
                tabIndex={-1}
                onMouseEnter={() => setSelectedIdx(matchedArticles.length)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(matchedArticles.length);
                }}
              >
                {t.wiki_new_article_named.replace("{title}", query.trim())}
              </MenuItem>
            )}
          </div>
          <div className="px-3 pt-1 pb-0.5">
            <span className="text-xs text-muted">{t.wiki_link_open_hint}</span>
          </div>
        </div>
      )}
      {!isUrl && q && optionCount === 0 && (
        <div className="px-3 pb-2">
          <span className="text-xs text-muted">{t.no_results}</span>
        </div>
      )}
      {!q && !bracket && (
        <div className="px-3 pb-2">
          <span className="text-xs text-muted">{t.link_hint}</span>
        </div>
      )}
    </Popover>
  );
}

function SlashCommandMenu({
  position,
  filter,
  onSelect,
  onClose,
}: {
  position: CaretPos;
  filter: string;
  onSelect: (item: SlashMenuItem) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [selectedIdx, setSelectedIdx] = useState(0);

  const allCommands = useMemo(() => getSlashCommands(t), [t]);

  const filtered = useMemo(() => {
    if (!filter) return allCommands;
    const q = filter.toLowerCase();
    return allCommands.filter((cmd) => cmd.label.toLowerCase().includes(q));
  }, [filter, allCommands]);

  if (useChanged(filter)) setSelectedIdx(0);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (filtered.length === 0) { if (e.key === "Escape") onClose(); return; }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => (i + 1) % filtered.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => (i - 1 + filtered.length) % filtered.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onSelect(filtered[selectedIdx]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [selectedIdx, filtered, onSelect, onClose]);

  if (filtered.length === 0) return null;

  return (
    <Popover
      // Under the caret: `position.top` is the caret's bottom + 4.
      at={{ x: position.left, y: position.top - 4 }}
      onClose={() => onClose()}
      autoFocus={false}
      style={{ minWidth: 180 }}
      role="listbox"
      aria-label={t.wiki_commands}
    >
      {filtered.map((cmd, i) => {
        return (
          <MenuItem
            key={cmd.label}
            icon={cmd.icon}
            role="option"
            aria-selected={i === selectedIdx}
            active={i === selectedIdx}
            tabIndex={-1}
            onMouseEnter={() => setSelectedIdx(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(cmd);
            }}
          >
            {cmd.label}
          </MenuItem>
        );
      })}
    </Popover>
  );
}

// ─── Article Editor ───────────────────────────────────────────────
// Exported for testability (wikiAutosave.test.tsx exercises it directly).
export type WikiMode = "reading" | "editing";
export type SaveState = "idle" | "saving" | "saved";

export function ArticleEditor({
  articleId,
  onBack,
  onOpenArticle,
  linkFiles = [],
  mode = "editing",
  onModeChange,
  nav,
  onContentChange,
  onTitleChange,
  onSaveStateChange,
  status,
}: {
  articleId: number;
  /** Muted text in the header row, before the buttons (word count, save state). */
  status?: React.ReactNode;
  /** Called after the article is deleted (closes it). */
  onBack?: () => void;
  /** Follows an internal wiki link. */
  onOpenArticle?: (ref: WikiRef) => void;
  /** Project files the link picker offers besides articles. */
  linkFiles?: ProjectDoc[];
  /** Reading shows the article read-only and links open on a plain click. */
  mode?: WikiMode;
  onModeChange?: (mode: WikiMode) => void;
  /** Back/forward through this tab's history, and the folder for the breadcrumb. */
  nav?: { canBack: boolean; canForward: boolean; onBack: () => void; onForward: () => void; folderName?: string };
  /** The editor's HTML as it is typed, before the autosave writes it. */
  onContentChange?: (html: string) => void;
  /** The title as it is typed (an empty one reads "Untitled"), before it is saved. */
  onTitleChange?: (id: number, title: string) => void;
  /** "saving" while an edit waits for the autosave, "saved" once written. */
  onSaveStateChange?: (state: SaveState) => void;
}) {
  const t = useT();
  // The editor's callbacks are created once per article: read these live.
  const onContentChangeRef = useRef(onContentChange);
  useKeepCurrent(onContentChangeRef, onContentChange);
  const onSaveStateRef = useRef(onSaveStateChange);
  useKeepCurrent(onSaveStateRef, onSaveStateChange);
  const { data: article, refetch: refetchArticle } = useWikiArticle(articleId);
  const { data: articleTags = [] } = useWikiArticleTags(articleId);
  const { data: allTags = [] } = useAllWikiTags();
  const { data: projects = [] } = useProjects();
  const updateArticle = useUpdateWikiArticle();
  const deleteArticle = useDeleteWikiArticle();
  const setTags = useSetWikiArticleTags();

  const { data: allArticlesForLink = [] } = useWikiArticles();

  const [title, setTitle] = useState("");
  const [projectId, setProjectId] = useState<number | null>(null);
  const [slashMenu, setSlashMenu] = useState<CaretPos | null>(null);
  const [slashFilter, setSlashFilter] = useState("");
  // `bracket` is set when the picker was opened by typing [[: that text, just
  // before the caret, is replaced by the link.
  const [linkPopup, setLinkPopup] = useState<{
    top: number;
    left: number;
    flipTop: number;
    bracket?: string;
    query?: string;
  } | null>(null);
  const createArticle = useCreateWikiArticle();
  const reading = mode === "reading";

  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The article whose typed text isn't stored yet: its id, because that text
  // must never be written to another article the editor moved to.
  const unsavedRef = useRef<number | null>(null);
  // The stored text the editor's own started from.
  const baseRef = useRef("");
  // Saves and changes from outside take turns.
  const turnRef = useRef<Promise<unknown>>(Promise.resolve());

  const articleIdRef = useRef(articleId);
  useEffect(() => { articleIdRef.current = articleId; }, [articleId]);

  // The title the input last took from the article. While the input differs
  // from it, the title is being typed and a refetch must not overwrite it.
  const [syncedTitle, setSyncedTitle] = useState("");
  const openedArticle = useChangedOrMount(article?.id);
  const articleTitleChanged = useChanged(article?.title);
  const articleProjectChanged = useChanged(article?.project_id);
  if (article && openedArticle) {
    setTitle(article.title);
    setSyncedTitle(article.title);
    setProjectId(article.project_id);
  } else if (article) {
    // Renamed elsewhere, or our own save landing: follow it unless typing.
    if (articleTitleChanged && (title === syncedTitle || title === article.title)) {
      setTitle(article.title);
      setSyncedTitle(article.title);
    }
    if (articleProjectChanged) setProjectId(article.project_id);
  }

  const onTitleChangeRef = useRef(onTitleChange);
  useKeepCurrent(onTitleChangeRef, onTitleChange);
  const loadedId = article?.id;
  useEffect(() => {
    if (loadedId !== undefined) onTitleChangeRef.current?.(loadedId, title || t.untitled);
  }, [loadedId, title, t.untitled]);

  // Live values for the saves below, which run from timers and on quit.
  const titleRef = useRef(title);
  useKeepCurrent(titleRef, title);
  const savedTitleRef = useRef(article?.title);
  useKeepCurrent(savedTitleRef, article?.title);
  const untitledRef = useRef(t.untitled);
  useKeepCurrent(untitledRef, t.untitled);
  const updateRef = useRef(updateArticle);
  useKeepCurrent(updateRef, updateArticle);

  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  // The article was changed outside this editor (an agent, a decision recorded
  // in Needs you): that text comes in, and what was typed here since stays.
  const takeIn = useCallback((stored: string, typed: boolean): string => {
    const html = takeInStored(editorRef.current!, baseRef.current, stored);
    baseRef.current = stored;
    setSlashMenu(null); // it points at a place in the text as it was
    onContentChangeRef.current?.(html);
    if (typed) {
      const name = titleRef.current || untitledRef.current;
      notify.info(getLabels().wiki_changed_elsewhere.replace("{title}", name));
    }
    return html;
  }, []);

  // The one save path: stores what was typed and isn't stored yet, the text
  // and the title together, so saving one can never undo the other. Runs from
  // the autosave, on title blur, on unmount, when the window is hidden, and
  // before the app quits or opens another database. False when it could not be
  // written: it stays unsaved, and the next call tries again.
  const flushSave = useCallback((): Promise<boolean> => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = null;
    const id = articleIdRef.current;
    const saving = turnRef.current.then(async () => {
      // The title and the text belong to the article open now.
      if (articleIdRef.current !== id) return true;
      const withText = unsavedRef.current === id;
      if (withText) unsavedRef.current = null;
      try {
        const data: { title?: string; content?: string } = {};
        const name = titleRef.current || untitledRef.current;
        if (savedTitleRef.current !== undefined && name !== savedTitleRef.current) data.title = name;
        if (withText) data.content = editorHtml(editorRef.current!);
        if (data.title === undefined && data.content === undefined) return true;
        let told = false;
        const stored = await updateRef.current.mutateAsync({
          id,
          data,
          edit: {
            base: baseRef.current,
            redo: (now) => {
              const html = takeIn(now, !told);
              told = true;
              return html;
            },
          },
        });
        if (stored !== undefined) {
          baseRef.current = stored;
          // Not if more was typed meanwhile: that waits for the next save.
          if (unsavedRef.current === null) onSaveStateRef.current?.("saved");
        }
        return true;
      } catch {
        // The mutation's own error toast (error_save_article) says it.
        if (withText) {
          unsavedRef.current = id;
          onSaveStateRef.current?.("idle");
        }
        return false;
      }
    });
    turnRef.current = saving;
    return saving;
  }, [takeIn]);

  const debouncedSave = useCallback(() => {
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    unsavedRef.current = articleId;
    onSaveStateRef.current?.("saving");
    saveTimeoutRef.current = setTimeout(() => void flushSave(), 2000);
  }, [articleId, flushSave]);

  const editor = useEditor(
    {
      extensions: [
        // StarterKit v3 ships its own Link: switched off so the one below,
        // with the URL allowlist, is the only one.
        StarterKit.configure({ link: false }),
        Placeholder.configure({
          placeholder: t.start_writing,
        }),
        Link.configure({
          openOnClick: false,
          // Defense-in-depth on top of tiptap's own validation: only web
          // URLs and internal /wiki links may be stored in article content.
          isAllowedUri: (url) => isAllowedWikiLink(url),
        }),
      ],
      content: article?.content ?? "",
      editable: mode === "editing",
      // `content` as it is when the editor is made: later ones come in below.
      onBeforeCreate: ({ editor: ed }) => {
        baseRef.current = ed.options.content as string;
      },
      onUpdate: ({ editor: ed, transaction }) => {
        // Only a change to the text saves: Tiptap also sends "update" for
        // things like setEditable, and opening an article must not save it.
        if (!transaction.docChanged) return;
        debouncedSave();
        onContentChangeRef.current?.(ed.getHTML());

        // Slash command detection: a "/" at the start of the line or after a
        // space, so "km/h" or "and/or" never open the menu.
        const { state } = ed;
        const { from } = state.selection;
        // Get text from start of current line to cursor
        const $pos = state.doc.resolve(from);
        const lineStart = $pos.start();
        const textInLine = state.doc.textBetween(lineStart, from, "\0");
        // "[[" opens the link picker; what follows becomes its search.
        const bracketMatch = textInLine.match(/\[\[([^[\]\0]*)$/);
        if (bracketMatch) {
          const coords = ed.view.coordsAtPos(from - bracketMatch[0].length);
          setSlashMenu(null);
          setSlashFilter("");
          setLinkPopup({ top: coords.bottom + 4, left: coords.left, flipTop: coords.top, bracket: bracketMatch[0], query: bracketMatch[1] });
          return;
        }
        const slashQuery = slashCommandQuery(textInLine);
        if (slashQuery !== null) {
          const coords = ed.view.coordsAtPos(from - slashQuery.length - 1);
          setSlashMenu({ top: coords.bottom + 4, left: coords.left, flipTop: coords.top });
          setSlashFilter(slashQuery);
        } else {
          setSlashMenu(null);
          setSlashFilter("");
        }
      },
    },
    [article?.id]
  );

  useEffect(() => {
    // false: switching mode is not an edit (Tiptap would emit an update).
    editor?.setEditable(mode === "editing", false);
  }, [editor, mode]);

  const handleTitleBlur = useCallback(() => {
    // An empty title is saved (and shown) as "Untitled".
    if (!title) setTitle(t.untitled);
    void flushSave();
  }, [title, flushSave, t.untitled]);

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        editor?.commands.focus();
      }
    },
    [editor]
  );

  const handleTagsChange = useCallback(
    (tags: string[]) => setTags.mutate({ articleId, tags }),
    [articleId, setTags]
  );

  const handleProjectChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const val = e.target.value;
      const pid = val ? Number(val) : null;
      setProjectId(pid);
      updateArticle.mutate({ id: articleId, data: { project_id: pid } });
    },
    [articleId, updateArticle]
  );

  // No question: Undo brings the article back (with its content and tags).
  // Go back only once the delete is done: leaving first unmounts this view,
  // and TanStack Query then drops the callback that shows the Undo toast.
  const handleDeleteArticle = useCallback(() => {
    deleteWithUndo(deleteArticle, articleId, t.article_deleted, onBack);
  }, [articleId, deleteArticle, onBack, t.article_deleted]);

  // The flushes above read the editor from this ref (declared next to them).
  useLayoutEffect(() => {
    editorRef.current = editor;
  });

  // The stored text changed, by our own save or from outside. Read again when
  // its turn comes: a save of ours may have stored a newer text since.
  const storedText = article?.content;
  useEffect(() => {
    if (storedText === undefined || storedText === baseRef.current) return;
    turnRef.current = turnRef.current
      .then(async () => {
        const { data, isSuccess } = await refetchArticle();
        if (isSuccess && data && data.content !== baseRef.current) takeIn(data.content, unsavedRef.current !== null);
      })
      .catch((e) => logError("Wiki: could not take in a change made outside the editor", e));
  }, [storedText, refetchArticle, takeIn]);

  // Write what is pending on unmount, when the window is hidden and before
  // the app quits or opens another database (see lib/quitFlush), which also
  // wait for the last save of an article just left. flushSave reads live values via refs.
  useEffect(() => {
    const unregister = registerFlush(() => flushSave());
    return () => void flushSave().finally(unregister);
  }, [flushSave]);

  const handleSlashSelect = useCallback(
    (item: SlashMenuItem) => {
      if (!editor) return;

      // Delete the "/command" text
      const deleteLen = 1 + slashFilter.length;
      editor.chain().focus().deleteRange({
        from: editor.state.selection.from - deleteLen,
        to: editor.state.selection.from,
      }).run();

      // Close slash menu first
      setSlashMenu(null);
      setSlashFilter("");

      if (item.special === "link") {
        // Show link popup after a tick (let editor settle after deleteRange)
        setTimeout(() => {
          const coords = editor.view.coordsAtPos(editor.state.selection.from);
          setLinkPopup({ top: coords.bottom + 4, left: coords.left, flipTop: coords.top });
        }, 0);
        return;
      }

      item.action(editor);
    },
    [editor, slashFilter]
  );

  const handleLinkInsert = useCallback(
    (href: string, text: string) => {
      if (!editor) return;
      const { from, to } = editor.state.selection;
      const bracket = linkPopup?.bracket ?? "";
      const start = Math.max(0, from - bracket.length);
      // Not if an agent rewrote that line meanwhile: then the link goes in at the caret.
      if (bracket && editor.state.doc.textBetween(start, from) === bracket) {
        // Replace the typed "[[query" with the link, then stop the link
        // mark so the next characters are plain text.
        editor
          .chain()
          .focus()
          .deleteRange({ from: start, to: from })
          .insertContent({ type: "text", text, marks: [{ type: "link", attrs: { href } }] })
          .unsetMark("link")
          .run();
        setLinkPopup(null);
        return;
      }
      if (from === to) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'text',
            text: text,
            marks: [{ type: 'link', attrs: { href } }],
          })
          .run();
      } else {
        editor.chain().focus().setLink({ href }).run();
      }
      setLinkPopup(null);
    },
    [editor, linkPopup]
  );

  // A link to an article that doesn't exist yet: create it beside this one.
  const handleLinkCreate = useCallback(
    (newTitle: string) => {
      createArticle.mutate(
        { title: newTitle, folder_id: article?.folder_id ?? null, project_id: article?.project_id ?? null },
        {
          onSuccess: (newId: number) => handleLinkInsert(`/wiki?article=${newId}`, newTitle),
        }
      );
    },
    [createArticle, article?.folder_id, article?.project_id, handleLinkInsert]
  );

  const closeLinkPopup = useCallback(() => {
    const fromBracket = linkPopup?.bracket !== undefined;
    setLinkPopup(null);
    if (fromBracket) editor?.commands.focus();
  }, [linkPopup, editor]);

  // While editing, a plain click places the cursor so the link text stays
  // editable, and Cmd/Ctrl-click follows the link. While reading, any click
  // follows it.
  const handleEditorClick = useCallback(
    (e: React.MouseEvent) => {
      const anchor = (e.target as HTMLElement).closest("a");
      if (!anchor) return;
      // Never let the webview itself navigate to a stored href.
      e.preventDefault();
      const modifier = e.metaKey || e.ctrlKey;
      if (!reading && !modifier) return;
      const href = anchor.getAttribute("href") ?? "";
      const fileKey = parseWikiFileKey(href);
      if (fileKey) {
        onOpenArticle?.(fileKey);
        return;
      }
      const targetId = parseWikiArticleId(href);
      if (targetId !== null) {
        if (targetId !== articleId) onOpenArticle?.(targetId);
        return;
      }
      if (/^https?:\/\//i.test(href)) {
        openExternal(href).catch((err) => {
          notify.error(t.failed_to_open_url, err);
        });
      }
    },
    [articleId, onOpenArticle, reading, t.failed_to_open_url]
  );

  if (!article) return null;


  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* One header row: history, breadcrumb, word count and save state, mode, more */}
      <div className={WIKI_HEADER_ROW}>
        {nav && (
          <>
            <IconButton icon={ICONS.prev} label={t.wiki_back} onClick={nav.onBack} disabled={!nav.canBack} />
            <IconButton icon={ICONS.next} label={t.wiki_forward} onClick={nav.onForward} disabled={!nav.canForward} />
          </>
        )}
        <div className="flex-1 min-w-0 ml-1 truncate">
          {[nav?.folderName, article.project_name].filter(Boolean).map((part, i) => (
            <span key={i}>
              {part} <span className="opacity-50">/</span>{" "}
            </span>
          ))}
          <span className="text-[var(--color-text)]">{title || t.untitled}</span>
        </div>
        {status != null && <span className="shrink-0 mr-2">{status}</span>}
        <div className="flex items-center gap-2 shrink-0">
          {onModeChange && (
            <Button
              variant="outline"
              icon={reading ? ICONS.edit : ICONS.preview}
              onClick={() => onModeChange(reading ? "editing" : "reading")}
            >
              {reading ? t.edit : t.wiki_read}
            </Button>
          )}
          {/* Delete sits behind the more menu, apart from the mode toggle, so a missed click can't delete. */}
          <Dropdown
            align="end"
            trigger={<IconButton icon={ICONS.more} label={t.more_actions} />}
            items={[{ label: t.delete, icon: ICONS.delete, danger: true, onSelect: handleDeleteArticle }]}
          />
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto py-6"
        onScroll={() => {
          // The menus sit at the caret: they'd float off the text it scrolls.
          if (slashMenu) {
            setSlashMenu(null);
            setSlashFilter("");
          }
          if (linkPopup) closeLinkPopup();
        }}
      >
        <div className={FORM_WIDTH}>
          {/* Title: level-1 size under the page's "Wiki" h1, editable in place */}
          <h2 className={`${HEADING_1} mb-3`}>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleTitleBlur}
              onKeyDown={handleTitleKeyDown}
              readOnly={reading}
              placeholder={t.untitled}
              aria-label={t.wiki_article_title}
              className={`w-full ${HEADING_1} block bg-transparent border-none rounded-md focus-accent text-[var(--color-text)] placeholder:text-muted`}
            />
          </h2>

          {/* Metadata row */}
          <div className="flex items-center gap-3 mb-6 flex-wrap">
            <TagInput
              value={articleTags}
              onChange={handleTagsChange}
              suggestions={allTags}
              lowercase
              readOnly={reading}
              variant="bare"
              width="sm"
            />

            {reading ? (
              article.project_name && (
                <Badge variant="accent">{article.project_name}</Badge>
              )
            ) : (
              <>
                <div className="h-4 w-px bg-[var(--color-border-divider)]" />
                <Select
                  value={projectId?.toString() ?? ""}
                  aria-label={t.project}
                  onChange={handleProjectChange}
                  fullWidth={false}
                  className="text-xs w-48"
                >
                  <option value="">{t.no_project}</option>
                  {projects.map((p: { id: number; name: string }) => (
                    <option key={p.id} value={p.id.toString()}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>

          {/* Tiptap editor */}
          <div className={`tiptap-editor relative ${reading ? "is-reading" : ""}`} onClick={handleEditorClick}>
            <EditorContent editor={editor} />
            {slashMenu && (
              <SlashCommandMenu
                position={slashMenu}
                filter={slashFilter}
                onSelect={handleSlashSelect}
                onClose={() => { setSlashMenu(null); setSlashFilter(""); }}
              />
            )}
            {linkPopup && (
              <LinkInsertPopup
                position={linkPopup}
                articles={[
                  ...allArticlesForLink.map((a) => ({
                    key: `a:${a.id}`,
                    title: a.title,
                    project_id: a.project_id,
                    project_name: a.project_name,
                    href: `/wiki?article=${a.id}`,
                  })),
                  ...linkFiles.map((d) => ({
                    key: d.key,
                    title: d.rel,
                    project_id: d.projectId,
                    project_name: d.projectName,
                    href: wikiFileHref(d.projectId, d.rel),
                    file: true,
                  })),
                ]}
                currentArticleId={articleId}
                currentProjectId={article.project_id}
                initialQuery={linkPopup.bracket !== undefined ? linkPopup.query ?? "" : undefined}
                onInsert={handleLinkInsert}
                onCreate={handleLinkCreate}
                onClose={closeLinkPopup}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable: the layout just won't be remembered.
  }
}

// ─── Main WikiPage ────────────────────────────────────────────────
/** Below this width the side panel opens over the editor instead of beside
 *  it, so the editor never shrinks to a sliver (window minimum is 900px). */
const SIDE_PANEL_INLINE_MIN = 1000;

/** After a while of loading, what may hold a project's files back: macOS asks once per folder,
 *  and the files come only after the answer. */
function FilesWaitHint() {
  const t = useT();
  const [show, setShow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShow(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="text-xs text-muted">
      {show && t.wiki_files_waiting}
    </p>
  );
}

export function WikiPage() {
  const t = useT();
  const tabsKey = useOrgStore((s) => s.orgKey("wikiTabs"));

  const { data: allArticles = [], isSuccess: articlesLoaded } = useWikiArticles();
  const { data: folders = [] } = useWikiFolders();
  const { data: projects = [] } = useProjects();
  const { docs, loading: docsLoading } = useProjectDocs(projects);
  const docsByKey = useMemo(() => new Map(docs.map((d) => [d.key, d])), [docs]);
  const createArticle = useCreateWikiArticle();
  const deleteArticle = useDeleteWikiArticle();
  const updateArticle = useUpdateWikiArticle();

  // One article view (with its back/forward history) and the graph: no tab strip.
  const [tabsState, setTabsState] = useState<TabsState>(() => singleView(readStored(tabsKey, EMPTY_TABS)));
  const [mode, setModeState] = useState<WikiMode>(() => readStored<WikiMode>("wikiMode", "reading"));
  const [explorerOpen, setExplorerOpen] = useState(() => readStored("wikiExplorerOpen", true));
  const [sideOpen, setSideOpen] = useState(() => readStored("wikiSidePanelOpen", true));
  // Narrow window: the side panel floats over the editor, closed by default.
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [sideOverlayOpen, setSideOverlayOpen] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  // The open article's HTML as typed, so the outline and word count don't
  // wait for the 2s autosave.
  const [live, setLive] = useState<{ id: number; html: string } | null>(null);
  // Its title as typed, for the list beside it.
  const [liveTitle, setLiveTitle] = useState<{ id: number; title: string } | null>(null);
  const handleTitleChange = useCallback((id: number, title: string) => setLiveTitle({ id, title }), []);
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The graph's zoom and pan, kept while the page is open.
  const graphViewRef = useRef<GraphBox | null>(null);

  useEffect(() => writeStored(tabsKey, tabsState), [tabsKey, tabsState]);
  const setMode = useCallback((m: WikiMode) => {
    setModeState(m);
    writeStored("wikiMode", m);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      if (w) setNarrow(w < SIDE_PANEL_INLINE_MIN);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const byId = useMemo(() => new Map(allArticles.map((a) => [a.id, a])), [allArticles]);
  const index = useMemo(() => buildLinkIndex(allArticles), [allArticles]);
  const colors = useMemo(
    () => projectColors([...allArticles.map((a) => a.project_id), ...docs.map((d) => d.projectId)]),
    [allArticles, docs]
  );
  const folderNames = useMemo(() => new Map(folders.map((f: WikiFolder) => [f.id, f.name])), [folders]);

  // allArticles is a fresh [] on each render until loaded: compare it only once loaded.
  if (useChangedOrMount(articlesLoaded ? allArticles : null) && articlesLoaded) {
    setTabsState((s) => pruneTabs(s, new Set(allArticles.map((a) => a.id))));
  }

  const activeTab = tabsState.tabs.find((tab) => tab.key === tabsState.active);
  const activeId = tabArticleId(activeTab);
  const activeArticle = activeId != null ? byId.get(activeId) : undefined;
  const activeRef = tabRef(activeTab);
  const activeFileKey = typeof activeRef === "string" ? activeRef : null;
  const activeDoc = activeFileKey ? docsByKey.get(activeFileKey) : undefined;
  const activeHtml = activeId != null && live?.id === activeId ? live.html : activeArticle?.content ?? "";
  // The graph's "current only" view centres on what you had open last.
  const [lastRef, setLastRef] = useState<WikiRef | null>(null);
  if (useChangedOrMount(activeRef) && activeRef != null) setLastRef(activeRef);
  if (useChanged(activeId)) setSaveState("idle");

  const handleContentChange = useCallback(
    (html: string) => {
      if (activeId == null) return;
      const id = activeId;
      if (liveTimer.current) clearTimeout(liveTimer.current);
      liveTimer.current = setTimeout(() => setLive({ id, html }), 250);
    },
    [activeId]
  );
  useEffect(() => () => {
    if (liveTimer.current) clearTimeout(liveTimer.current);
  }, []);

  const openArticle = useCallback(
    (id: number) => {
      if (!byId.has(id)) {
        notify.error(t.wiki_article_not_found);
        return;
      }
      setTabsState((s) => openInView(s, id));
    },
    [byId, t.wiki_article_not_found]
  );

  /** Opens an article (by id) or a project file (by key). */
  const openRef = useCallback(
    (ref: WikiRef) => {
      if (typeof ref === "number") openArticle(ref);
      else setTabsState((s) => openInView(s, ref));
    },
    [openArticle]
  );

  const openGraph = useCallback(() => {
    setTabsState((s) =>
      s.tabs.some((tab) => tab.kind === "graph")
        ? { ...s, active: "graph" }
        : { tabs: [...s.tabs, { key: "graph", kind: "graph" }], active: "graph" }
    );
  }, []);
  const graphActive = activeTab?.kind === "graph";
  const toggleGraph = () => (graphActive ? setTabsState(leaveGraph) : openGraph());

  const moveHistory = useCallback((step: number) => {
    setTabsState((s) => ({
      ...s,
      tabs: s.tabs.map((tab) =>
        tab.key === s.active && tab.kind === "article"
          ? { ...tab, pos: Math.min(tab.history.length - 1, Math.max(0, tab.pos + step)) }
          : tab
      ),
    }));
  }, []);

  // Keyboard: Cmd+[ / Cmd+] go back and forward in the article's history.
  // (Cmd+W and Ctrl+Tab stay with the app's own tabs.)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (e.code !== "BracketLeft" && e.code !== "BracketRight") return;
      e.preventDefault();
      moveHistory(e.code === "BracketLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [moveHistory]);

  // Open the article named in the address (`/wiki?article=42`), e.g. from a
  // project page. The param is consumed so the open article stays driven by
  // in-page state, and the same link can be followed again later.
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedArticle = searchParams.get("article");
  const requestedId =
    requestedArticle !== null && articlesLoaded ? parseWikiArticleId(`/wiki?article=${requestedArticle}`) : null;
  if (useChangedOrMount(requestedArticle, articlesLoaded) && requestedId !== null && byId.has(requestedId)) {
    setTabsState((s) => openInView(s, requestedId));
  }
  useEffect(() => {
    if (requestedArticle === null || !articlesLoaded) return;
    if (requestedId !== null && !byId.has(requestedId)) notify.error(t.wiki_article_not_found);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("article");
        return next;
      },
      { replace: true }
    );
  }, [requestedArticle, articlesLoaded, requestedId, byId, t.wiki_article_not_found, setSearchParams]);

  const handleNewArticle = useCallback(
    (projectId: number | null) => {
      createArticle.mutate(
        { title: t.untitled, folder_id: null, project_id: projectId },
        {
          onSuccess: (newId: number) => {
            setMode("editing");
            setTabsState((s) => openInView(s, newId));
          },
        }
      );
    },
    [createArticle, t.untitled, setMode]
  );
  // Cmd+N and the palette's New article create one (lib/newEntity.ts).
  useNewItem("/wiki", () => { if (!createArticle.isPending) handleNewArticle(null); });

  const handleDeleteArticle = useCallback(
    (id: number) => deleteWithUndo(deleteArticle, id, t.article_deleted),
    [deleteArticle, t.article_deleted]
  );

  // Rewrites another article: say so, and offer to put it back.
  const handleLinkIt = useCallback(
    (sourceId: number) => {
      const source = byId.get(sourceId);
      if (!source || !activeArticle) return;
      let before = source.content;
      const link = (text: string) => {
        before = text;
        return linkFirstMention(text, activeArticle.title, activeArticle.id) ?? text;
      };
      const html = link(before);
      if (html === before) return;
      updateArticle.mutate(
        { id: sourceId, data: { content: html }, edit: { base: before, redo: link } },
        {
          onSuccess: (linked = html) => {
            if (linked === before) return; // the mention is gone meanwhile
            undoable(t.wiki_linked_in.replace("{title}", source.title), async () => {
              const redo = () => { throw new Error("The article changed after the link was added."); };
              await updateArticle.mutateAsync({ id: sourceId, data: { content: before }, edit: { base: linked, redo } });
            });
          },
        }
      );
    },
    [byId, activeArticle, updateArticle, t.wiki_linked_in]
  );

  const scrollToHeading = useCallback((headingIndex: number) => {
    const headings = document.querySelectorAll(
      ".tiptap-editor .ProseMirror h1, .tiptap-editor .ProseMirror h2, .tiptap-editor .ProseMirror h3"
    );
    headings[headingIndex]?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }, []);

  const toggleExplorer = () =>
    setExplorerOpen((o: boolean) => {
      writeStored("wikiExplorerOpen", !o);
      return !o;
    });
  const sideVisible = narrow ? sideOverlayOpen : sideOpen;
  const toggleSide = () => {
    if (narrow) {
      setSideOverlayOpen((o) => !o);
      return;
    }
    setSideOpen((o: boolean) => {
      writeStored("wikiSidePanelOpen", !o);
      return !o;
    });
  };
  const hasSidePanel = !!(activeArticle || activeDoc);

  const sidePanel =
    activeArticle && activeTab?.kind === "article" ? (
      <WikiSidePanel
        article={activeArticle}
        articles={allArticles}
        content={activeHtml}
        index={index}
        colors={colors}
        onOpen={openArticle}
        onLinkIt={handleLinkIt}
        onOutline={scrollToHeading}
        docs={docs}
        onOpenFile={openRef}
      />
    ) : activeDoc ? (
      <DocSidePanel
        doc={activeDoc}
        docs={docs}
        articles={allArticles}
        index={index}
        colors={colors}
        onOpen={openArticle}
        onOpenFile={openRef}
        onOutline={scrollToHeading}
      />
    ) : null;

  const skeleton = (hint?: ReactNode) => (
    <div className="flex-1 py-6">
      <div className={`${FORM_WIDTH} space-y-3`}>
        <Skeleton width="50%" height={20} rounded="md" />
        <Skeleton width="90%" height={14} rounded="md" />
        <Skeleton width="80%" height={14} rounded="md" />
        {hint}
      </div>
    </div>
  );

  const closeActive = () => setTabsState((s) => (s.active ? closeView(s, s.active) : s));
  const historyNav =
    activeTab?.kind === "article"
      ? {
          canBack: activeTab.pos > 0,
          canForward: activeTab.pos < activeTab.history.length - 1,
          onBack: () => moveHistory(-1),
          onForward: () => moveHistory(1),
        }
      : null;

  // A flat page like Invoices: the PageHeader on the canvas, then three columns
  // (explorer, article, links) split by hairlines, no cards, no tab strip.
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <PageHeader title={t.wiki}>
        <IconButton icon={PanelLeft} label={t.wiki_explorer} aria-pressed={explorerOpen} onClick={toggleExplorer} />
        {/* Always there (greyed when nothing open has a side panel), so the header doesn't shift. */}
        <IconButton
          icon={PanelRight}
          label={t.wiki_side_panel}
          aria-pressed={hasSidePanel && sideVisible}
          disabled={!hasSidePanel}
          onClick={toggleSide}
        />
        <Button variant="secondary" icon={ICONS.graph} aria-pressed={graphActive} onClick={toggleGraph}>
          {t.wiki_graph}
        </Button>
        <Button icon={ICONS.add} onClick={() => handleNewArticle(null)} disabled={createArticle.isPending}>
          {t.new_article}
        </Button>
      </PageHeader>

      <div ref={rootRef} className="relative flex flex-1 min-h-0 gap-8">
        {explorerOpen && (
          <WikiExplorer
            articles={allArticles}
            docs={docs}
            activeRef={activeRef}
            openTitle={activeArticle && liveTitle?.id === activeId ? liveTitle.title : undefined}
            colors={colors}
            creating={createArticle.isPending}
            onOpen={openRef}
            onNewArticle={handleNewArticle}
            onDeleteArticle={handleDeleteArticle}
          />
        )}

        <section
          aria-label={graphActive ? t.wiki_graph : activeArticle?.title ?? activeDoc?.rel ?? t.wiki}
          className={`flex-1 min-w-0 min-h-0 flex flex-col ${explorerOpen ? "border-l border-[var(--color-border-divider)] pl-8" : ""}`}
        >
          {graphActive ? (
            <WikiGraph
              articles={allArticles}
              folders={folders}
              index={index}
              colors={colors}
              docs={docs}
              activeRef={lastRef}
              onOpen={openRef}
              savedView={graphViewRef}
              onViewChange={(v) => {
                graphViewRef.current = v;
              }}
            />
          ) : historyNav && activeFileKey ? (
            activeDoc ? (
              <DocView key={activeDoc.key} doc={activeDoc} onOpenRef={openRef} nav={historyNav} />
            ) : docsLoading ? (
              skeleton(<FilesWaitHint />)
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <EmptyState
                  message={t.wiki_file_unreadable}
                  icon={ICONS.file}
                  action={
                    <Button variant="secondary" icon={ICONS.close} onClick={closeActive}>
                      {t.close}
                    </Button>
                  }
                />
              </div>
            )
          ) : historyNav && activeId != null && activeArticle ? (
            // Keyed so moving between articles remounts the editor: the unmount
            // flush then saves typing still inside the 2s autosave window.
            <ArticleEditor
              key={activeId}
              articleId={activeId}
              onBack={closeActive}
              onOpenArticle={openRef}
              linkFiles={docs}
              mode={mode}
              onModeChange={setMode}
              onContentChange={handleContentChange}
              onTitleChange={handleTitleChange}
              onSaveStateChange={setSaveState}
              status={
                <>
                  {t.wiki_words.replace("{n}", String(wordCount(activeHtml)))}
                  {saveState !== "idle" && (
                    <span aria-live="polite">
                      {" · "}
                      {saveState === "saving" ? t.wiki_saving : t.wiki_saved}
                    </span>
                  )}
                </>
              }
              nav={{
                ...historyNav,
                // Articles without a project show the group they sit in (e.g. User Guide).
                folderName:
                  activeArticle.project_id == null && activeArticle.folder_id != null
                    ? folderNames.get(activeArticle.folder_id)
                    : undefined,
              }}
            />
          ) : !articlesLoaded ? (
            activeTab ? skeleton() : <div className="flex-1" />
          ) : (
            <div className="flex-1 flex items-center justify-center">
              {allArticles.length === 0 ? (
                <EmptyState
                  message={t.no_articles_yet}
                  hint={t.first_run_wiki}
                  icon={ICONS.wikiArticle}
                  action={
                    <Button icon={ICONS.add} onClick={() => handleNewArticle(null)} disabled={createArticle.isPending}>
                      {t.new_article}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  message={t.wiki_nothing_open}
                  icon={ICONS.wikiArticle}
                  action={
                    <Button variant="secondary" icon={ICONS.graph} onClick={openGraph}>
                      {t.wiki_open_graph}
                    </Button>
                  }
                />
              )}
            </div>
          )}
        </section>

        {sideVisible && sidePanel && !graphActive && (
          narrow ? (
            <div className="absolute inset-y-0 right-0 z-20 flex bg-[var(--color-bg)] shadow-menu pr-4">
              {sidePanel}
            </div>
          ) : (
            sidePanel
          )
        )}
      </div>
    </div>
  );
}
