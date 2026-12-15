// The note editor. The document is the note's file text — blocks separated by
// ∞∞∞ lines, todo lines with their prefix, pictures as their path — and
// CodeMirror draws that text as the note (see ./widgets.ts) and moves one
// selection over it. Nothing here renders a line: the caret is the editor's own
// selection, so a line is never an element of its own that could lose it.
import { EditorSelection, EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, placeholder, type DecorationSet } from "@codemirror/view";
import { history } from "@codemirror/commands";
import { absolute, imageURL } from "../paths";
import { formatAccel } from "../shortcuts";
import { clearPicture, picturesKept } from "./commands";
import { noteKeymap } from "./keymap";
import { blocks, isSeparator, lineKind, picturePath, tailOf, tailed } from "./model";
import { blockView, foldSpring, longTokens, noteView, openBlocks, pictureSource, setFilter, setFoldLimit, type BlockFilter } from "./widgets";

export type FindOptions = { caseSensitive: boolean; back: boolean };
export type FindResult = { total: number; index: number };

export type NoteEditor = {
  focus: () => void;
  /** The note as its text file: the blocks, separated by ∞∞∞ lines. */
  text: () => string;
  /**
   * find selects the next line of the note holding query and returns which of
   * the note's matches that was. A step reads from the match the last call
   * left, a new query from that same match or from the top of the note.
   */
  find: (query: string, options: FindOptions) => FindResult;
  /**
   * reveal selects the match a search of every note found on a line of this
   * note's file, so that the caret lands where the search's result points.
   */
  reveal: (line: number, query: string, options: { caseSensitive: boolean }) => void;
  /** clearFind drops the place a search left, so the next one starts afresh. */
  clearFind: () => void;
  /** selectionText is the text the caret holds selected, or the empty string. */
  selectionText: () => string;
  /** position is where the caret is, as an offset into the note's text. */
  position: () => number;
  /** setFoldLimit changes how many lines of a folded block stay in view: the
   * marks in the note stay as they are, and the blocks fold or open to fit. */
  setFoldLimit: (limit: number) => void;
  /** setFilter asks for every block, or only the ones not finished. */
  setFilter: (filter: BlockFilter) => void;
  destroy: () => void;
};

export type EditorOptions = {
  doc: string;
  /** at is where the caret goes: the place it stood when the note was last
   * written, so that opening a long note comes back to it rather than to the
   * top. */
  at: number;
  /** foldLimit is how many lines of a folded block the note keeps in view when
   * it opens. */
  foldLimit: number;
  imagesDir: string;
  onChange: () => void;
  /** A short word in the title bar, so that what the keyboard did is visible. */
  onStatus?: (text: string) => void;
  /** Stores a pasted picture and returns its path, or null to insert nothing. */
  onImage: (file: File) => Promise<string | null>;
  /** binding is the accelerator the settings hold for an action, read on the
   * key press: the shortcut list changes while the editor stays. */
  binding: (action: string) => string;
};

/** hintText is what an empty note shows, on one line: where to type, and the key
 * that says a note is made of blocks. The rest of the keys live in the settings,
 * where they can be read again; this line disappears at the first keystroke. */
function hintText(binding: EditorOptions["binding"]) {
  const block = formatAccel(binding("addBlockBelow"));
  return block ? `Type here · ${block} new block` : "Type here";
}

/** theMatch is the word a search stopped on, drawn over the text. */
const setMatch = StateEffect.define<{ from: number; to: number } | null>();

/** trailingBlock keeps the note ending in an empty block. A change that leaves
 * text as the last block is followed by the separator the note needs, in the
 * same transaction: the tail is written as the rest of the text is, the caret
 * never has to be placed in a block that is drawn but not written, and an undo
 * takes the tail away with the keystroke that called for it. */
const trailingBlock = EditorState.transactionFilter.of((transaction) => {
  if (!transaction.docChanged) return transaction;
  const insert = tailOf(transaction.newDoc);
  if (insert === "") return transaction;
  // The transaction comes first, and the tail is placed in the document it
  // leaves: a sequential spec measures its change in that document rather than
  // in the one the transaction started from. The tail opens with the break that
  // ends the note's last line, so a caret standing in that line stays on it and
  // the block the tail writes lands below.
  return [transaction, { changes: { from: transaction.newDoc.length, insert }, sequential: true }];
});

const matchField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(mark, transaction) {
    let next = mark.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setMatch)) continue;
      next = effect.value
        ? Decoration.set([Decoration.mark({ class: "cm-find-match" }).range(effect.value.from, effect.value.to)])
        : Decoration.none;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** matchesIn returns where needle starts in text, in document offsets. */
function matchesIn(text: string, needle: string, caseSensitive: boolean): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  if (needle === "") return found;
  const hay = caseSensitive ? text : text.toLowerCase();
  const wanted = caseSensitive ? needle : needle.toLowerCase();
  for (let at = hay.indexOf(wanted); at >= 0; at = hay.indexOf(wanted, at + wanted.length)) {
    found.push({ from: at, to: at + wanted.length });
  }
  return found;
}

