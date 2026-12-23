# Changelog

All notable changes to Syntext are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Each release's section becomes the notes of its GitHub Release, so add your changes under
Unreleased as you go, and rename that heading to the new version before you push its tag.

## [Unreleased]

### Fixed

- The terminal in the bottom panel had a darker box than the panel around it. It now uses the
  panel's own background in every theme, also after switching themes with a terminal open.

## [0.1.8] - 2026-12-22

### Added

- Corner roundness in Settings, under Appearance: from 0% for square corners to 200%, it
  changes the corners of panels, buttons, tabs, menus, dialogs and the phone layout together.
- An update button above Settings at the bottom of the view icons, drawn as two arrows
  circling each other. It checks for updates until a newer release is found, then turns into a
  button that installs it. Every update action in Settings, More and the phone's title bar uses
  the same icon.

### Changed

- The logo's six lines are now brushed silver, each running from white on the left into cool
  steel on the right, with a soft shadow beneath so they read on light backgrounds too. This
  covers the app icon, the Windows icon and installer picture, the Linux and Android icons, the
  README and the mark inside the app. The Android themed icon stays one color.
- A new, more organized desktop layout. A toolbar runs along the top with the app menu, Back
  and Forward on the left and a Go to File field with its shortcut in the middle. Settings sits
  at the bottom of the view icons, in line with them, and the line beside the window buttons is
  gone. The window opens maximized. The view icons, the side bar, the tab strip and the status bar share one frame
  around the editor, split by thin lines. The Explorer names the open folder once, with its
  buttons beside it, and Outline sits under it as its own section. Text uses the system font
  in clearer sizes and weights, and links in the Markdown preview are underlined.
- Settings groups each tab under small headings (such as Text, Indentation and Display), with
  every switch and field in one column on the right.
- Built-in file and folder icons are the logo's steel instead of a color per language.
- Accents follow the logo: switches, main buttons, selected rows, the icons in Settings and
  the phone's tab bar run from white into cool steel like the logo's lines. The open tab is
  marked by its raised tile alone, with no line under it. Light themes use a deeper run of the same colors, so text on it stays easy to read.
- Phones look and feel like a native phone app. The open file's name is a large title, with
  its folder under it, and folds into a small centered title once the text scrolls; a tap on it
  opens Go to File. The status line sits under the title, the editor runs edge to edge without
  a tab strip (open files are under Tabs), and a frosted tab bar along the bottom shows each
  item's icon over its label, with the open one filled in steel. Sheets have a grabber and
  rounded top corners, and their lists (files, open files, More) are inset groups on a slightly
  deeper page. Text follows one scale (34 for titles, 17 for rows, 13 for notes), and every
  button and row is at least 44 pixels tall.
- Settings on phones is a list of areas under a large title; each area opens on its own
  screen with a back button, as inset groups of rows. Switches have phone proportions, choices
  show their value on the right with a chevron, and numbers sit in small fields on the right.
- The welcome screen looks like an empty editor: the logo, then Open Folder, Open File (Open
  Syntext Folder on phones), New File and Show All Commands with their keys on the right, and
  the recent folders in the same plain rows. This applies on desktop and phones.
- The default dark and light editor backgrounds match the new surfaces.

## [0.1.7] - 2026-12-16

### Added

- Live preview for Markdown, HTML, SVG, CSV, TSV and JSON files. Open it with the eye button
  in the tab bar, Toggle Preview in the command palette, or Ctrl+Shift+V. It updates as you
  type and shows beside the text on wide windows, or in its place on phones and narrow
  splits. The preview follows the part of the file the editor shows.
- Markdown preview: headings, tables, task lists, code blocks and pictures stored next to the
  file. Links to other files open them; links to headings jump there. Pictures from the web
  are not loaded and show their description instead.
- HTML preview: the page with its local stylesheets and pictures. Scripts never run, and
  nothing is loaded from the web.
- JSON preview: a tree you can fold. A mistake in the file shows its line and column, with a
  button that moves the cursor there. JSON with comments is read as such.
- CSV and TSV preview: a table with the first row as the header and numbered rows.
- Reopen Closed Editor (Ctrl+Shift+T).
- Sort Lines Ascending and Descending, Delete Duplicate Lines, Trim Trailing Whitespace, Join
  Lines (Ctrl+Shift+J), and Transform to Uppercase, Lowercase and Title Case. Line commands
  work on the selected lines, or on the whole file when nothing is selected.
- Format JSON (Shift+Alt+F), using the editor's indentation.
- The status bar counts selected characters across every cursor and says how many cursors
  there are.

### Changed

