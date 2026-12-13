use std::fs;
use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

use crate::error::{display_path, AppError, AppResult};
use crate::fs::read_text_file;

/*
    Installed extensions live in <app data>/extensions/<extension id>/, one folder each, in
    the same layout as the built-ins: extension.json at the top plus the files it points to.
    Nothing here runs extension code; the frontend loads the files and sandboxes any script.
*/

pub const MANIFEST_FILE_NAME: &str = "extension.json";
// Matches MAX_ARCHIVE_BYTES in src/ui/panels/extensions-panel.ts.
pub const MAX_ARCHIVE_BYTES: usize = 50 * 1024 * 1024;
// Bounds on an unpacked extension, so a small archive cannot expand into a disk filler.
pub const MAX_EXTENSION_FILES: usize = 2_000;
pub const MAX_EXTENSION_BYTES: u64 = 200 * 1024 * 1024;
// Archives also list folders, so they may hold more entries than files.
const MAX_ARCHIVE_ENTRIES: usize = 2 * MAX_EXTENSION_FILES;
// Grammars are the largest files extensions ship; the biggest common ones are a few MiB.
pub const MAX_EXTENSION_FILE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_MANIFEST_BYTES: u64 = 1024 * 1024;
// Folders that are build output or tooling, never part of what an extension needs at runtime.
const SKIPPED_FOLDERS: &[&str] = &[".git", "node_modules"];
// Prefix of temporary folders; it cannot start an extension id, so listing skips them.
const STAGING_PREFIX: &str = ".staging-";

#[derive(Debug, Serialize)]
pub struct InstalledExtension {
    pub id: String,
    pub manifest: String,
}

#[derive(Deserialize)]
struct ManifestId {
    id: String,
}

pub struct ExtensionStore {
    dir: PathBuf,
    // Installs and uninstalls swap whole folders; one at a time keeps those swaps atomic.
    changes: Mutex<()>,
}

