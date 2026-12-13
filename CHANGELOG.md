# Changelog

All notable changes to Syntext are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release's section becomes the notes of its GitHub Release, so add your changes under
Unreleased as you go, and rename that heading to the new version before you push its tag.

## [Unreleased]

### Changed

- The title bar's panel buttons no longer have an underline. An open panel's button keeps
  its tinted background and accent-colored icon.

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

[Unreleased]: https://github.com/cresmarmat-an/syntext/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/cresmarmat-an/syntext/releases/tag/v0.1.0