- The logo's six lines now each have their own syntax color (purple, blue, teal, green,
  orange and red), so the mark stands out on dark and light backgrounds, with no white outline
  around it. This covers the app icon, the Windows icon and installer picture, the Linux
  icons, the Android launcher icon and the mark inside the app.
- The workbench has depth. The frame (title bar, activity bar, status bar), the side bar and
  bottom panel, and the editor now sit on separate layers, from darkest to lightest in the
  dark theme. Each lower layer shows a soft shadow where a higher one meets it, so the
  editor reads as the top sheet.
- The open file's tab rises out of the tab strip with a shadow on either side, and the find
  bar floats over the text.
- Menus, tooltips and notifications use one elevation; the command palette, dialogs and
  Settings sit higher with a deeper shadow. Search boxes and text fields look recessed;
  buttons look raised.
- The shown view in the activity bar and the open tab in Settings are marked by a filled
  tile, in place of the accent line along their edge.
- The welcome card carries a thin line in the logo's colors along its top edge.
- On phones the title bar and the bottom bars cast soft shadows on the editor, and the status
  line shares the bottom bar's surface.
- The default dark and light editor backgrounds are a touch lighter, so the editor stands out
  from the side bar.

## [0.1.6] - 2026-12-16

### Changed

- New phone layout. A bottom bar with labels (Files, Search, Tabs, Commands, More) is always
  in reach, and each opens as a sheet above it. Tabs lists the open files with a close button
  on each; More holds Go to Line, Outline, Save All, Open Folder, Settings and the rest. The
  title bar shows the open folder and file in a box that opens Go to File. In landscape the bar
  becomes a rail on the left and sheets open beside it.
- Tabs, close buttons, file rows and the coding key row are finger sized on phones. Swipe a
  sheet down by its top to close it.

### Fixed

- Android: Back closes the open sheet, menu, dialog, command palette or Settings page instead
  of closing the app.
- Phones: the bottom bar no longer disappears for good after tapping into the editor. While the
  keyboard is up the coding keys take its place, and a Hide Keyboard key brings it back.
- Phones: the keyboard no longer covers the bottom of the editor and the coding keys; the
  layout shrinks to the part of the screen left visible and keeps the cursor in view.
- Phones: reopening the last files at launch no longer focuses the editor, so the keyboard
  does not pop up over them.

## [0.1.5] - 2026-12-15

### Added

- Pictures, PDF files, Word documents (.docx), audio and video now open in read-only tabs
  instead of as unreadable text. Pictures: PNG, JPEG, GIF, WebP, BMP, ICO and AVIF. Audio:
  MP3, WAV, OGG, M4A and FLAC. Video: MP4, WebM and OGV. PDF pages keep their text
  selectable, and pictures, PDF and Word tabs zoom with their toolbar buttons, Ctrl+wheel
  and Ctrl+= / Ctrl+- / Ctrl+0. Older .doc files still open as text.
- Close Folder in the File menu and the command palette. The next launch starts without a
  folder instead of reopening it.
- A tab menu on right click (long press on phones) with Close, Close Others, Close to the
  Right, Close Saved, Close All, Copy Path and Copy Relative Path. Close Other Editors is
  also in the File menu, and Close Saved Editors is in the command palette.
- Middle-click closes a tab.
- Check for Updates in the Help menu, and an Updates tab in Settings that shows the
  installed version with a Check for Updates button.
- When a newer release is out, an install button appears beside the minimize button. It
  stays until you update, and pressing it offers the install.

### Changed

- Settings is split into tabs, each with an icon: Editor, Appearance, Files, Updates,
  Keyboard and Extensions. Searching looks through every tab at once. Arrow keys move
  between the tabs.
- Every tab shows its close button, not only the active one, and on touch screens the
  button is larger.
- With the update setting on, Syntext looks for a new release at every launch and every
  few hours, so the install button shows up without waiting a day. The notice itself still
  comes at most once a day.
- The title bar no longer has the side bar and panel buttons or the divider beside the
  window buttons. Ctrl+B, Ctrl+J and the View menu still show and hide them.
- The dotted grid behind the empty editor and the welcome screen is gone.
- Menu items that cannot run right now, such as Close Folder with no folder open, are
  dimmed.
- Open tabs of pictures, PDF and Word files come back after a restart like text files do.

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

[Unreleased]: https://github.com/cresmarmat-an/syntext/compare/v0.1.8...HEAD
[0.1.8]: https://github.com/cresmarmat-an/syntext/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/cresmarmat-an/syntext/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/cresmarmat-an/syntext/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/cresmarmat-an/syntext/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/cresmarmat-an/syntext/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/cresmarmat-an/syntext/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/cresmarmat-an/syntext/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/cresmarmat-an/syntext/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/cresmarmat-an/syntext/releases/tag/v0.1.0