impl ExtensionStore {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            changes: Mutex::new(()),
        }
    }

    pub fn list(&self) -> AppResult<Vec<InstalledExtension>> {
        if !self.dir.exists() {
            return Ok(Vec::new());
        }
        let mut installed = Vec::new();
        for entry in fs::read_dir(&self.dir)? {
            let entry = entry?;
            let Some(id) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if !is_valid_id(&id) || !entry.file_type()?.is_dir() {
                continue;
            }
            // A folder without a readable manifest is a leftover; the frontend cannot load it.
            if let Ok(manifest) = read_text_file(&entry.path().join(MANIFEST_FILE_NAME), MAX_MANIFEST_BYTES) {
                installed.push(InstalledExtension { id, manifest });
            }
        }
        installed.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(installed)
    }

    pub fn read_file(&self, extension_id: &str, relative_path: &str) -> AppResult<String> {
        let folder = self.extension_dir(extension_id)?;
        let relative = safe_relative_path(relative_path)?;
        read_text_file(&folder.join(relative), MAX_EXTENSION_FILE_BYTES)
    }

    pub fn install_zip(&self, archive: &[u8]) -> AppResult<InstalledExtension> {
        if archive.len() > MAX_ARCHIVE_BYTES {
            return Err(AppError::InvalidExtension(format!(
                "The archive is {} bytes; the limit is {MAX_ARCHIVE_BYTES} bytes.",
                archive.len()
            )));
        }
        let _guard = self.lock();
        let staging = self.create_staging()?;
        let result = unpack_zip(archive, &staging).and_then(|()| self.finish_install(&staging));
        remove_if_present(&staging);
        result
    }

    pub fn install_folder(&self, source: &str) -> AppResult<InstalledExtension> {
        let source = crate::workspace::canonical_dir(Path::new(source))?;
        if !source.join(MANIFEST_FILE_NAME).is_file() {
            return Err(AppError::InvalidExtension(format!(
                "{} has no {MANIFEST_FILE_NAME} at its top level.",
                display_path(&source)
            )));
        }
        let _guard = self.lock();
        let staging = self.create_staging()?;
        let result = copy_folder(&source, &staging).and_then(|()| self.finish_install(&staging));
        remove_if_present(&staging);
        result
    }

    pub fn uninstall(&self, extension_id: &str) -> AppResult<()> {
        let folder = self.extension_dir(extension_id)?;
        let _guard = self.lock();
        fs::remove_dir_all(folder)?;
        Ok(())
    }

    fn extension_dir(&self, extension_id: &str) -> AppResult<PathBuf> {
        if !is_valid_id(extension_id) {
            return Err(AppError::InvalidExtension(format!(
                "{extension_id} is not a valid extension id."
            )));
        }
        let folder = self.dir.join(extension_id);
        if !folder.is_dir() {
            return Err(AppError::ExtensionNotFound(extension_id.to_owned()));
        }
        Ok(folder)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, ()> {
        self.changes.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn create_staging(&self) -> AppResult<PathBuf> {
        static NEXT_STAGING: AtomicU64 = AtomicU64::new(0);
        fs::create_dir_all(&self.dir)?;
        let serial = NEXT_STAGING.fetch_add(1, Ordering::Relaxed);
        let staging = self
            .dir
            .join(format!("{STAGING_PREFIX}{}-{serial}", std::process::id()));
        remove_if_present(&staging);
        fs::create_dir(&staging)?;
        Ok(staging)
    }

    /*
        Reads the id from the staged manifest and swaps the staged folder into place. An
        existing version is moved aside first (Windows cannot rename over a folder) and put
        back if the swap fails, so a failed update never loses the installed copy.
    */
    fn finish_install(&self, staging: &Path) -> AppResult<InstalledExtension> {
        let manifest = read_text_file(&staging.join(MANIFEST_FILE_NAME), MAX_MANIFEST_BYTES)?;
        let id = manifest_id(&manifest)?;
        let target = self.dir.join(&id);
        let previous = self.dir.join(format!("{STAGING_PREFIX}previous-{id}"));
        remove_if_present(&previous);
        let had_previous = target.exists();
        if had_previous {
            fs::rename(&target, &previous)?;
        }
        if let Err(error) = fs::rename(staging, &target) {
            if had_previous {
                // Best effort: the original error is the one worth reporting.
                let _ = fs::rename(&previous, &target);
            }
            return Err(error.into());
        }
        remove_if_present(&previous);
        Ok(InstalledExtension { id, manifest })
    }
}

// Mirrors EXTENSION_ID_PATTERN in src/extensions/contributions.ts: publisher.name.
pub fn is_valid_id(id: &str) -> bool {
    fn is_part(part: &str) -> bool {
        let mut chars = part.chars();
        chars
            .next()
            .is_some_and(|first| first.is_ascii_lowercase() || first.is_ascii_digit())
            && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    }
    match id.split_once('.') {
        Some((publisher, name)) => is_part(publisher) && is_part(name),
        None => false,
    }
}

fn manifest_id(manifest: &str) -> AppResult<String> {
    let parsed: ManifestId = serde_json::from_str(manifest)
        .map_err(|error| AppError::InvalidExtension(format!("{MANIFEST_FILE_NAME} is not valid: {error}")))?;
    if !is_valid_id(&parsed.id) {
        return Err(AppError::InvalidExtension(format!(
            "\"{}\" is not a valid extension id. Use publisher.name with lowercase letters, digits and dashes.",
            parsed.id
        )));
    }
    Ok(parsed.id)
}

// Accepts only plain relative paths such as ./syntaxes/lang.json, never .. or absolute paths.
pub fn safe_relative_path(path: &str) -> AppResult<PathBuf> {
    let mut safe = PathBuf::new();
    for component in Path::new(path).components() {
        match component {
            Component::Normal(part) => safe.push(part),
            Component::CurDir => {}
            _ => {
                return Err(AppError::InvalidExtension(format!(
                    "{path} must stay inside the extension folder."
                )))
            }
        }
    }
    if safe.as_os_str().is_empty() {
        return Err(AppError::InvalidExtension("The file path is empty.".into()));
    }
    Ok(safe)
}

struct UnpackBudget {
    files: usize,
    bytes: u64,
}

impl UnpackBudget {
    fn new() -> Self {
        Self { files: 0, bytes: 0 }
    }

    fn add_file(&mut self) -> AppResult<()> {
        self.files += 1;
        if self.files > MAX_EXTENSION_FILES {
            return Err(AppError::InvalidExtension(format!(
                "Extensions can hold at most {MAX_EXTENSION_FILES} files."
            )));
        }
        Ok(())
    }

    // Bytes still allowed; a copy reads one past this to detect content over the limit.
    fn remaining(&self) -> u64 {
        MAX_EXTENSION_BYTES - self.bytes
    }

    fn add_bytes(&mut self, count: u64) -> AppResult<()> {
        self.bytes += count;
        if self.bytes > MAX_EXTENSION_BYTES {
            return Err(AppError::InvalidExtension(format!(
                "Extensions can hold at most {MAX_EXTENSION_BYTES} bytes."
            )));
        }
        Ok(())
    }
}

fn copy_limited(reader: &mut impl Read, target: &Path, budget: &mut UnpackBudget) -> AppResult<()> {
    budget.add_file()?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut file = fs::File::create(target)?;
    let copied = std::io::copy(&mut reader.take(budget.remaining() + 1), &mut file)?;
    budget.add_bytes(copied)
}

/*
    Unpacks an archive whose manifest sits either at its root or inside one top-level folder
    (what zipping a folder produces). enclosed_name rejects entries that would escape the
    target, and symlinks are refused because they could point anywhere once unpacked.
*/
fn unpack_zip(archive: &[u8], staging: &Path) -> AppResult<()> {
    let mut zip = zip::ZipArchive::new(Cursor::new(archive)).map_err(|error| AppError::Archive(error.to_string()))?;
    if zip.len() > MAX_ARCHIVE_ENTRIES {
        return Err(AppError::InvalidExtension(format!(
            "The archive has more than {MAX_ARCHIVE_ENTRIES} entries."
        )));
    }
    let names = (0..zip.len())
        .map(|index| entry_path(&mut zip, index))
        .collect::<AppResult<Vec<_>>>()?;
    let prefix = manifest_prefix(&names)?;
    let mut budget = UnpackBudget::new();
    for (index, name) in names.iter().enumerate() {
        let Ok(relative) = name.strip_prefix(&prefix) else {
            continue;
        };
        if relative.as_os_str().is_empty() || is_skipped(relative) {
            continue;
        }
        let mut entry = zip
            .by_index(index)
            .map_err(|error| AppError::Archive(error.to_string()))?;
        if entry.is_symlink() {
            return Err(AppError::InvalidExtension(format!(
                "{} is a symbolic link, which extensions cannot contain.",
                name.display()
            )));
        }
        let target = staging.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(target)?;
        } else {
            copy_limited(&mut entry, &target, &mut budget)?;
        }
    }
    Ok(())
}

