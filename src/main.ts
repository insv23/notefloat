// The app shell: the sidebar of folders and notes, the title, the shortcuts
// around the editor, and the panels laid over them. The notes and their folders
// live behind ./library.ts, the debounced write behind ./save.ts, the key map
// behind ./bindings.ts, and the editor itself in ./editor.ts.
import { Images, Notes, Preferences, events, type SearchHit, type Settings } from "./mygo";
import { createBindings } from "./bindings";
import { createEditor, type NoteEditor } from "./editor/index";
import { imeBusy, watchComposition } from "./ime";
import { createLibrary } from "./library";
import { createSaver } from "./save";
import { watchScrollbars } from "./scrollbars";
import { createFindBar, createNoteSearch, type FindBar, type NoteSearch } from "./search";
import { formatAccel } from "./shortcuts";
import { createSettings, type SettingsUI } from "./settings";
import { renderSidebar, renameNext } from "./sidebar";
import { hideTooltip, setTooltip, watchTooltips } from "./tooltip";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

const app = $("#app");
const pinnedEl = $("#pinned");
const foldersEl = $("#folders");
const editorHost = $("#editor");
const titleEl = $<HTMLInputElement>("#title");
const statusEl = $("#status");
const settingsButton = $("#open-settings");
const newNoteButton = $("#new-note");
const newFolderButton = $("#new-folder");
const toggleSidebarButton = $("#toggle-sidebar");
const showSidebarButton = $("#show-sidebar");
const settingsHost = $("#settings");
const findbarHost = $("#findbar");
const searchDialogHost = $("#search-dialog");
const openSearchButton = $("#open-search");
const openSearchKey = $("#open-search-key");
const sidebarResizer = $("#sidebar-resizer");
const sidebarScrim = $("#sidebar-scrim");
const blockFilterButton = $<HTMLButtonElement>("#block-filter");
const compactButton = $<HTMLButtonElement>("#toggle-compact");

const library = createLibrary();
const bindings = createBindings();

let settings: Settings;
let settingsUI: SettingsUI;
/** openId is the note the editor holds: the page's one pointer at it. Go keeps
 * a copy only so that the next launch can open the same note. */
let openId = "";
let openToken = 0;
let view: NoteEditor | null = null;
let findBar: FindBar;
let noteSearch: NoteSearch;

/** save writes the note on screen: the text the editor holds and the title. */
const save = createSaver(
  async () => {
    if (!view || !openId) return;
    // The caret goes with the text: the note opens again where it was left.
    await Notes.save(openId, titleEl.value, view.text(), view.position());
  },
  (err) => report(`Save failed: ${err instanceof Error ? err.message : String(err)}`),
);

function renderSidebarNow() {
  renderSidebar({ pinned: pinnedEl, folders: foldersEl }, library.state(), openId, {
    openNote: (id) => void openNote(id),
    newNote: (folderID) => void addNote(folderID),
    newFolder: () => void addFolder(),
    deleteNote: (id) => void deleteNote(id),
    deleteFolder: (id) => void deleteFolder(id),
    renameFolder: (id, title) => void renameFolder(id, title),
    toggleFolder: (id, collapsed) => void setFolderCollapsed(id, collapsed),
    togglePin: (id) => void togglePin(id),
    moveNote: (id, folderID, index) => void moveNote(id, folderID, index),
    reorderFolders: (ids) => void reorderFolders(ids),
  });
}

/** renderChrome puts the key that reaches each button in its tooltip. */
function renderChrome() {
  setTooltip(settingsButton, "Settings", keyOf("settings"));
  setTooltip(newNoteButton, "New Note", keyOf("newNote"));
  setTooltip(newFolderButton, "New Folder", keyOf("newFolder"));
  setTooltip(toggleSidebarButton, "Hide Sidebar", keyOf("toggleSidebar"));
  setTooltip(showSidebarButton, "Show Sidebar", keyOf("toggleSidebar"));
  setTooltip(openSearchButton, "Search All Notes", keyOf("findAll"));
  setTooltip(sidebarResizer, "Drag to resize · Double-click to reset");
  openSearchKey.textContent = keyOf("findAll");
}

