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
built-in terminal. On the desktop it runs in a frameless window with a side bar for files,
search and extensions, editor tabs you can split and drag, and a bottom panel for the
terminal and output; on a phone the same views open as bottom sheets. Pictures, PDF files,
Word documents, audio and video open in read-only tabs beside your text. You can teach it new
languages, themes and commands with extensions you write yourself; see
[Writing Syntext extensions](docs/extensions.md).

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

## License

Syntext is licensed under the Apache License 2.0; see [LICENSE](LICENSE). Bundled
third-party code and grammars are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