fn entry_path(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, index: usize) -> AppResult<PathBuf> {
    let entry = zip
        .by_index(index)
        .map_err(|error| AppError::Archive(error.to_string()))?;
    entry.enclosed_name().ok_or_else(|| {
        let name = String::from_utf8_lossy(entry.name_raw()).into_owned();
        AppError::InvalidExtension(format!("{name} points outside the extension folder."))
    })
}

fn manifest_prefix(names: &[PathBuf]) -> AppResult<PathBuf> {
    if names.iter().any(|name| name == Path::new(MANIFEST_FILE_NAME)) {
        return Ok(PathBuf::new());
    }
    let mut nested = names.iter().filter(|name| {
        let mut components = name.components();
        components.next().is_some() && components.as_path() == Path::new(MANIFEST_FILE_NAME)
    });
    match (nested.next(), nested.next()) {
        (Some(manifest), None) => Ok(manifest.parent().map(Path::to_path_buf).unwrap_or_default()),
        _ => Err(AppError::InvalidExtension(format!(
            "The archive needs one {MANIFEST_FILE_NAME}, at its root or inside a single top folder."
        ))),
    }
}

fn is_skipped(relative: &Path) -> bool {
    relative
        .components()
        .any(|component| SKIPPED_FOLDERS.iter().any(|skipped| component.as_os_str() == *skipped))
}

// Copies regular files only; symlinks are skipped so the copy cannot pull in outside files.
fn copy_folder(source: &Path, staging: &Path) -> AppResult<()> {
    let mut budget = UnpackBudget::new();
    let walker = WalkBuilder::new(source)
        .standard_filters(false)
        .follow_links(false)
        .filter_entry(|entry| !SKIPPED_FOLDERS.iter().any(|skipped| entry.file_name() == *skipped))
        .build();
    for entry in walker {
        let entry = entry.map_err(|error| AppError::InvalidExtension(error.to_string()))?;
        if !entry.file_type().is_some_and(|kind| kind.is_file()) {
            continue;
        }
        let relative = entry
            .path()
            .strip_prefix(source)
            .map_err(|_| AppError::OutsideWorkspace(display_path(entry.path())))?;
        let mut file = fs::File::open(entry.path())?;
        copy_limited(&mut file, &staging.join(relative), &mut budget)?;
    }
    Ok(())
}