const keyOf = (action: string) => formatAccel(settings.shortcuts[action] ?? "");

/** report puts a failure of the page on the title bar, where it can be read. It
 * is a diagnostic for the panel's own error handling, not a feature. */
function report(text: string) {
  const short = text.slice(0, 160);
  statusEl.textContent = short;
  window.setTimeout(() => {
    if (statusEl.textContent === short) statusEl.textContent = "";
  }, 8000);
}

window.addEventListener("error", (event) => report(`JS: ${event.message}`));
window.addEventListener("unhandledrejection", (event) => report(`JS: ${String(event.reason)}`));

function flash(text: string) {
  statusEl.textContent = text;
  window.setTimeout(() => {
    if (statusEl.textContent === text) statusEl.textContent = "";
  }, 1200);
}

// The sidebar the user can drag: the range the settings store, and the room the
// note keeps, so that a narrow panel never squeezes the note shut. Below
// NARROW_WIDTH the docked sidebar yields the full width to the note and opens
// as an overlay drawer instead.
const SIDEBAR_MIN = 50;
const SIDEBAR_MAX = 360;
const SIDEBAR_DEFAULT = 200;
const NOTE_MIN = 260;
const NARROW_WIDTH = 480;
const DRAWER_MIN = 180;
const DRAWER_MAX = 280;
const DRAWER_GUTTER = 44;

/** sidebarWidth is the width the user dragged to; what is drawn is that, clamped
 * to the room the panel has now. */
let sidebarWidth = SIDEBAR_DEFAULT;
let isNarrow = false;
let drawerOpen = false;
let compactBusy = false;

function clampSidebarWidth(width: number): number {
  const room = Math.max(SIDEBAR_MIN, app.clientWidth - NOTE_MIN);
  return Math.round(Math.min(Math.max(width, SIDEBAR_MIN), Math.min(SIDEBAR_MAX, room)));
}

function clampDrawerWidth(): number {
  const preferred = Math.min(Math.max(sidebarWidth, DRAWER_MIN), DRAWER_MAX);
  const available = Math.max(160, app.clientWidth - DRAWER_GUTTER);
  return Math.round(Math.min(preferred, available));
}

function applySidebarWidth() {
  app.style.setProperty("--sidebar-width", `${clampSidebarWidth(sidebarWidth)}px`);
  app.style.setProperty("--drawer-width", `${clampDrawerWidth()}px`);
}

function closeDrawer() {
  if (!drawerOpen) return;
  drawerOpen = false;
  app.classList.remove("drawer-open");
}

function applyLayout() {
  const narrow = app.clientWidth > 0 && app.clientWidth < NARROW_WIDTH;
  if (narrow !== isNarrow) {
    isNarrow = narrow;
    drawerOpen = false;
  }
  app.classList.toggle("is-narrow", isNarrow);
  app.classList.toggle("drawer-open", isNarrow && drawerOpen);
  applySidebarWidth();
}

function applyCompact() {
  const compact = Boolean(settings?.compactMode);
  compactButton.setAttribute("aria-pressed", String(compact));
  setTooltip(compactButton, compact ? "Exit Compact Mode" : "Compact Mode");
}

/** setupSidebarResizer drags the sidebar's edge. The drag only moves the CSS
 * variable; the width is written to the settings once, when the pointer is let
 * go, instead of on every pixel. */
