# Changelog

All notable changes to Syntext are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release's section becomes the notes of its GitHub Release, so add your changes under
Unreleased as you go, and rename that heading to the new version before you push its tag.

## [Unreleased]

## [0.1.4] - 2026-12-15

### Added

- A new desktop layout. A bar of view icons on the window edge switches the side bar between
  Explorer, Search and Extensions; clicking the active icon hides the side bar. The Explorer
  shows the folder tree with a collapsible Outline section under it.
- A bottom panel with Terminal and Output tabs. Ctrl+J shows or hides it, and it can be
  maximized to fill the editor space. Terminal tabs appear only when two or more terminals
  are open.
- An Output view that keeps every notification from this session, so a message that
  disappeared before you read it can still be found. Ctrl+Shift+U opens it, and the bell in
  the status bar shows how many warnings and errors you have not seen.
- A menu button in the title bar with File, Edit, View, Go, Preferences and Help menus, each
  showing its shortcuts.
- A search box in the middle of the title bar that shows the open folder and opens Go to
  File when clicked.
- Breadcrumbs above the editor with the open file's folder path, with a setting to hide them.
- A Side bar position setting to put the view icons and side bar on the right.
- Undo, Redo, Find and Replace in File, Close All Editors and Reset Layout commands.
- The size of the side bar and the panel, and which views were open, are kept between
  launches.

### Changed

- The whole interface is flatter: no rounded cards or gaps between parts, thin separators,
  and uppercase section titles. The tab of the open file in the group you are working in
  has an accent line, and the buttons of other groups are dimmed.
- On phones the editor fills the width with no frame around it, and the folder path above
  the text is hidden because the title bar already shows it.
- The app icon is the bare Syntext mark with no rounded square behind it. On Android the
  adaptive icon background is transparent, and a monochrome icon is included for themed
  icons.

### Fixed

- An extra empty editor group could appear beside the editor at startup, because the first
  group was added to the layout twice.
- Split editor groups were restored at launch as empty groups, because reopened files all go
  to one group. Splits are no longer restored.

## [0.1.3] - 2026-12-14

### Added

- Zoom the editor text: Ctrl+mouse wheel, Ctrl+= and Ctrl+-, a pinch with two fingers on
  Android, and Ctrl+0 to go back to the default size. The size is kept in Settings, and the
  line at the top of the editor stays in place while you zoom.
- Ctrl+Tab and Ctrl+Shift+Tab switch to the next and previous tab, as do Ctrl+PageDown and
  Ctrl+PageUp.
- The mouse wheel scrolls the tab strip when more tabs are open than fit.

### Changed

- The daily update check no longer opens a dialog at launch. A newer version shows up as a
  notification with What's New and Install buttons, so it never interrupts typing. Check for
  Updates in the command palette still asks in a dialog.

### Fixed

- Long lines were cut off at the edge of the editor, and Shift+wheel, a sideways trackpad
  swipe or a touch drag could not scroll them into view. The editor grew to the width of its
  longest line and the panel hid the rest; it now stays inside the panel and scrolls.
- Closing the command palette or Quick Open jumped the editor back to the top of the file,
  because the editor was focused again without keeping its scroll position.
- Switching back to a tab lost its scroll position, and the horizontal position was never
  kept.
- Ctrl++ on keyboards where plus needs Shift, and the number pad's plus key, did not zoom.
- Shortcuts with Shift+Tab, such as Ctrl+Shift+Tab, did not work on Linux, where the
  system reports that key differently.
- Pinching on Android scaled the whole app instead of the text.
- A failed attempt to open the release page said that the update could not be installed.

## [0.1.2] - 2026-12-14

### Added

- Android: Open Folder opens any folder in the phone's storage. The first time, Syntext
  explains why it needs All files access and then opens Android's setting for it. Without it,
  the app's own Syntext folder still works.
- Open with Syntext: file managers on Windows, Linux and Android offer Syntext for text and
  code files such as .txt, .md, .json, .js, .ts, .py, .rs, .lua and .luau. Syntext is added to
  the list without becoming the default app. The file opens together with its folder.
- On Android, a file another app shares with Syntext opens as a copy in the Opened files
  folder when Syntext cannot reach the original, and Syntext says so.
- Updates: once a day Syntext checks the GitHub Releases page and asks before installing a
  newer version. The Windows installer, the AppImage and the .deb update themselves and
  restart, the Android app downloads the new APK and opens Android's installer, and builds
  without update files open the release page. Check for Updates in the command palette
  checks right away, and Settings, Updates turns the daily check off.
- Holding a title bar button on Android shows its name.

