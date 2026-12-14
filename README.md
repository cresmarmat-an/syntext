<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-light.png">
    <img src="assets/brand/logo-dark.png" alt="Syntext logo" width="112">
  </picture>
</p>

<h1 align="center">Syntext</h1>

<p align="center">
  <a href="https://github.com/cresmarmat-an/syntext/actions/workflows/ci.yml"><img src="https://github.com/cresmarmat-an/syntext/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://github.com/cresmarmat-an/syntext/actions/workflows/release.yml"><img src="https://github.com/cresmarmat-an/syntext/actions/workflows/release.yml/badge.svg" alt="Release status"></a>
  <a href="https://github.com/cresmarmat-an/syntext/releases/latest"><img src="https://img.shields.io/github/v/release/cresmarmat-an/syntext?display_name=tag&sort=semver" alt="Latest release"></a>
</p>

Syntext is a lightweight text editor for Linux, Windows and Android, built from one codebase.
It opens plain text the moment you need it, and colors and understands code when the file is
code: syntax highlighting, search across a folder, quick navigation and, on the desktop, a
built-in terminal. On the desktop it runs in a frameless window with panels you can drag and
dock anywhere; on a phone the same panels become tabs and bottom sheets. You can teach it new
languages, themes and commands with extensions you write yourself.

## Features

- **Editing:** TextMate syntax highlighting for 24 languages, multiple cursors, bracket
  matching, auto-closing pairs, comment toggling, snippets and word-based completion.
- **Files:** a workspace explorer with multi-select, inline rename, a right-click menu,
  drag and drop, cut, copy and paste, and delete to the system trash, which picks up changes
  made outside the editor; editor tabs with unsaved markers, split editors, and Go to File
  (Ctrl+P).
- **Search:** find and replace in the current file, with regular expressions, and search and
  replace across the workspace, which respects `.gitignore`.
- **Navigation:** Go to Line, Go to Symbol, back and forward history, breadcrumbs, and Go
  to Definition, which finds declarations in the current file, open files and the workspace
  without a language server.
- **Layout:** drag any panel or editor tab to dock it beside, above, below or into another,
  float or maximize panels, and reset the layout from the command palette; the layout is kept
  between sessions. On phones, panels open as tabs and bottom sheets.
- **Terminal:** an integrated terminal running your shell (desktop only).
- **Open with Syntext:** file managers on Windows, Linux and Android offer Syntext for text
  and code files, without making it the default app.
- **Phone storage:** on Android, Open Folder asks for All files access once, then opens any
  folder in the phone's storage. The app's own Syntext folder works without it.
- **Updates:** once a day Syntext checks the GitHub Releases page and asks before installing a
  newer version. Turn it off under Settings, Updates.
- **Extensions:** add languages, grammars, themes, icon themes, snippets and commands with
  extensions you write yourself. See [Writing Syntext extensions](docs/extensions.md).

Open the command palette with Ctrl+Shift+P or F1 to see every command and its shortcut.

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
Opening folders outside the app uses the All files access permission. Google Play only allows
that permission for some kinds of apps, so a Play Store release would need to use Android's
folder picker instead; the APKs on the Releases page are not affected.

## Checks

```sh
npm run typecheck
npm test                                   # frontend tests (Vitest)
cd src-tauri && cargo test                 # backend tests
cd src-tauri && cargo clippy --all-targets
```

## Releases

The CI workflow checks every push and pull request to `main` on Linux and Windows. To publish
a release, set the new version in `package.json`, `src-tauri/tauri.conf.json` and
`src-tauri/Cargo.toml`, rename the Unreleased section of [CHANGELOG.md](CHANGELOG.md) to the
new version, commit, and push a matching tag. Replace `YOUR_TAG` with the new version
number after a `v`, matching the version you set:

```sh
git tag YOUR_TAG
git push origin YOUR_TAG
```

The release workflow then builds a `.deb`, an AppImage, a Windows installer and an Android
APK, and attaches them to a GitHub Release for that tag, with that version's changelog section
as the release notes. Running the workflow by hand from
the Actions tab builds the same files without publishing them.

### Signing

Every release includes a `SHA256SUMS` file. Signing is set up through repository secrets under
Settings, Secrets and variables, Actions. Each platform signs only when its secrets are present.

**Android.** Without a key the APK is debug-signed with a new key on every build: it installs,
but no later release can update it, so the old version has to be uninstalled first. Create a keystore
once and keep it safe, because losing it means you can never ship updates to the same app:

```sh
keytool -genkeypair -v -keystore syntext-release.keystore -alias syntext \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w 0 syntext-release.keystore > keystore.txt
```

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | The contents of `keystore.txt` |
| `ANDROID_KEYSTORE_PASSWORD` | The keystore password |
| `ANDROID_KEY_ALIAS` | `syntext`, or the alias you chose |
| `ANDROID_KEY_PASSWORD` | The key password |

**Windows.** Without a certificate the installer is unsigned and Windows warns about an unknown
publisher. To sign it, get a code-signing certificate issued in your name by a certificate
authority, export it as a `.pfx` file, and add:

| Secret | Value |
| --- | --- |
| `WINDOWS_CERTIFICATE` | The `.pfx` file, base64-encoded |
| `WINDOWS_CERTIFICATE_PASSWORD` | The `.pfx` password |

**Linux and checksums.** To sign `SHA256SUMS` with your GPG key, so people can check that the
files came from you, add your armored secret key. The release then also carries
`SHA256SUMS.asc` and the public key as `syntext-signing-key.asc`.

| Secret | Value |
| --- | --- |
| `GPG_PRIVATE_KEY` | The output of `gpg --armor --export-secret-keys <key id>` |
| `GPG_PASSPHRASE` | The key's passphrase, if it has one |

**Updates.** For the Windows installer, the AppImage and the `.deb` to update themselves, each
release needs update files signed with an updater key. Without these secrets the release
still builds, and Syntext then offers to open the release page instead of installing. Create
the key once, outside the repository, and keep it safe, because releases signed with a new key
cannot update apps installed with the old one:

```sh
npx tauri signer generate -w "$HOME/.tauri/syntext.key"
```

| Secret | Value |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | The contents of `syntext.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password you chose, if any |
| `TAURI_UPDATER_PUBKEY` | The contents of `syntext.key.pub` |

On Android, Syntext downloads the new APK and opens Android's installer. That only updates the
installed app when both are signed with the same Android key, so set the Android secrets above
before relying on it.

To check the signing steps without real keys, run the Release workflow by hand with **Sign
with throwaway test keys** turned on.

## License

Syntext is licensed under the Apache License 2.0; see [LICENSE](LICENSE). Bundled
third-party code and grammars are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