function setupSidebarResizer() {
  const saveWidth = () => {
    if (sidebarWidth === settings.sidebarWidth) return;
    settings.sidebarWidth = sidebarWidth;
    void Preferences.setSidebarWidth(sidebarWidth);
  };
  sidebarResizer.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const left = app.getBoundingClientRect().left;
    sidebarResizer.setPointerCapture(event.pointerId);
    sidebarResizer.classList.add("dragging");
    const move = (moveEvent: PointerEvent) => {
      sidebarWidth = clampSidebarWidth(moveEvent.clientX - left);
      applySidebarWidth();
    };
    const end = () => {
      sidebarResizer.removeEventListener("pointermove", move);
      sidebarResizer.removeEventListener("pointerup", end);
      sidebarResizer.removeEventListener("pointercancel", end);
      sidebarResizer.classList.remove("dragging");
      saveWidth();
    };
    sidebarResizer.addEventListener("pointermove", move);
    sidebarResizer.addEventListener("pointerup", end);
    sidebarResizer.addEventListener("pointercancel", end);
  });
  // A double click puts the sidebar back where it starts, for a drag that went
  // wrong, without hunting for the pixel it was at.
  sidebarResizer.addEventListener("dblclick", () => {
    sidebarWidth = SIDEBAR_DEFAULT;
    applySidebarWidth();
    saveWidth();
  });
  // A window narrower than the sidebar was dragged for takes room from it, and
  // below NARROW_WIDTH turns the sidebar into an overlay drawer; widening back
  // restores the user's docked sidebar and chosen width.
  window.addEventListener("resize", applyLayout);
}

function applySidebar() {
  sidebarWidth = settings.sidebarWidth || SIDEBAR_DEFAULT;
  app.classList.toggle("no-sidebar", settings.sidebarHidden);
  applyLayout();
}

function toggleSidebar() {
  if (isNarrow) {
    drawerOpen = !drawerOpen;
    app.classList.toggle("drawer-open", drawerOpen);
    if (!drawerOpen) view?.focus();
    return;
  }
  settings.sidebarHidden = !settings.sidebarHidden;
  applySidebar();
  void Preferences.setSidebarHidden(settings.sidebarHidden);
  // Hiding the sidebar takes its toggle with it, so the next note keeps the
  // keyboard instead of a button that went away.
  if (settings.sidebarHidden) view?.focus();
}

/** showUnfinished is the block filter: the note draws every block, or only the
 * ones the user has not finished. It lives for the time the panel is open, so
 * that a note opens whole every time. */
let showUnfinished = false;

function applyFilter() {
  blockFilterButton.setAttribute("aria-pressed", String(showUnfinished));
  setTooltip(blockFilterButton, showUnfinished ? "Show All Blocks" : "Hide Done Blocks");
  view?.setFilter(showUnfinished ? "unfinished" : "all");
}

function applySettings(next: Settings) {
  settings = next;
  bindings.set(settings);
  applySidebar();
  applyCompact();
  renderChrome();
  view?.setFoldLimit(settings.foldLines);
}

async function openNote(id: string) {
  closeDrawer();
  const mine = ++openToken;
  await save.flush();
  if (mine !== openToken) return;
  const [text, at] = await Promise.all([Notes.load(id), Notes.position(id)]);
  if (mine !== openToken) return;
  // Flush once more in case the user kept typing while the next note was
  // loading, before openId switches and the previous editor is destroyed.
  await save.flush();
  if (mine !== openToken) return;
  view?.destroy();
  view = null;
  openId = id;
  titleEl.value = library.find(id)?.buffer.title ?? "Untitled";
  view = createEditor(editorHost, {
    doc: text,
    at,
    foldLimit: settings.foldLines,
    imagesDir: library.state().imagesDir,
    binding: (action) => settings.shortcuts[action] ?? "",
    onChange: save.schedule,
    onImage: saveImage,
    onStatus: flash,
  });
  applyFilter();
  renderSidebarNow();
  renderChrome();
  findBar.noteChanged();
  if (!settingsUI.isOpen()) view.focus();
  await Notes.activate(id);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let at = 0; at < bytes.length; at += chunk) {
    binary += String.fromCharCode(...bytes.subarray(at, at + chunk));
  }
  return btoa(binary);
}

/** saveImage writes a pasted picture beside the notes and returns its path. */
async function saveImage(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return Images.save(toBase64(bytes));
}