fn remove_if_present(path: &Path) {
    // Cleanup of temporary folders; a leftover is skipped by list() and retried next time.
    let _ = fs::remove_dir_all(path);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    const MANIFEST: &str = r#"{ "id": "acme.sample", "version": "1.0.0" }"#;

    fn store() -> (tempfile::TempDir, ExtensionStore) {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = ExtensionStore::new(dir.path().join("extensions"));
        (dir, store)
    }

    fn zip_of(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, contents) in entries {
            writer.start_file(*name, SimpleFileOptions::default()).expect("start");
            writer.write_all(contents.as_bytes()).expect("write");
        }
        writer.finish().expect("finish").into_inner()
    }

    #[test]
    fn validates_ids() {
        assert!(is_valid_id("acme.sample-lang"));
        assert!(is_valid_id("syntext.lang-rust"));
        for bad in [
            "acme",
            "Acme.sample",
            "acme.",
            ".sample",
            "-acme.x",
            "acme.x.y",
            "acme/x.y",
        ] {
            assert!(!is_valid_id(bad), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn installs_lists_reads_and_uninstalls_a_zip() {
        let (_dir, store) = store();
        let archive = zip_of(&[("sample/extension.json", MANIFEST), ("sample/snippets/rust.json", "{}")]);
        let installed = store.install_zip(&archive).expect("install");
        assert_eq!(installed.id, "acme.sample");
        let listed = store.list().expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].manifest, MANIFEST);
        assert_eq!(
            store.read_file("acme.sample", "./snippets/rust.json").expect("read"),
            "{}"
        );
        store.uninstall("acme.sample").expect("uninstall");
        assert!(store.list().expect("list").is_empty());
        assert!(matches!(
            store.uninstall("acme.sample"),
            Err(AppError::ExtensionNotFound(_))
        ));
    }

    #[test]
    fn reinstall_replaces_previous_version() {
        let (_dir, store) = store();
        store
            .install_zip(&zip_of(&[("extension.json", MANIFEST), ("old.txt", "old")]))
            .expect("first");
        store
            .install_zip(&zip_of(&[("extension.json", MANIFEST), ("new.txt", "new")]))
            .expect("second");
        assert!(store.read_file("acme.sample", "old.txt").is_err());
        assert_eq!(store.read_file("acme.sample", "new.txt").expect("read"), "new");
        assert_eq!(store.list().expect("list").len(), 1);
    }

    #[test]
    fn rejects_archives_without_a_manifest_or_with_bad_ids() {
        let (_dir, store) = store();
        assert!(store.install_zip(&zip_of(&[("readme.md", "")])).is_err());
        let bad_id = zip_of(&[("extension.json", r#"{ "id": "Not Valid" }"#)]);
        assert!(matches!(store.install_zip(&bad_id), Err(AppError::InvalidExtension(_))));
        assert!(matches!(store.install_zip(b"not a zip"), Err(AppError::Archive(_))));
        assert!(
            store.list().expect("list").is_empty(),
            "failed installs leave nothing behind"
        );
    }

    #[test]
    fn refuses_paths_outside_the_extension() {
        let (_dir, store) = store();
        store
            .install_zip(&zip_of(&[("extension.json", MANIFEST)]))
            .expect("install");
        for bad in ["../secret", "/etc/passwd", "a/../../b", ""] {
            assert!(
                store.read_file("acme.sample", bad).is_err(),
                "{bad:?} should be rejected"
            );
        }
    }

    #[test]
    fn installs_from_folder_skipping_tooling() {
        let (dir, store) = store();
        let source = dir.path().join("source");
        fs::create_dir_all(source.join("node_modules").join("dep")).expect("mkdir");
        fs::write(source.join("extension.json"), MANIFEST).expect("write");
        fs::write(source.join("main.js"), "export {}").expect("write");
        fs::write(source.join("node_modules").join("dep").join("index.js"), "").expect("write");
        store.install_folder(source.to_str().expect("utf-8")).expect("install");
        assert_eq!(store.read_file("acme.sample", "main.js").expect("read"), "export {}");
        assert!(store.read_file("acme.sample", "node_modules/dep/index.js").is_err());
    }
}
