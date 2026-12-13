# Changelog

All notable changes to Syntext are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release's section becomes the notes of its GitHub Release, so add your changes under
Unreleased as you go, and rename that heading to the new version before you push its tag.

## [Unreleased]

### Added

- The file explorer has a right-click menu (long-press on Android) with New File, New Folder,
  Cut, Copy, Paste, Copy Path, Copy Relative Path, Show in File Manager, Rename and Delete.
- Select several entries in the explorer with Ctrl+click, Shift+click, Shift+arrow keys or
  Ctrl+A.
- Rename entries in place with F2, and type new file and folder names directly in the tree.
- Drag entries in the explorer to move them into another folder, or hold Ctrl to copy them.
  Closed folders open when you hover over them while dragging.
- Cut, copy and paste files and folders with Ctrl+X, Ctrl+C and Ctrl+V in the explorer.
  Pasting next to an entry with the same name adds "copy" to the new name.
- Deleting moves files to the system trash on Linux and Windows. Shift+Delete deletes them
  permanently, after a confirmation.
- The explorer picks up files that other programs add, change or delete in the open folders.
- Open files follow their file when you rename or move it, and tabs of deleted files close
  unless they have unsaved changes.
- Drag editor tabs to reorder them, move them to another editor group, or drop them on any
  edge of a panel or of the window to open a new editor group on that side.
- Drag files from the explorer onto an editor group to open them there, or onto an edge to
  open them in a new group.
- Split Editor Down, next to Split Editor Right, in each editor group's header and in the
  command palette.

### Changed

- The title bar buttons show an icon of the panel or view they open, and a panel's button is
  highlighted while that panel is open.
- The maximize button in a panel header switches to a restore button while the panel is
  maximized. Opening a panel that a maximized panel hides restores the layout.
- A single click on a file in the explorer opens it and keeps the keyboard in the explorer,
  so F2 and Delete act on that file. Double-click or Enter moves the keyboard to the editor.

### Fixed

- Splitting an editor did nothing after a restart when the saved layout came from an
  earlier split or tab drag.

### Removed

- The logo in the title bar.

## [0.1.0] - 2026-12-13

First release.

### Added

- Code editor with TextMate syntax highlighting for 24 languages, multiple cursors, bracket
  matching, auto-closing pairs, comment toggling, snippets and word-based completion.
- Workspace explorer, editor tabs with unsaved markers, split editors and Go to File.
- Find and replace in a file, and search and replace across the workspace, which respects
  `.gitignore`.
- Go to Line, Go to Symbol, back and forward history, breadcrumbs and Go to Definition
  without a language server.
- Dockable desktop panels whose layout is kept between sessions, and a phone layout with
  tabs and bottom sheets.
- Integrated terminal on Linux and Windows.
- Extensions you write yourself for languages, grammars, themes, icon themes, snippets and
  commands.
- Installers for Windows (`.exe`), Linux (`.deb` and AppImage) and Android (`.apk`), with a
  `SHA256SUMS` file.

[Unreleased]: https://github.com/cresmarmat-an/syntext/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/cresmarmat-an/syntext/releases/tag/v0.1.0