async function addNote(folderID?: string) {
  await save.flush();
  // A note the folder's own + did not place joins the folder of the note on
  // screen, or the first folder when there is none.
  const folderIndex = library.find(openId)?.folderIndex ?? 0;
  const folder = folderID ?? library.state().folders[folderIndex]?.id ?? "";
  const note = await library.mutate(() => Notes.create(folder, "Untitled"));
  await openNote(note.id);
}

async function addFolder() {
  await save.flush();
  const folder = await library.mutate(() => Notes.createFolder("New Folder"));
  // The folder comes up empty, its name opening for the user to type over the
  // placeholder. The note on screen stays open.
  renameNext(folder.id);
  renderSidebarNow();
}

async function deleteNote(id: string) {
  await save.flush();
  // The note is going: an editor left in place would write its file back.
  if (id === openId) {
    view?.destroy();
    view = null;
  }
  await library.mutate(() => Notes.remove(id));
  // The store picked the note to show next, and the page has none to keep.
  if (id === openId) await openNote(await Notes.lastOpen());
}

async function deleteFolder(id: string) {
  await save.flush();
  try {
    await library.mutate(() => Notes.removeFolder(id));
  } catch (err) {
    // The dialog canceled, or the last folder is kept.
    if (err instanceof Error && err.message) flash(err.message);
    return;
  }
  if (library.find(openId)) return;
  // The note being edited went to the Trash with the folder: saving it on the
  // way to the next one would write its file back.
  view?.destroy();
  view = null;
  await openNote(await Notes.lastOpen());
}

async function renameFolder(id: string, title: string) {
  await save.flush();
  await library.mutate(() => Notes.renameFolder(id, title));
}

async function setFolderCollapsed(id: string, collapsed: boolean) {
  // The row folded itself, so the sidebar is not drawn again here: the state
  // goes to the cache and to Go, and the next reload reads it back from there.
  library.setCollapsed(id, collapsed);
  await Notes.setCollapsed(id, collapsed);
}

async function moveNote(id: string, folderID: string, index: number) {
  await save.flush();
  await library.mutate(() => Notes.moveNote(id, folderID, index));
}

async function reorderFolders(ids: string[]) {
  await save.flush();
  await library.mutate(() => Notes.reorderFolders(ids));
}

async function togglePin(id: string) {
  const note = library.find(id)?.buffer;
  if (!note) return;
  const pinned = !note.pinned;
  await save.flush();
  await library.mutate(() => Notes.setPinned(id, pinned));
  flash(pinned ? "Pinned" : "Unpinned");
}

function openSettings() {
  closeDrawer();
  noteSearch?.close();
  // The editor would keep taking keystrokes under the overlay.
  (document.activeElement as HTMLElement | null)?.blur();
  void settingsUI.open();
}

function runAction(action: string) {
  switch (action) {
    case "newNote":
      void addNote();
      break;
    case "newFolder":
      void addFolder();
      break;
    case "pinNote":
      void togglePin(openId);
      break;
    case "settings":
      openSettings();
      break;
    case "toggleSidebar":
      toggleSidebar();
      break;
    case "findInNote":
      findBar.open();
      break;
    case "findAll":
      openNoteSearch();
      break;
  }
}

/** openNoteSearch shows the search of every note over the panel. */
function openNoteSearch() {
  closeDrawer();
  noteSearch.open();
}

/** openHit opens the note a search of every note found, at the line it found. */
async function openHit(hit: SearchHit, query: string, caseSensitive: boolean) {
  // The dialog goes away so that the note it opens is in view; the query stays
  // in its field for the next time it opens.
  noteSearch.close();
  if (!library.find(hit.note)) {
    // The note went away since the search read the files.
    await library.reload();
    if (!library.find(hit.note)) return;
  }
  await openNote(hit.note);
  view?.reveal(hit.line, query, { caseSensitive });
}

