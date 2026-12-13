# Writing Syntext extensions

Syntext extensions are folders of plain files that you write yourself. There is no store and
no network download: you install an extension from a folder or a `.zip` on your own device.
Every language Syntext highlights out of the box is itself an extension in this format (see
[`extensions/`](../extensions)), so anything a built-in does, your extension can do too.

A complete, working example lives in
[`examples/extensions/todo-list`](../examples/extensions/todo-list). It uses every kind of
contribution described below and is covered by the test suite.

## What an extension can contribute

| Contribution | What it does | File format |
| --- | --- | --- |
| `languages` | Registers a language and the files it applies to | Fields in `extension.json` |
| `grammars` | Syntax highlighting | TextMate grammar, JSON or plist (`.tmLanguage.json`, `.tmLanguage`) |
| `languages[].configuration` | Comment toggling, auto-closing brackets, indentation | `language-configuration.json` |
| `snippets` | Tab-completable code templates | VS Code snippet JSON |
| `themes` | Editor and syntax colors | VS Code color theme JSON |
| `iconThemes` | File icons in the explorer, tabs and Quick Open | Icon theme JSON plus SVG files |
| `commands` and `keybindings` | Actions in the command palette, with optional shortcuts | JavaScript, run in a sandbox |

Grammars, themes, snippets and language configurations use the same layouts as VS Code, so
existing files of those kinds usually work unchanged. A VS Code extension package (`.vsix`)
does not: Syntext reads its own `extension.json`, not VS Code's `package.json`.

## Folder layout

```
my-extension/
  extension.json              required, at the top level
  language-configuration.json
  syntaxes/mylang.tmLanguage.json
  snippets/mylang.json
  themes/my-theme.json
  icons/icons.json
  icons/mylang.svg
  main.js                     only if you contribute commands
```

Only `extension.json` has a fixed name and place. Every other path is whatever the manifest
says, relative to the extension folder. Paths may not leave the folder.

## extension.json

```json
{
  "id": "yourname.my-extension",
  "displayName": "My Extension",
  "description": "One line about what it adds.",
  "version": "1.0.0",
  "apiVersion": 1,
  "main": "./main.js",
  "contributes": { }
}
```

| Field | Required | Rules |
| --- | --- | --- |
| `id` | yes | `publisher.name`: lowercase letters, digits and dashes, one dot. It names the install folder, so it must be unique. The `syntext.` publisher is used by the built-ins. |
| `version` | yes | Semantic version, such as `1.0.0` or `1.2.0-beta.1`. |
| `apiVersion` | yes | Must be `1`. |
| `displayName` | no | Shown in the Extensions panel. Defaults to `id`. |
| `description` | no | Shown in the Extensions panel. |
| `main` | only with `commands` | Path of the script that implements your commands. |
| `contributes` | no | The contributions below. Every list in it is optional. |

The manifest is strict JSON (no comments). The data files it points to may use comments and
trailing commas, as VS Code allows.

### languages

```json
"languages": [
  {
    "id": "todo",
    "aliases": ["Todo"],
    "extensions": [".todo"],
    "filenames": ["TODO"],
    "firstLine": "^#!.*\\btodo\\b",
    "configuration": "./language-configuration.json"
  }
]
```

`id` is required. A file is matched by exact `filenames` first, then by `extensions`
(case-insensitive, longest match wins), then by a `firstLine` regular expression tested
against its first line. `aliases[0]` is the name shown in the status bar and the language
picker. When two extensions register the same language id, the later one adds to it, and
installed extensions load after the built-ins.

### grammars

```json
"grammars": [
  {
    "language": "todo",
    "scopeName": "source.todo",
    "path": "./syntaxes/todo.tmLanguage.json"
  }
]
```

`scopeName` and `path` are required. `language` connects the grammar to a language id; leave
it out for grammars that are only included by other grammars. To inject a grammar into
others (for example, highlighting `TODO` inside comments of every language), set
`"injectTo": ["source.js", "source.ts"]` and give the grammar an `injectionSelector`.

