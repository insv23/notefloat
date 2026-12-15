# Changelog

One section per build, newest first. The section lands together with the patch number in `mygo.config.ts`, so the two always agree: see 版本号 in AGENTS.md.

## 0.3.0 — 2026-12-15

### Added

- One-click compact mode toggle: a Picture-in-Picture icon button next to the filter funnel in the top-right titlebar switches back and forth between two independent window frames (regular and compact). Entering compact mode for the first time docks to the top-right corner of the current display (320×440).
- Immediate dual-mode position and size persistence: regular and compact modes each remember their own coordinates and dimensions, saving to `settings.json` immediately on mode switch and shortly after dragging or resizing settles, so neither frame is lost across force quits or reboots. If a saved external display has been disconnected, the window keeps its size and moves back onto a visible display automatically.

### Changed

- Lowered minimum window size from 520×320 to 280×220 so the panel can sit narrowly beside code, a browser, or a terminal as a quick floating note.
- Narrow-window responsive layout and overlay drawer sidebar: below 480px wide, the docked sidebar hides automatically to give the note full width (without overwriting your wide-window sidebar preference, restoring it once widened). In narrow mode, clicking the sidebar button or pressing Command-S slides the sidebar in from the left as a frosted overlay drawer that closes when you select a note, click the backdrop, or press Escape. Note padding, picture max height, the find bar, the global search dialog, and the settings card (top-tab single-column layout) also adapt to narrow widths.

## 0.2.0 — 2026-12-15

### Added

- Duplicate line: Command-Shift-D copies the current line (or every line spanned by the selection) verbatim below itself, keeping the caret and selection at the matching position in the copy. Todo check states and picture lines are preserved as-is, and the shortcut can be customized in Settings.
- Custom floating tooltips replace the system's native `title` popovers across the sidebar, titlebar, find bar, settings panel, and note todos/pictures, with shortcut hints where applicable. Note titles show a tooltip only when truncated with an ellipsis.

### Changed

- Done and fold are now one action: Command-D marks the current block done, dims it, folds it automatically to the configured height, and moves the caret to the block below. Clicking or arrowing into a done block opens it temporarily with the fine vertical spring along the right gutter, and it folds back once the caret leaves; pressing Command-D again unmarks it.
- Legacy `|folded` marks in existing note files are stripped automatically on startup while keeping `|done`.

### Removed

- Removed the standalone fold shortcuts Command-B (Fold/Unfold Block) and Command-Shift-B (Fold/Unfold All Blocks).

### Fixed

- Aligned sidebar folder row height and action button sizing so the `+` button no longer overflows the folder's hover pill; unified sidebar and find-bar action buttons to SVG icons; hid folder action buttons while renaming so they no longer cover the input.
- Clicking Settings… from the menu bar after changing the global shortcut no longer crashes.
- Rapidly switching notes no longer hits a save race, and save failures are reported in the titlebar; changing the notes directory flushes pending edits first; parsing legacy absolute picture paths no longer leaves an extra leading slash.
- Finding in a note (Command-F) and jumping from Search All Notes no longer match hidden separator marks, todo prefixes, or picture paths; both search inputs now guard against IME composition Enter; case-insensitive global search no longer misaligns offsets on Unicode characters whose case folding changes byte length.
- Fixed Backspace on an empty first block throwing an error, Option-Up on the trailing empty block spawning extra empty blocks, Command-L on a picture line, and leftover scrollbar nodes after switching notes.
- Fixed the sidebar resizer sitting above the Settings and Search overlays; shortcut error messages now wrap cleanly onto their own line and resetting a single row no longer wipes its error immediately; custom shortcuts are no longer reset on restart when unused elsewhere, and Reset All now succeeds even when two shortcuts were swapped.

## 0.1.12 — 2026-12-08

### Added

- When the caret opens a folded block, a fine vertical spring runs down its right gutter for the full height of the block, showing that auto-fold is on and the block will fold again once you leave. Even in a long block scrolled past its top, you can tell at a glance; pressing Command-B to turn folding off or moving the caret away makes the line disappear.

### Fixed

- Moving across folded blocks with the Up and Down arrow keys now steps into the adjacent folded block in order (at its end on Up, at its start on Down) and opens it. Previously, Up and Down skipped past every folded block to land in a farther unfolded block, and jumped all the way to the start of the note when every block above was folded.

