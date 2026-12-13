use std::fs::{self, OpenOptions};
use std::io;
use std::path::Path;

use serde::Serialize;

use crate::error::{display_path, AppError, AppResult};
use crate::workspace::{canonical_dir, canonicalize, resolve_new, validate_entry_name};

/*
    Explorer operations on existing entries: move or rename, copy, delete and reveal. None of
    them overwrite: a destination that already exists is refused, so a slip of the mouse in
    the file tree cannot destroy a file.
*/

#[derive(Debug, Serialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    // Links this platform cannot recreate without extra privileges (Windows).
    pub skipped_links: usize,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeleteReport {
    // False when the entry was removed for good rather than moved to the trash.
    pub trashed: bool,
}

/*
    Resolves an existing entry without following a final symlink, so renaming or deleting a
    link acts on the link and never on what it points to. The parent must be inside the root.
*/
pub fn resolve_entry(root: &Path, path: &str) -> AppResult<std::path::PathBuf> {
    let requested = Path::new(path);
    let name = requested
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| AppError::InvalidName(format!("{path} has no file name.")))?;
    validate_entry_name(name)?;
    let parent = requested
        .parent()
        .ok_or_else(|| AppError::InvalidName(format!("{path} has no parent folder.")))?;
    let parent = canonical_dir(parent)?;
    if !parent.starts_with(root) {
        return Err(AppError::OutsideWorkspace(path.to_owned()));
    }
    let entry = parent.join(name);
    fs::symlink_metadata(&entry)?;
    Ok(entry)
}

pub fn move_entry(root: &Path, from: &str, to: &str) -> AppResult<()> {
    let source = resolve_entry(root, from)?;
    let target = resolve_new(root, to)?;
    if fs::symlink_metadata(&target).is_ok() && !same_entry(&source, &target) {
        return Err(AppError::AlreadyExists(to.to_owned()));
    }
    ensure_not_into_itself(&source, &target)?;
    fs::rename(&source, &target)?;
    Ok(())
}

pub fn copy_entry(root: &Path, from: &str, to: &str) -> AppResult<CopyReport> {
    let source = resolve_entry(root, from)?;
    let target = resolve_new(root, to)?;
    if fs::symlink_metadata(&target).is_ok() {
        return Err(AppError::AlreadyExists(to.to_owned()));
    }
    ensure_not_into_itself(&source, &target)?;
    let mut report = CopyReport::default();
    copy_recursive(&source, &target, &mut report)?;
    Ok(report)
}

pub fn delete_entry(root: &Path, path: &str, permanent: bool) -> AppResult<DeleteReport> {
    let entry = resolve_entry(root, path)?;
    if !permanent && move_to_trash(&entry)? {
        return Ok(DeleteReport { trashed: true });
    }
    let metadata = fs::symlink_metadata(&entry)?;
    // remove_dir_all does not follow links, so a linked folder's target is never emptied.
    if metadata.is_dir() {
        fs::remove_dir_all(&entry)?;
    } else {
        fs::remove_file(&entry)?;
    }
    Ok(DeleteReport { trashed: false })
}

#[cfg(desktop)]
fn move_to_trash(entry: &Path) -> AppResult<bool> {
    trash::delete(entry).map_err(|error| AppError::Trash {
        path: display_path(entry),
        reason: error.to_string(),
    })?;
    Ok(true)
}

// Phones have no system trash, so deletes there are permanent and the UI says so first.
#[cfg(mobile)]
fn move_to_trash(_entry: &Path) -> AppResult<bool> {
    Ok(false)
}

// Shows the entry in the system file manager, selected where the platform supports it.
#[cfg(desktop)]
pub fn reveal_entry(root: &Path, path: &str) -> AppResult<()> {
    let entry = resolve_entry(root, path)?;
    let child = reveal_command(&entry)?.spawn()?;
    // Reap the launcher in the background so it does not linger as a zombie process.
    std::thread::spawn(move || {
        let mut child = child;
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(target_os = "windows")]
fn reveal_command(entry: &Path) -> AppResult<std::process::Command> {
    use std::os::windows::process::CommandExt;
    // Explorer parses /select itself; Windows paths cannot contain quotes, so quoting is safe.
    let mut command = std::process::Command::new("explorer.exe");
    command.raw_arg(format!("/select,\"{}\"", entry.display()));
    Ok(command)
}

#[cfg(all(desktop, not(target_os = "windows")))]
fn reveal_command(entry: &Path) -> AppResult<std::process::Command> {
    // xdg-open cannot select an item, so it opens the folder that holds the entry.
    let folder = entry
        .parent()
        .ok_or_else(|| AppError::InvalidName(format!("{} has no parent folder.", display_path(entry))))?;
    let mut command = std::process::Command::new(if cfg!(target_os = "macos") { "open" } else { "xdg-open" });
    command.arg(folder);
    Ok(command)
}

// True when both paths name the same entry, as in a case-only rename on Windows.
fn same_entry(source: &Path, target: &Path) -> bool {
    match (canonicalize(source), canonicalize(target)) {
        (Ok(left), Ok(right)) => left == right,
        _ => false,
    }
}

fn ensure_not_into_itself(source: &Path, target: &Path) -> AppResult<()> {
    let is_real_dir = fs::symlink_metadata(source).map(|metadata| metadata.is_dir())?;
    if is_real_dir && target.starts_with(source) {
        return Err(AppError::InvalidName(format!(
            "{} cannot go inside itself.",
            display_path(source)
        )));
    }
    Ok(())
}

fn copy_recursive(source: &Path, target: &Path, report: &mut CopyReport) -> AppResult<()> {
    let metadata = fs::symlink_metadata(source)?;
    if metadata.file_type().is_symlink() {
        return copy_link(source, target, report);
    }
    if metadata.is_dir() {
        fs::create_dir(target)?;
        for entry in fs::read_dir(source)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &target.join(entry.file_name()), report)?;
        }
        return Ok(());
    }
    let mut reader = fs::File::open(source)?;
    let mut writer = OpenOptions::new().write(true).create_new(true).open(target)?;
    io::copy(&mut reader, &mut writer)?;
    writer.set_permissions(metadata.permissions())?;
    Ok(())
}