titleEl.addEventListener("input", () => {
  const note = library.find(openId)?.buffer;
  if (note) note.title = titleEl.value;
  renderSidebarNow();
  save.schedule();
});

titleEl.addEventListener("keydown", (event) => {
  // Enter committing an input method's candidate leaves the title alone.
  if (imeBusy(event)) return;
  if (event.key === "Enter") {
    event.preventDefault();
    titleEl.blur();
    view?.focus();
  }
});

document.addEventListener("keydown", (event) => {
  if (settingsUI?.isOpen()) return;
  if (
    isNarrow &&
    drawerOpen &&
    event.key === "Escape" &&
    !noteSearch?.isOpen() &&
    !(event.target instanceof HTMLInputElement)
  ) {
    event.preventDefault();
    event.stopPropagation();
    closeDrawer();
    view?.focus();
    return;
  }
  const action = bindings.actionOf(event);
  if (!action) return;
  // The search dialog holds the keyboard: the only key it passes on is the one
  // that searches, which brings it back to the field.
  if (noteSearch?.isOpen() && action !== "findAll") return;
  event.preventDefault();
  runAction(action);
});

settingsButton.addEventListener("click", openSettings);
newNoteButton.addEventListener("click", () => void addNote());
newFolderButton.addEventListener("click", () => void addFolder());
toggleSidebarButton.addEventListener("click", toggleSidebar);
showSidebarButton.addEventListener("click", toggleSidebar);
sidebarScrim.addEventListener("click", () => {
  closeDrawer();
  view?.focus();
});
openSearchButton.addEventListener("click", openNoteSearch);
blockFilterButton.addEventListener("click", () => {
  showUnfinished = !showUnfinished;
  applyFilter();
  // The press was about reading, so the note keeps the keyboard.
  view?.focus();
});
compactButton.addEventListener("click", () => {
  if (compactBusy) return;
  compactBusy = true;
  void (async () => {
    try {
      closeDrawer();
      const next = await Preferences.toggleCompactMode();
      settings.compactMode = next;
      applyCompact();
      view?.focus();
    } catch (err) {
      report(`Compact mode failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      compactBusy = false;
    }
  })();
});

// The panel is hidden rather than closed, so the page keeps its state; the
// caret has to be put back by hand once it appears again.
events.panelShown.on(() => {
  applyLayout();
  if (settingsUI?.isOpen()) return;
  if (noteSearch?.isOpen()) {
    noteSearch.focus();
    return;
  }
  if (findBar?.isOpen()) {
    findBar.focus();
    return;
  }
  view?.focus();
});

// Hiding writes the note at once, instead of waiting out the debounce would:
// the user can hide the panel and quit right after.
events.panelHidden.on(() => {
  closeDrawer();
  hideTooltip();
  void save.flush();
});

// The tray's Settings item shows the panel and then asks for this.
events.openSettings.on(() => openSettings());

async function boot() {
  watchComposition();
  watchScrollbars();
  watchTooltips();
  setupSidebarResizer();
  const [, stored] = await Promise.all([library.load(), Preferences.get()]);
  settings = stored;
  settingsUI = createSettings(settingsHost, {
    onSettings: applySettings,
    beforeDataDirChange: save.flush,
    onDataDirChanged() {
      window.location.reload();
    },
    onClose() {
      view?.focus();
    },
  });
  bindings.set(settings);
  findBar = createFindBar(findbarHost, {
    editor: () => view,
    binding: (action) => settings.shortcuts[action] ?? "",
  });
  noteSearch = createNoteSearch(searchDialogHost, {
    beforeSearch: save.flush,
    openHit: (hit, query, caseSensitive) => void openHit(hit, query, caseSensitive),
    refocus: () => view?.focus(),
    binding: (action) => settings.shortcuts[action] ?? "",
  });
  library.subscribe(() => {
    renderSidebarNow();
    renderChrome();
  });
  applySidebar();
  applyCompact();
  renderChrome();
  renderSidebarNow();
  await openNote(await Notes.lastOpen());
}

void boot();
