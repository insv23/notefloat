# notefloat

A macOS notes panel: a Go shell (MyGo) with a web frontend in WKWebView.

## Running

Development only, and only one instance of it. The user starts it in their own
terminal:

    bun run dev

That runs `mygo dev`, which starts Vite on the dev port, 18731, and launches
`.mygo/dev/darwin-arm64/Notefloat Dev.app`. The port lives in `dev.config.ts` as
`DEV_PORT`, read by both `vite.config.ts` and `mygo.config.ts`: it is deliberately
an uncommon number, because 5173 is what every other project's dev server reaches
for when its author forgets to change it.

### The dev session lives in a herdr-core terminal this file does not name

Find it rather than assume an address, because terminals come and go between
sessions:

    hc ls
    lsof -nP -iTCP:18731 -sTCP:LISTEN

The dev server is the terminal named `dev` serving port 18731. Read it to
confirm before acting on it:

    hc read dev --lines 20

When no terminal serves 18731, start one of your own and put it on screen,
instead of taking over the terminal the agent was started in:

    hc run --bg --name dev --no-parent --cwd "$PWD" bun run dev
    herdr-app do terminal.keep --terminal dev

Once it exists, restart it in place instead of starting another one:

    hc keys dev ctrl+c
    # wait until nothing listens on 18731
    hc send dev "bun run dev"
    hc read dev --lines 20

Vite hot-reloads frontend changes and `mygo dev` rebuilds and relaunches the
app when a Go file changes, so a restart is only for a clean slate: a stuck
build, a stale global shortcut, or a pane that no longer answers.

- Development runs in the dev session only. Do not run `bun run build`,
  `mygo build`, `mygo dev`, or `go build` unless the user says so in this
  conversation: "build 一下", "build 并装到本地" and the like. Changing files,
  checking them, and watching the dev app is the default; a build is a request
  of its own, never a step of a fix.
- When the user asks to build and install locally for testing ("build 一下",
  "build 并装到本地", "安装到 Applications 测试" and the like): stop the dev
  session first (the terminal found above) and quit any running installed
  `Notefloat.app`, run `bun run build`, copy `build/darwin-arm64/Notefloat.app`
  over `/Applications/Notefloat.app`, launch it without asking again, and remove
  `build/` and `dist/`. A local test install does not bump the version or write
  a changelog unless the user also asks to release. The dev app must not be
  running beside the installed app, because the two fight over the global
  shortcut. `go build` stays out either way: it writes a stray `notefloat`
  binary.
- Never start a second `bun run dev`: the two dev servers fight over the dev
  port and the two apps fight over the global shortcut.
- Never kill the user's dev session on your own account. A build stops it the
  documented way, in that terminal. Restarting it afterwards is a fresh decision,
  not part of the build.
- `build/` and `dist/` are build output: they appear after a build the user asked
  for, and are removed once the app is installed in `/Applications`, unless the
  user wants them kept. A `notefloat` binary or a `.mygo/` left behind by a stray
  `go build` or `mygo dev` is removed.

## Checking a change

- Go: `go vet ./...`
- Frontend: `bun run typecheck`

Neither leaves artifacts. The dev server reloads the page when a frontend file
changes; `mygo dev` rebuilds and relaunches the app when a Go file changes.

## Layout

`main.go` is the only Go file at the root: the panel window, the menu bar icon,
the global shortcut, and the bindings. `dev.config.ts` at the root holds the dev
port that `vite.config.ts` and `mygo.config.ts` both read. Everything else is a
package under `internal/`:

- `internal/store` — where the notes and pictures sit (`files.go`), the folders
  and `library.json` with which note is open and where its caret was
  (`store.go`), and the search over every note's text (`search.go`).
- `internal/pictures` — pasted pictures named by their bytes, the
  `notefloat-img://` scheme that shows them, and the daily sweep that trashes
  the ones no note refers to (`sweep.go`).
- `internal/prefs` — `settings.json`, the shortcuts the user can change and the
  global one the system holds, and moving the notes to another directory.

The page is `src/`, and the editor is CodeMirror 6:

- `src/editor/model.ts` — the note's file format read as text: a line's kind, the
  blocks between `∞∞∞` lines, a picture's path, and the separator a note still
  lacks to end in an empty block.
- `src/editor/widgets.ts` — what the text is drawn as: a todo's checkbox, a
  picture, the hairline a `∞∞∞` line becomes.
- `src/editor/commands.ts` — what the keys do, as changes to the text.
- `src/editor/index.ts` — the editor: one document that always ends in an empty
  block, one selection, and the find/reveal the rest of the app calls.
- `src/paths.ts` — the one rule for a picture's path: `images/<name>` in the
  note, the whole path in a copy, a scheme URL for the page.
- `src/main.ts` — the app shell: sidebar, title, shortcuts, the editor host.
- `src/library.ts` — the library the sidebar draws: every write goes through it
  and reloads what it hands back.
- `src/save.ts` — the debounced write of the note on screen.
- `src/scrollbars.ts` — the 6px thumb that appears while the user scrolls, drawn
  by hand because WebKit does not restyle `::-webkit-scrollbar` as the page moves.
- `src/bindings.ts` — the page's shortcuts, matched against the settings.
- `src/sidebar.ts` — Pinned section, folders, notes, drag and drop.
- `src/search.ts` — the find bar under the title, and the dialog over the panel
  that searches every note.
- `src/settings.ts` — the settings card drawn over the panel.
- `src/shortcuts.ts` — accelerators: a key press to the stored form, and the
  stored form to how macOS draws it.
- `src/ime.ts` — the keys an input method takes for itself.

Notes live in `~/Library/Application Support/Notefloat/`: one `.txt` per note,
blocks separated by a line holding `∞∞∞`, todo lines prefixed `- [ ] `, and
pictures as lines holding `images/<sha256>.<ext>`, relative to the data
directory so that moving the notes carries their pictures along. The editor
expands them to whole paths when the user copies blocks. A note always ends in
an empty block, so what the app writes ends with a `∞∞∞` line and the empty
line after it. `library.json` holds the folders, each folder's note
order, which notes are pinned, which note was open and where its caret stood.
`settings.json` sits in
the same directory, which is also the default save location, and stays there
when the notes are moved elsewhere.

## 中英文档成对

The docs come in pairs, and the Chinese half is written first:

- `README_zh.md` is the text; `README.md` is its translation.
- `CHANGELOG_zh.md` is the text; `CHANGELOG.md` is its translation.

This rule lives here and only here. Neither file of a pair says which side it is:
a reader of the repo does not need a line telling them, and the line only
becomes a lie the day it goes stale.

A doc change goes through three steps, in this order:

1. Write the change in the `_zh` file, in Chinese, holding to the points that
   matter: what changed, and what the user gets out of it. Do not draft the
   English alongside it.
2. Stop and hand the Chinese to the user for review. They read it, and often
   edit it in their editor rather than describing the change back.
3. Translate the text as it stands after their edits, not the version you wrote.
   Same sections, same order, same claims; a translation never adds a claim the
   Chinese does not make, and never drops one it does.

The English files keep the tone the rest of the repo uses. A change that touches
one half touches both, so a stale English file is a defect like a stale comment.

## 版本号

The version lives in `mygo.config.ts` as `version`. It rises when a release is
prepared, at no other time: the user tests changes first (via the dev server or
a local test install into `/Applications`) and asks for a release only once it
looks right, so a commit or test install on its own leaves the number alone. At
the release, the patch number goes up by one (0.2.0, 0.2.1, ...) so a shipped
release traces back to the commit it was built from, without spending a version
on a change that never ships. Raising the minor or major number is the user's
call, never the agent's.

The same release writes that version's section in `CHANGELOG_zh.md` first: the
version and date, then what a user notices, grouped as 新增, 变更, 修复 and 移除,
newest section first. Read it off the diff since the last version and leave out
internal work nobody can see. The user reviews that section, and `CHANGELOG.md`
receives its translation — see 中英文档成对. A release without its section leaves
the changelog claiming a version the app never had.

## 发布

