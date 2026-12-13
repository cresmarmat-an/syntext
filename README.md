<p align="center"><img src="assets/brand/logo-light.png" alt="Syntext" width="96"></p>

# Syntext

Syntext is a code editor for Linux, Windows and Android, built from one codebase. It has a
frameless desktop window with dockable panels, and a phone layout that turns the same panels
into tabs and bottom sheets.

## Features

- **Editing:** TextMate syntax highlighting for 24 languages, multiple cursors, bracket
  matching, auto-closing pairs, comment toggling, snippets and word-based completion.
- **Files:** a workspace explorer where you can create files and folders, editor tabs with unsaved
  markers, split editors, and Go to File (Ctrl+P).
- **Search:** find and replace in the current file, with regular expressions, and search and
  replace across the workspace, which respects `.gitignore`.
- **Navigation:** Go to Line, Go to Symbol, back and forward history, breadcrumbs, and Go
  to Definition, which finds declarations in the current file, open files and the workspace
  without a language server.
- **Layout:** drag any panel to dock it beside, above, below or into another; the layout is
  kept between sessions. On phones, panels open as tabs and bottom sheets.
- **Terminal:** an integrated terminal running your shell (desktop only).
- **Extensions:** add languages, grammars, themes, icon themes, snippets and commands with
  extensions you write yourself. See [Writing Syntext extensions](docs/extensions.md).

Open the command palette with Ctrl+Shift+P or F1 to see every command and its shortcut.

## Stack

| Part | Built with |
| --- | --- |
| App shell | [Tauri 2](https://tauri.app) (Rust) |
| Frontend | TypeScript, [Vite](https://vite.dev) |
| Editor | [CodeMirror 6](https://codemirror.net) with [vscode-textmate](https://github.com/microsoft/vscode-textmate) and Oniguruma for highlighting |
| Docking | [dockview](https://dockview.dev) |
| Terminal | [xterm.js](https://xtermjs.org) on the frontend, [portable-pty](https://crates.io/crates/portable-pty) in Rust |
| Native file work | Rust: workspace confinement, gitignore-aware search, extension installs |

## Layout of the repository

| Path | Contents |
| --- | --- |
| `src/core` | Platform-free logic: text model helpers, keybindings, snippet syntax |
| `src/editor` | CodeMirror setup, TextMate highlighting, symbols |
| `src/extensions` | Extension manifest parsing, registry, themes, the script sandbox |
| `src/shell`, `src/ui` | The desktop and phone shells, panels and controls |
| `src/workspace`, `src/app` | Open documents, workspace state, commands and settings |
| `src/platform` | The bridge to the Rust backend, and an in-memory backend for tests |
| `src-tauri/src` | Rust commands: files, workspace search, terminal, extension store |
| `extensions` | Built-in extensions, in the same format users write |
| `examples/extensions` | A complete example extension |
| `docs` | Documentation |

## Building

You need Node.js 20 or later, Rust 1.77.2 or later, and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform.

```sh
npm install
npm run tauri dev      # run the desktop app with hot reload
npm run tauri build    # build installers for the current platform
```

On Linux, `npm run tauri build` produces `.deb`, `.rpm` and AppImage packages in
`src-tauri/target/release/bundle`. On Windows it produces an `.msi` and an NSIS installer.

### Android

Install Android Studio with the SDK, NDK and a JDK as the Tauri prerequisites describe, then:

```sh
npm run tauri android init     # once, generates the Android project
npm run tauri android dev      # run on a connected device or emulator
npm run tauri android build    # build an APK and AAB
```

The terminal is not available on Android, and extensions install from `.zip` files there.

## Checks

```sh
npm run typecheck
npm test                                   # frontend tests (Vitest)
cd src-tauri && cargo test                 # backend tests
cd src-tauri && cargo clippy --all-targets
```

## License

Syntext is licensed under the Apache License 2.0; see [LICENSE](LICENSE). Bundled
third-party code and grammars are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