### Changed

- Clearer title bar icons: the command palette is a lightning bolt, the Files panel is a
  folder with its tree of files, and Settings is a gear. Each button names itself when you
  hover over it.
- Syntext is described as a lightweight text editor.
- The release steps in the README use YOUR_TAG instead of a fixed version.

## [0.1.1] - 2026-12-14

### Added

- Syntext reopens the folder you last worked in, with the files you had open and the same
  file in front.
- Open File (desktop) opens a single file. A file outside the open folder opens its folder
  first. The welcome screen has an Open File button too.
- Open Recent Folder lists the folders you opened before.
- An empty editor shows quick actions with their shortcuts: Go to File, New File, Open File,
  Search in Files and Show All Commands.
- The status bar is clickable: the folder name opens a recent folder, Ln and Col goes to a
  line, the language name changes the language, and Unsaved saves the file.
- Settings page, opened with Ctrl+, (Cmd+, on macOS), the gear in the title bar or Open
  Settings in the command palette. It has a search box, applies every change at once, keeps
  it for next time, and each changed setting has its own reset button.
- Editor settings: font family and size, tab size, spaces or tabs, word wrap, line numbers,
  current line highlight, bracket matching and auto-closing brackets.
- Appearance settings: color theme, file icon theme and window zoom (desktop).
- File settings: auto save after a delay or when Syntext loses focus, trim trailing
  whitespace and add a final newline on save, line endings for new files, and the files and
  folders the explorer and Go to File leave out, with * and ? patterns.
- Keyboard shortcuts (desktop): see every command's shortcut, change it by pressing the new
  keys, remove it or reset it. Taking a shortcut that another command uses asks first.
- The indentation item in the status bar shows Spaces or Tab Size and opens its settings.

### Changed

- The Windows installer, its uninstaller and its sidebar picture use the Syntext logo in
  place of the default installer icon.
- The Android launcher icon has the logo on its own dark background, so round and squircle
  icon shapes no longer crop it, and Android's themed icons get a monochrome version.
- The title bar's panel buttons no longer have an underline. An open panel's button keeps
  its tinted background and accent-colored icon.

### Fixed

- The first terminal no longer takes the keyboard from the editor when Syntext starts.
- Showing the terminal again with Ctrl+` puts the keyboard in the terminal.
- Side panels no longer get a little narrower each time Syntext starts. Panel sizes now come
  back exactly as you left them.

## [0.1.0] - 2026-12-13

First release.

### Added

- Code editor with TextMate syntax highlighting for 24 languages, multiple cursors, bracket
  matching, auto-closing pairs, comment toggling, snippets and word-based completion.
- File explorer with a right-click menu (long-press on Android): New File, New Folder, Cut,
  Copy, Paste, Copy Path, Copy Relative Path, Show in File Manager, Rename and Delete.
- Select several explorer entries with Ctrl+click, Shift+click, Shift+arrow keys or Ctrl+A,
  rename in place with F2, and type new file and folder names directly in the tree.
- Drag explorer entries into another folder to move them, or hold Ctrl to copy them. Closed
  folders open when you hover over them while dragging.
- Deleting moves files to the system trash on Linux and Windows. Shift+Delete deletes them
  permanently, after a confirmation.
- The explorer picks up files that other programs add, change or delete, open files follow
  their file when it is renamed or moved, and tabs of deleted files close unless they have
  unsaved changes.
- Editor tabs with unsaved markers, and Go to File.
- Split editors right or down. Drag tabs to reorder them, move them to another editor group,
  or drop them on any edge of a panel or of the window to open a new group on that side.
  Files dragged from the explorer open the same way.
- Find and replace in a file, and search and replace across the workspace, which respects
  `.gitignore`.
- Go to Line, Go to Symbol, back and forward history, breadcrumbs and Go to Definition
  without a language server.
- Dockable desktop panels whose layout is kept between sessions, with maximize and restore,
  and a phone layout with tabs and bottom sheets.
- Title bar buttons that show an icon of the panel or view they open, highlighted while that
  panel is on screen.
- Integrated terminal on Linux and Windows.
- Extensions you write yourself for languages, grammars, themes, icon themes, snippets and
  commands.
- Installers for Windows (`.exe`), Linux (`.deb` and AppImage) and Android (`.apk`), with a
  `SHA256SUMS` file.

[Unreleased]: https://github.com/cresmarmat-an/syntext/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/cresmarmat-an/syntext/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/cresmarmat-an/syntext/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/cresmarmat-an/syntext/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/cresmarmat-an/syntext/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/cresmarmat-an/syntext/releases/tag/v0.1.0