## 0.1.11 — 2026-11-19

### Added

- Folders fold. The mark left of a folder's name folds its notes away and opens them again. The mark is the state itself: an open folder while its notes show, a closed one once they are folded. The folded state lives in `library.json`, so it survives quitting the app and moving the notes to another directory.

### Changed

- A new folder no longer comes with an Untitled note in it. The folder is empty, it shows up in the sidebar right away, and its name opens for editing with the caret at the end: type your own, or press Return to keep New Folder. The note on screen stays where it is.
- The New Folder button at the top of the sidebar is now a folder with a plus in its bottom-right corner, so it reads apart from the lone plus beside it.
- The Pinned section carries a pin mark now, in the same column as the folder marks. The section's text, the folder names and the note titles all start on one line.
- Folding a folder is the mark's job alone. Clicking the name or the empty part of the row no longer folds it, and the name still renames on a double-click.

### Fixed

- Deleting a folder that holds no notes asks in words that fit, instead of reading "0 notes and the folder go to the Trash."

## 0.1.10 — 2026-11-17

### Fixed

- Renaming a note in the title bar renames that note: the one above it in the sidebar no longer takes the new name as well. The title used to be written into an earlier note, so the change looked like it landed on someone else while the note you were editing looked like it never saved.
- Pinning, drag-reordering or renaming a folder right after editing a title no longer puts the old title back in the sidebar. Every write now lands the note on screen before the library is read again.
- Command-N puts the new note in the folder of the note on screen. It used to follow the note that was open the last time the library was read, and could land in another folder.

## 0.1.9 — 2026-11-11

### Fixed

- The scrollbar appears only while the panel scrolls: the sidebar, the search results, the settings panel and the editor alike draw a thin bar as they move and fade it out within a second of stopping, at the pace of the system's overlay bar. That thin bar used to sit beside the content for good and hold 6px of it; the width now goes back to the text.

### Changed

- The scrollbar's thumb can no longer be dragged. It only says how far into the content you are; the wheel, the trackpad, the keyboard and the arrow keys scroll as before. The 6px thumb used to be draggable with the mouse.

## 0.1.8 — 2026-11-07

### Changed

- Three block shortcuts moved: Command-D toggles the block's done state, Command-B folds the current block, and Command-Shift-B folds the whole note. The letters now name what they do, Done for D and Block for B, and all three sit under the left hand, so the right one stays on the trackpad. Command-B used to mark a block done and Command-D used to fold. Resetting a row in Settings puts that shortcut back on its new default.

## 0.1.7 — 2026-11-01

### Fixed

- Pasting a picture at the end of the last block cut the picture into a block of its own and dropped the caret into the empty block the note ends in. The picture now stays in the block it was pasted into, the caret rests on the line below it, and the new block comes after that line.
- Command-C on a selected block put nothing but the path of the picture in that block on the clipboard, and the block's text was lost. Command-X was worse: it cleared the picture's line alone and left the selected text where it was. A copy is now the selection's own content, a picture among it handed out as its whole path.
- A selection reaching across blocks carried the ∞∞∞ lines into the copy, marks and all. The blocks are now separated by a blank line, as the note reads on screen.
- A third Command-A, with the whole note already selected, stepped into the empty block the note ends in. The whole note now stays selected.

## 0.1.6 — 2026-10-28

### Fixed

- Command-Shift-Enter puts the caret in the empty block it has just added above the block the caret was in, ready to type. It used to come to rest on the ∞∞∞ under that block, which read as a jump to the start of the current block, and typing there glued the separator to the block below.
- On the first block of a note, Command-Shift-Enter now opens a writable empty block at the top as well. It used to add no more than a ∞∞∞ line, with the caret sitting on it and nothing to write in.

## 0.1.5 — 2026-10-27

### Added

- Blocks fold. Command-D folds the block the caret is in, and a second press unfolds it; Command-Shift-D folds the whole note, or unfolds all of it at once. A folded block is drawn as a read-only reading view cut to the height the settings hold, so however far the window is dragged wider or narrower, a folded block stays that many rows tall, whatever number of text lines it holds.
- The bottom of a folded block carries a gradient blur: the last row fades out and blurs, saying there is more under it. A block shorter than that height wears it as well.
- A press on a folded block unfolds it with the caret where the press was, ready to type; the block the caret steps into comes back as text, and folds again once the caret leaves.
- The funnel at the right of the titlebar switches between showing every block and showing only the blocks not marked done. Hollow means nothing is filtered, filled means it is; the choice is not remembered, so the panel opens showing everything.
- Appearance holds a Fold Height slider: how many rows a folded block keeps, 1 to 12, 4 by default, taking effect as it is dragged. The two new shortcuts are listed under Shortcuts too.