/*
    Links are copied as links. Following them could pull files from outside the open folder
    into it, which the workspace confinement exists to prevent.
*/
#[cfg(unix)]
fn copy_link(source: &Path, target: &Path, _report: &mut CopyReport) -> AppResult<()> {
    std::os::unix::fs::symlink(fs::read_link(source)?, target)?;
    Ok(())
}

#[cfg(not(unix))]
fn copy_link(_source: &Path, _target: &Path, report: &mut CopyReport) -> AppResult<()> {
    report.skipped_links += 1;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::path_to_string;

    fn root() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = canonical_dir(dir.path()).expect("root");
        (dir, root)
    }

    fn at(root: &Path, relative: &str) -> String {
        path_to_string(&root.join(relative)).expect("utf-8")
    }

    #[test]
    fn renames_and_refuses_to_overwrite() {
        let (_dir, root) = root();
        fs::write(root.join("a.txt"), "a").expect("write");
        fs::write(root.join("b.txt"), "b").expect("write");
        move_entry(&root, &at(&root, "a.txt"), &at(&root, "c.txt")).expect("rename");
        assert_eq!(fs::read_to_string(root.join("c.txt")).expect("read"), "a");
        assert!(matches!(
            move_entry(&root, &at(&root, "c.txt"), &at(&root, "b.txt")),
            Err(AppError::AlreadyExists(_))
        ));
        assert_eq!(fs::read_to_string(root.join("b.txt")).expect("read"), "b");
    }

    #[test]
    fn moves_into_folders_but_not_into_itself() {
        let (_dir, root) = root();
        fs::create_dir_all(root.join("src").join("inner")).expect("mkdir");
        fs::write(root.join("main.rs"), "fn main() {}").expect("write");
        move_entry(&root, &at(&root, "main.rs"), &at(&root, "src/main.rs")).expect("move");
        assert!(root.join("src").join("main.rs").is_file());
        assert!(matches!(
            move_entry(&root, &at(&root, "src"), &at(&root, "src/inner/src")),
            Err(AppError::InvalidName(_))
        ));
    }

    #[test]
    fn copies_folders_recursively_without_overwriting() {
        let (_dir, root) = root();
        fs::create_dir_all(root.join("src").join("nested")).expect("mkdir");
        fs::write(root.join("src").join("nested").join("x.txt"), "x").expect("write");
        let report = copy_entry(&root, &at(&root, "src"), &at(&root, "src copy")).expect("copy");
        assert_eq!(report, CopyReport::default());
        assert_eq!(
            fs::read_to_string(root.join("src copy").join("nested").join("x.txt")).expect("read"),
            "x"
        );
        assert!(matches!(
            copy_entry(&root, &at(&root, "src"), &at(&root, "src copy")),
            Err(AppError::AlreadyExists(_))
        ));
        assert!(matches!(
            copy_entry(&root, &at(&root, "src"), &at(&root, "src/nested/src")),
            Err(AppError::InvalidName(_))
        ));
    }

    #[test]
    fn permanent_delete_removes_files_and_folders() {
        let (_dir, root) = root();
        fs::create_dir_all(root.join("build").join("out")).expect("mkdir");
        fs::write(root.join("build").join("out").join("a.o"), "o").expect("write");
        fs::write(root.join("notes.md"), "n").expect("write");
        assert_eq!(
            delete_entry(&root, &at(&root, "build"), true).expect("delete"),
            DeleteReport { trashed: false }
        );
        delete_entry(&root, &at(&root, "notes.md"), true).expect("delete");
        assert!(!root.join("build").exists());
        assert!(!root.join("notes.md").exists());
    }

    #[test]
    fn refuses_entries_outside_the_root() {
        let (_dir, root) = root();
        let outside = tempfile::tempdir().expect("outside");
        fs::write(outside.path().join("secret.txt"), "s").expect("write");
        let secret = path_to_string(&outside.path().join("secret.txt")).expect("utf-8");
        assert!(matches!(
            delete_entry(&root, &secret, true),
            Err(AppError::OutsideWorkspace(_))
        ));
        assert!(matches!(
            move_entry(&root, &secret, &at(&root, "stolen.txt")),
            Err(AppError::OutsideWorkspace(_))
        ));
        assert!(outside.path().join("secret.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn deleting_a_link_keeps_its_target() {
        let (_dir, root) = root();
        let outside = tempfile::tempdir().expect("outside");
        fs::write(outside.path().join("keep.txt"), "k").expect("write");
        std::os::unix::fs::symlink(outside.path(), root.join("link")).expect("symlink");
        delete_entry(&root, &at(&root, "link"), true).expect("delete");
        assert!(!root.join("link").exists());
        assert!(outside.path().join("keep.txt").exists());
    }

    #[cfg(unix)]
    #[test]
    fn copies_links_as_links() {
        let (_dir, root) = root();
        let outside = tempfile::tempdir().expect("outside");
        fs::create_dir(root.join("dir")).expect("mkdir");
        std::os::unix::fs::symlink(outside.path(), root.join("dir").join("link")).expect("symlink");
        copy_entry(&root, &at(&root, "dir"), &at(&root, "dir2")).expect("copy");
        let copied = fs::symlink_metadata(root.join("dir2").join("link")).expect("meta");
        assert!(copied.file_type().is_symlink());
    }
}