Grammars run on the Oniguruma regular expression engine, the same one VS Code uses.

### Language configuration

Syntext applies this subset of VS Code's `language-configuration.json`:

```json
{
  "comments": { "lineComment": "#", "blockComment": ["/*", "*/"] },
  "autoClosingPairs": [{ "open": "[", "close": "]" }, ["(", ")"]],
  "indentationRules": {
    "increaseIndentPattern": "^.*:\\s*$",
    "decreaseIndentPattern": "^\\s*end\\b"
  }
}
```

Indentation patterns are compiled as JavaScript regular expressions. A pattern that only
Oniguruma understands is skipped rather than reported. Other keys are ignored.

### snippets

```json
"snippets": [{ "language": "todo", "path": "./snippets/todo.json" }]
```

The file maps a snippet name to its definition:

```json
{
  "Task": {
    "prefix": ["task", "-"],
    "body": ["- [ ] ${1:What needs doing}$0"],
    "description": "An open task"
  }
}
```

`body` is a string or a list of lines, in VS Code's snippet syntax. Syntext supports tab
stops (`$1`, `${1:default}`), the final cursor position (`$0`) and variables such as
`$TM_FILENAME` and `$CURRENT_YEAR`. A choice (`${1|one,two|}`) inserts its first option, and
a regular expression transform keeps only its tab stop.

### themes

```json
"themes": [{ "id": "todo-dusk", "label": "Todo Dusk", "uiTheme": "dark", "path": "./themes/todo-dusk.json" }]
```

`uiTheme` is `"dark"` or `"light"` and picks the matching workbench palette. The theme file
uses the VS Code layout: `tokenColors` for syntax colors (inline, or a path to a `.json` or
`.tmTheme` file), `include` to extend another theme file, and `colors` for these keys:

| Key | Colors |
| --- | --- |
| `editor.background` | Editor background |
| `editor.foreground` | Default text |
| `editor.lineHighlightBackground` | Current line |
| `editor.selectionBackground` | Selection |
| `editorCursor.foreground` | Cursor |
| `editorLineNumber.foreground` | Line numbers |
| `editorLineNumber.activeForeground` | Current line number |
| `focusBorder` | Accent color for focus rings and active items |

Other workbench colors follow the theme's dark or light kind. Pick a theme with
**Preferences: Color Theme** in the command palette.

### iconThemes

```json
"iconThemes": [{ "id": "todo-icons", "label": "Todo Icons", "path": "./icons/todo-icons.json" }]
```

```json
{
  "iconDefinitions": { "todo-file": { "iconPath": "./todo-file.svg" } },
  "fileExtensions": { "todo": "todo-file" },
  "fileNames": { "TODO": "todo-file" },
  "languageIds": { "todo": "todo-file" },
  "file": "todo-file",
  "folder": "todo-file",
  "folderExpanded": "todo-file"
}
```

Icons must be SVG files of 64 KiB or less; `iconPath` is relative to the icon theme file.
Lookups go by exact file name, then the longest matching extension, then language. Files and
folders your theme does not cover keep Syntext's own icons, so a theme can cover a single
file type. Pick a theme with **Preferences: File Icon Theme**.

### commands and keybindings

```json
"commands": [
  { "command": "example.todo-list.toggleTask", "title": "Todo: Toggle Task Done" }
],
"keybindings": [
  { "command": "example.todo-list.toggleTask", "key": "mod+alt+x" }
]
```

Command ids must start with your extension id and a dot. Every keybinding must name a
command from your own `commands` list.

Keys are written like `ctrl+shift+p`, `alt+left` or `f12`. Modifiers are `ctrl`, `shift`,
`alt`, `meta` and `mod`, where `mod` means Ctrl on Windows, Linux and Android and Cmd on
macOS. Named keys include `left`, `right`, `up`, `down`, `enter`, `escape`, `space`, `tab`,
`delete` and `plus`. Two-step chords are not supported. When an extension uses keys that a
built-in command already has, the built-in command keeps them, so pick keys that are free.
The command palette shows every shortcut in use.