### Changed

- A block's done mark is stored differently: it used to sit in library.json, queued by the block's place, and now it rides on the ∞∞∞ line that closes the block (|done / |folded) together with the fold mark. The mark travels with its block — moving, splitting, deleting, undoing, or editing the note in another editor all leave it on the block it was set on. An older library is moved into the note files the first time this version opens it.
- Opacity and Fold Height in Appearance give the name a line of its own and the slider the next one, so a narrow panel no longer lays the two over each other.

### Fixed

- A block marked done used to lose its grey once folded and pressed into: it came back at full brightness. It stays grey folded, open, and shown by the filter alike.
- Undoing an added or deleted block, or adding and deleting blocks in another editor, used to move the done mark onto the neighbouring block; with the mark in the note, it no longer slips.

## 0.1.4 — 2026-10-27

### Added

- The development build's menu bar icon carries a badge: a D in its lower left corner, and a hover tooltip reading Notefloat Dev. The release icon is unchanged, so the two are easy to tell apart when both sit in the menu bar.

### Changed

- Deleting a picture follows a set of rules of its own. Delete at a picture's left edge, Backspace at its right edge, and the picture itself goes, its line left empty; the next press takes that empty line away. A delete key pressed at the end of the line above or the start of the line below reaches no picture.
- Right at a picture's left edge moves the caret to its right edge, and left moves it back; leaving from either end steps over the ∞∞∞ line between blocks and lands on the neighbouring block's line.
- A press on a picture leaves the caret at whichever end the pointer was nearer.
- Backspace on a block's first line takes the separator above it away, so the two blocks become one.
- A picture's line takes no typing: characters, spaces, input methods and dropped text all leave it as it was, so one stray character no longer turns a picture back into a line of hash. ⌘X on a picture deletes the picture alone, and ⌘⌦ does nothing.
- A long run with no space in it, a path or a link, no longer jumps whole to the next line: it carries on from the line it starts on and continues from the next line's start once that line is full. Prose still breaks at its spaces.
- The scrollbar is thinner: 6 px across the panel, without the pale track or the buttons at either end.
- The empty block at the end of a note is a real block, written in the file: once the last block holds text, the ∞∞∞ line and the empty line after it sit below it, and a press there writes in it, no aiming at a blank area that is drawn but not written. A note therefore always ends in an empty block, and so does the file it is saved as.

### Fixed

- A narrow panel used to fold a picture's line into two rows, leaving the caret alone on the row above the picture with no arrow key working.
- Deleting the first picture used to pull the second picture's path into the line above, so the picture stopped rendering and its hash came out as prose.

## 0.1.3 — 2026-10-26

### Fixed

- The caret of an empty note was stretched by the placeholder: as many lines as the placeholder had, so tall was the caret drawn, one vertical line running through the whole of it. The placeholder is down to a single line now, and the caret is one line tall again. Every other shortcut stays listed in Settings › Shortcuts.

## 0.1.2 — 2026-10-25

### Added

- The sidebar's right edge drags to a width between 50 and 360 px, and the width is remembered: the next launch opens at the same one.

### Fixed

- The settings entry at the foot of the sidebar is the icon alone: the rule above it is gone, and Settings is no longer written out there, while the hover tooltip still names it and its shortcut.
- The pin of a pinned note used to stay in sight; it now appears only while the pointer is on the row, like the delete button. A pinned note's pin is solid and an unpinned one's is hollow, so the shape tells the state.
- A note row and a folder row no longer set room aside for their pin and their ×: until the pointer arrives the title uses the whole row width, and only then gives up the space, the end turning into an ellipsis.
- The Pinned section no longer shows a "Nothing pinned" placeholder when it is empty.

<!--
The next section follows the same shape: version and date, then Added, Changed, Fixed and Removed, with only what a user can see. The user reviews it in `CHANGELOG_zh.md` first; this file receives its translation.
-->