Publishing reaches GitHub from a terminal of its own. Start it, run `pxyon` in
it to put the proxy on 127.0.0.1:7897 in force, and run every `git push`
and `gh release` below there:

    hc run --bg --name publish --no-parent --cwd "$PWD"
    herdr-app do terminal.keep --terminal <the address hc ls gives it>
    hc send publish "pxyon"

`hc send` pastes and presses Enter, so every command further down goes in the
same way: `hc send publish "git push origin main"`.

A terminal's name is not its address. `hc run --name` takes 1 to 32 lowercase
letters, digits, `-`, `_` and `.`, so `Publish` is refused outright; and
`terminal.keep` looks the terminal up by the address `hc ls` prints, not by its
name, so passing the name answers `no running terminal`, and a terminal started
with `--no-parent` stays in herdr-core with no pane on screen until it is given
one.

A shell the agent starts carries no proxy environment, and on this machine
github.com:443 answers nothing without one: the push waits 75 seconds and fails.
api.github.com happens to answer over a direct connection, which is why `gh`
looks fine until it uploads. The one-off way through, when no tab is open:

    git -c http.proxy=http://127.0.0.1:7897 push origin main

A release only builds the disk image and publishes it to GitHub — it must **not**
overwrite or reinstall `/Applications/Notefloat.app` or relaunch the local app,
because local installation is handled separately during testing. Follow this order:

    # 1. bump version in mygo.config.ts, draft CHANGELOG_zh.md -> user review ->
    #    translate CHANGELOG.md, commit, then build the disk image (no local install)
    bun run build

    # 2. the asset name carries no space, so the download URL needs no escaping
    mv "build/darwin-arm64/Notefloat <version> arm64.dmg" \
       "build/darwin-arm64/Notefloat-<version>-arm64.dmg"

    # 3. the checksum names the file alone, so shasum -a 256 -c works in the
    #    directory a user downloads into
    cd build/darwin-arm64 && shasum -a 256 Notefloat-<version>-arm64.dmg > SHA256SUMS.txt

    # 4. push the branch, then tag the commit the build came from
    git push origin main
    git tag v<version> && git push origin v<version>

    # 5. that version's changelog section becomes the notes file, and the
    #    first-launch note below it is appended to that file by hand
    awk '/^## <version>/{on=1; next} /^## /{on=0} on' CHANGELOG.md > /tmp/notefloat-notes.md

    # 6. the release, its disk image and its checksum (remove build/ and dist/ afterwards)
    gh release create v<version> --title "Notefloat <version>" \
      --notes-file /tmp/notefloat-notes.md \
      build/darwin-arm64/Notefloat-<version>-arm64.dmg \
      build/darwin-arm64/SHA256SUMS.txt

The disk image is uploaded last and a long upload through the proxy can drop:
`gh release create` then ends with `Post "https://api.github.com/graphql": EOF`
and leaves the release in place without its disk image. Uploading it again into
the release that exists finishes the job:

    gh release upload v<version> build/darwin-arm64/Notefloat-<version>-arm64.dmg

One release, one terminal: once the release answers with its URL, close its tab,
so the next release starts a fresh one and no idle shell keeps a proxy alive:

    herdr-app do tab.close --id <the tab id herdr-app ls prints for publish> --confirmed true

The disk image is signed ad hoc and not notarized, so macOS refuses the first
launch of a copy that came through a browser. The release notes carry the way
past it, because that is the only place a first-time installer reads:

    macOS stops the first launch: try to open it, dismiss the warning, then go to
    System Settings > Privacy & Security > Open Anyway. Or, in a terminal:
    xattr -dr com.apple.quarantine /Applications/Notefloat.app

Notarizing removes the step. An Apple Developer account plus
`macos.signingIdentity` and `macos.notarize.keychainProfile` in `mygo.config.ts`
does it; until then, the note above is not optional.

The repository is public; the first push creates it:

    gh repo create <name> --public --source=. --remote=origin --push

## 中文文件头说明

- 新增源码文件时，在文件开头添加简明中文模块说明，让读者快速了解其宏观作用。
- 说明应涵盖主要职责、具体工作、输入输出及职责范围；按文件实际情况描述，不适用的内容无需凑齐，也不逐项复述函数实现。
- 修改模块职责时，同步更新文件头说明；格式不支持注释的文件不强行插入说明。