## Scripts

`main` points to a single JavaScript ES module that exports `activate`. Syntext calls it
once, the first time one of your commands runs, and passes the API object:

```js
export function activate(syntext) {
    syntext.commands.register("example.todo-list.countTasks", async () => {
        const editor = await syntext.editor.getActive();
        if (editor === null) {
            return;
        }
        const open = editor.text.split("\n").filter((line) => line.includes("[ ]")).length;
        await syntext.window.showMessage(`${open} open tasks.`, "info");
    });
}
```

### API version 1

| Member | Description |
| --- | --- |
| `apiVersion` | `1`. |
| `extensionId` | Your extension's id. |
| `commands.register(command, handler)` | Connects a command from your manifest to a function. The function may return a promise. Registering a command your manifest does not list throws. |
| `editor.getActive()` | Resolves to `{ path, languageId, text, selection: { from, to } }` for the focused editor, or `null`. |
| `editor.replaceRange(from, to, text)` | Replaces text in the focused editor. |
| `editor.setSelection(from, to)` | Moves the selection in the focused editor. |
| `window.showMessage(message, kind)` | Shows a notification. `kind` is `"info"`, `"warning"` or `"error"`. |
| `log(...values)` | Writes to the developer console, prefixed with your extension id. |

Offsets are counted in UTF-16 code units, the same as JavaScript string indexes, so
`editor.text.slice(from, to)` is the selected text.

### The sandbox

Each extension's script runs in its own Web Worker. Before your module loads, Syntext removes
network access (`fetch`, `XMLHttpRequest`, `WebSocket` and similar), storage (`indexedDB`,
`caches`), nested workers and `importScripts`, and the app's Content Security Policy blocks
loading code from anywhere else. Your script cannot read or write files; it only sees the
editor text the API hands it.

Because the module is loaded on its own, it cannot `import` other files. Bundle your code
into one file if you split it up while writing it.

The sandbox keeps extensions apart from the app and from each other. It is not a hardened
security boundary, so install only extensions you wrote or have read.

## Installing

Open the Extensions panel (**View: Toggle Extensions Panel**, Ctrl+Shift+X on desktop).

- **From a folder** (desktop): choose the folder that holds `extension.json`. Syntext copies
  it, skipping `.git` and `node_modules`. Edit your source folder and install again to update.
- **From a zip** (desktop and Android): zip the folder and choose the `.zip`. The archive may
  hold the files at its root or inside one top-level folder, which is what zipping a folder
  produces.

To make the zip on Linux: `cd examples/extensions && zip -r todo-list.zip todo-list`. On
Windows PowerShell: `Compress-Archive examples\extensions\todo-list todo-list.zip`.

Installing an extension whose id is already installed replaces it. If the new copy fails to
install, the old copy is kept. Installed extensions can be switched off or uninstalled from
the same panel; built-ins can be neither.

### Limits

| Limit | Value |
| --- | --- |
| Zip size | 50 MiB |
| Files in one extension | 2,000 |
| Total unpacked size | 200 MiB |
| Size of one file Syntext reads | 16 MiB |
| Size of one icon | 64 KiB |
| `extension.json` size | 1 MiB |

Archives may not contain symbolic links or paths that leave the extension folder.

### Where extensions are stored

Installed extensions are copied into an `extensions` folder inside Syntext's app data folder,
one folder per extension id:

| Platform | Folder |
| --- | --- |
| Linux | `~/.local/share/dev.syntext.editor/extensions` |
| Windows | `%APPDATA%\dev.syntext.editor\extensions` |
| Android | The app's private storage |

## When something goes wrong

- A manifest that fails validation, such as one with a missing `version` or a keybinding for
  an undeclared command, is listed in the Extensions panel with the problem.
- A grammar, theme, icon theme, snippet file or language configuration that cannot be read
  or parsed is skipped, with a notification the first time Syntext needs it.
- An error thrown from `activate` or from a command handler is shown as an error
  notification.
- `syntext.log` writes to the developer console, which is available when you run Syntext
  with `npm run tauri dev`.
