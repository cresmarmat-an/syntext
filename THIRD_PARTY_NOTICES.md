# Third-party notices

Syntext ships the following third-party code and data. Each keeps its own license; the full
license texts are in the packages themselves (`node_modules/<name>/LICENSE`, or the crate
source for Rust crates).

## Frontend packages

| Package | License |
| --- | --- |
| @codemirror/autocomplete, commands, language, search, state, view | MIT |
| @tauri-apps/api, @tauri-apps/plugin-dialog | MIT or Apache-2.0 |
| @xterm/xterm, @xterm/addon-fit | MIT |
| dockview-core | MIT |
| vscode-textmate | MIT |
| vscode-oniguruma (includes the Oniguruma library, BSD-2-Clause) | MIT |
| tm-grammars (grammar collection; see the grammars below) | MIT |

## Rust crates

| Crate | License |
| --- | --- |
| tauri, tauri-plugin-dialog | Apache-2.0 or MIT |
| serde, serde_json, thiserror | MIT or Apache-2.0 |
| fancy-regex | MIT |
| ignore | Unlicense or MIT |
| zip | MIT |
| portable-pty | MIT |
| dunce | CC0-1.0, MIT-0 or Apache-2.0 |

These crates pull in further dependencies; `cargo tree` in `src-tauri` lists them all.

## TextMate grammars

The built-in language extensions copy these grammars from the tm-grammars package at build
time (`npm run sync-grammars`). They are not stored in this repository.

| Grammars | Origin | License |
| --- | --- | --- |
| TypeScript, TSX, JavaScript, JSX, JSON, JSONC, CSS, SCSS, HTML, Markdown, Python, Rust, Go, C, C++, C++ macro, C#, Java, Lua, Shell, XML, SQL | [microsoft/vscode](https://github.com/microsoft/vscode) extensions | MIT |
| Regular expressions (used by Python) | [MagicStack/MagicPython](https://github.com/MagicStack/MagicPython) | MIT |
| Luau | [JohnnyMorganz/Luau.tmLanguage](https://github.com/JohnnyMorganz/Luau.tmLanguage) | See its LICENSE.md |
| YAML | [textmate/yaml.tmbundle](https://github.com/textmate/yaml.tmbundle) | No license file published upstream |
| TOML | [textmate/toml.tmbundle](https://github.com/textmate/toml.tmbundle) | No license file published upstream |