/** visibleMatchesIn returns where needle starts in visible note text, skipping
 * separators, picture paths, todo prefixes, and blocks hidden by the filter. */
function visibleMatchesIn(state: EditorState, needle: string, caseSensitive: boolean): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  if (needle === "") return found;
  const wanted = caseSensitive ? needle : needle.toLowerCase();
  const { doc } = state;
  const filter = state.field(blockView).filter;
  for (const block of blocks(doc)) {
    if (block.done && filter === "unfinished") continue;
    const first = doc.lineAt(block.from).number;
    const last = doc.lineAt(block.to).number;
    for (let number = first; number <= last; number++) {
      const line = doc.line(number);
      const kind = lineKind(line.text);
      if (kind.kind === "separator" || kind.kind === "picture") continue;
      const offset = kind.kind === "todo" ? kind.prefix : 0;
      const visible = offset > 0 ? line.text.slice(offset) : line.text;
      const hay = caseSensitive ? visible : visible.toLowerCase();
      for (let at = hay.indexOf(wanted); at >= 0; at = hay.indexOf(wanted, at + wanted.length)) {
        found.push({ from: line.from + offset + at, to: line.from + offset + at + wanted.length });
      }
    }
  }
  return found;
}

export function createEditor(parent: HTMLElement, options: EditorOptions): NoteEditor {
  /** searchPos is the match the last find left, as a document offset. */
  let searchPos: number | null = null;
  let lastFind = { query: "", caseSensitive: false };
  let destroyed = false;

  /** copied turns a stretch of the note into what a copy hands out: the note's
   * file format is not part of it. A separator line is the hairline two blocks
   * meet at, so it leaves the blank line that stands between them, and a
   * picture's line is the whole path where the picture sits, so that the text
   * pasted elsewhere opens from anywhere. */
  const copied = (text: string) =>
    text
      .split("\n")
      .map((line) => {
        if (isSeparator(line)) return "";
        const path = picturePath(line);
        return path === null ? line : absolute(path, options.imagesDir);
      })
      .join("\n")
      .replace(/\n+$/, "");

  // The note the editor opens is the file's text plus the empty block at its
  // end, so the first thing typed under the last block needs no key of its own.
  const text = tailed(options.doc);

  const extensions = [
    history(),
    EditorView.lineWrapping,
    noteView,
    matchField,
    trailingBlock,
    longTokens,
    // A picture's line holds nothing but its path, so no edit may leave text on
    // it: the path is what the picture is drawn from.
    EditorState.changeFilter.of(picturesKept),
    blockView.init((state) => openBlocks(state, options.foldLimit)),
    foldSpring,
    pictureSource.of({
      url: (path) => imageURL(path),
      whole: (path) => absolute(path, options.imagesDir),
    }),
    placeholder(hintText(options.binding)),
    EditorView.contentAttributes.of({ spellcheck: "false" }),
    noteKeymap(options.binding),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) options.onChange();
    }),
    EditorView.domEventHandlers({
      // A press on a folded block opens it, and the press is answered again once
      // the block is drawn as text: the caret goes where the press was rather
      // than to the edge of the fold.
      mousedown(event, view) {
        const preview = (event.target as HTMLElement | null)?.closest?.(".cm-fold-preview");
        if (!preview || event.button !== 0) return false;
        const at = { x: event.clientX, y: event.clientY };
        requestAnimationFrame(() => {
          if (destroyed) return;
          const selection = view.state.selection.main;
          // A drag has picked its own text by now, and the press is not to be
          // answered over it.
          if (!selection.empty) return;
          const pos = view.posAtCoords(at);
          if (pos !== null) view.dispatch({ selection: EditorSelection.cursor(pos) });
        });
        return false;
      },
      paste(event, view) {
        const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
        if (files.length === 0) return false;
        event.preventDefault();
        void addPictures(view, files);
        return true;
      },
    }),
  ];

  // The caret goes where the last edit left it, and the view scrolls to it: a
  // note picked up in the middle reads from the line the user stopped on.
  const start = Math.max(0, Math.min(options.at, text.length));
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: text, selection: EditorSelection.cursor(start), extensions }),
  });
  if (start > 0) {
    view.dispatch({ effects: EditorView.scrollIntoView(start, { y: "center" }) });
  }

  /**
   * addPictures puts each picture on a line of its own, with a break before it and
   * a break after it: a picture is a path that fills its line, and nothing else on
   * that line is drawn. A line the caret sits in that holds nothing but its own
   * break takes the pictures itself, so no blank line is left above them; any other
   * line keeps its text and the pictures start under it. The caret waits on the
   * line below them.
   */
  async function addPictures(editor: EditorView, files: File[]) {
    const paths: string[] = [];
    for (const file of files) {
      const path = await options.onImage(file);
      if (destroyed) return;
      if (path) paths.push(path);
    }
    if (destroyed || paths.length === 0) return;
    const { state } = editor;
    const line = state.doc.lineAt(state.selection.main.from);
    const bare = line.text.trim() === "";
    const at = bare ? line.from : line.to;
    const insert = bare ? `${paths.join("\n")}\n` : `\n${paths.join("\n")}\n`;
    editor.dispatch({
      changes: { from: at, insert },
      selection: EditorSelection.cursor(at + insert.length),
      scrollIntoView: true,
    });
    editor.focus();
  }

  /** copiedText is what a copy hands out: the picture's whole path when the
   * caret stands on one with nothing selected, and the selected stretch of the
   * note otherwise, the pictures it reaches included as their whole paths. */
  function copiedText(): { text: string; picture: boolean } | null {
    const selection = view.state.selection.main;
    if (selection.empty) {
      const path = picturePath(view.state.doc.lineAt(selection.head).text);
      if (path !== null) return { text: absolute(path, options.imagesDir), picture: true };
    }
    const text = copied(view.state.sliceDoc(selection.from, selection.to));
    return text === "" ? null : { text, picture: false };
  }

  // The menu bar owns ⌘C and ⌘X: the page is asked to copy the selection, and
  // this is where the note's own format is turned into the text a copy hands out.
  const onCopy = (event: ClipboardEvent) => {
    if (!view.hasFocus) return;
    const copied = copiedText();
    if (!copied) return;
    event.clipboardData?.setData("text/plain", copied.text);
    event.preventDefault();
    if (copied.picture) options.onStatus?.("Picture path copied");
  };

  const onCut = (event: ClipboardEvent) => {
    if (!view.hasFocus) return;
    const copied = copiedText();
    if (!copied) return;
    event.clipboardData?.setData("text/plain", copied.text);
    event.preventDefault();
    const selection = view.state.selection.main;
    // A picture with nothing selected is cut as the picture: its line is what
    // goes, rather than the block it sits in.
    if (copied.picture) {
      clearPicture(view, view.state.doc.lineAt(selection.head));
      view.focus();
      return;
    }
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: "" },
      selection: EditorSelection.cursor(selection.from),
    });
  };

  document.addEventListener("copy", onCopy, true);
  document.addEventListener("cut", onCut, true);

  function find(query: string, { caseSensitive, back }: FindOptions): FindResult {
    const found = visibleMatchesIn(view.state, query, caseSensitive);
    if (found.length === 0) {
      searchPos = null;
      view.dispatch({ effects: setMatch.of(null) });
      return { total: 0, index: -1 };
    }
    const current = searchPos === null ? -1 : found.findIndex((match) => match.from === searchPos);
    const continuing = query === lastFind.query && caseSensitive === lastFind.caseSensitive;
    let index: number;
    if (current < 0) index = back ? found.length - 1 : 0;
    else if (!continuing) index = current;
    else index = (current + (back ? found.length - 1 : 1)) % found.length;
    const match = found[index]!;
    searchPos = match.from;
    lastFind = { query, caseSensitive };
    view.dispatch({
      selection: EditorSelection.range(match.from, match.to),
      effects: setMatch.of(match),
      scrollIntoView: true,
    });
    return { total: found.length, index };
  }

  function reveal(line: number, query: string, { caseSensitive }: { caseSensitive: boolean }) {
    const number = line + 1;
    if (number >= 1 && number <= view.state.doc.lines) {
      const text = view.state.doc.line(number);
      const kind = lineKind(text.text);
      const offset = kind.kind === "todo" ? kind.prefix : 0;
      const visible = offset > 0 ? text.text.slice(offset) : text.text;
      const found = matchesIn(visible, query, caseSensitive)[0];
      if (found) {
        const match = { from: text.from + offset + found.from, to: text.from + offset + found.to };
        searchPos = match.from;
        lastFind = { query, caseSensitive };
        view.dispatch({
          selection: EditorSelection.range(match.from, match.to),
          effects: setMatch.of(match),
          scrollIntoView: true,
        });
        return;
      }
    }
    // The line moved since the search read the file: the note is searched from
    // the top instead, so that the caret still lands on a match.
    find(query, { caseSensitive, back: false });
  }

  function clearFind() {
    searchPos = null;
    lastFind = { query: "", caseSensitive: false };
    view.dispatch({ effects: setMatch.of(null) });
  }

  return {
    focus: () => view.focus(),
    text: () => view.state.doc.toString(),
    find,
    reveal,
    clearFind,
    selectionText: () => {
      const selection = view.state.selection.main;
      const text = view.state.sliceDoc(selection.from, selection.to);
      return text.includes("\n") ? "" : text;
    },
    position: () => view.state.selection.main.head,
    setFoldLimit: (limit) => view.dispatch({ effects: setFoldLimit.of(limit) }),
    setFilter: (filter) => view.dispatch({ effects: setFilter.of(filter) }),
    destroy: () => {
      destroyed = true;
      document.removeEventListener("copy", onCopy, true);
      document.removeEventListener("cut", onCut, true);
      view.destroy();
    },
  };
}
