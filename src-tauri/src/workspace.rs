use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::error::{display_path, AppError, AppResult};

/*
    The folder the user opened. Every file system command resolves its path against this
    root and refuses anything that lands outside it, including through symlinks, so a
    compromised webview cannot read or write the rest of the disk.
*/
#[derive(Default)]
pub struct Workspace {
    root: Mutex<Option<PathBuf>>,
}

impl Workspace {
    pub fn open(&self, path: &str) -> AppResult<PathBuf> {
        let root = canonical_dir(Path::new(path))?;
        *self.lock() = Some(root.clone());
        Ok(root)
    }

    pub fn root(&self) -> AppResult<PathBuf> {
        self.lock().clone().ok_or(AppError::NoWorkspace)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<PathBuf>> {
        // A panic while holding the lock cannot leave the Option half written.
        self.root.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/*
    dunce strips the Windows verbatim prefix (\\?\) so the paths handed to the frontend look
    like the ones the folder picker returned.
*/
pub fn canonicalize(path: &Path) -> AppResult<PathBuf> {
    Ok(dunce::canonicalize(path)?)
}

pub fn canonical_dir(path: &Path) -> AppResult<PathBuf> {
    let canonical = canonicalize(path)?;
    if !canonical.is_dir() {
        return Err(AppError::NotADirectory(display_path(path)));
    }
    Ok(canonical)
}

// Resolves a path that must already exist inside the root.
pub fn resolve_existing(root: &Path, path: &str) -> AppResult<PathBuf> {
    let canonical = canonicalize(Path::new(path))?;
    ensure_inside(root, &canonical, path)?;
    Ok(canonical)
}

/*
    Resolves a path that may not exist yet. Its parent must exist inside the root and its
    final component must be a plain entry name, so the result cannot point anywhere else.
*/
pub fn resolve_new(root: &Path, path: &str) -> AppResult<PathBuf> {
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
    ensure_inside(root, &parent, path)?;
    Ok(parent.join(name))
}

// Resolves a path for writing: existing files resolve through links, new ones by their parent.
pub fn resolve_for_write(root: &Path, path: &str) -> AppResult<PathBuf> {
    if Path::new(path).exists() {
        resolve_existing(root, path)
    } else {
        resolve_new(root, path)
    }
}

fn ensure_inside(root: &Path, canonical: &Path, requested: &str) -> AppResult<()> {
    if canonical.starts_with(root) {
        Ok(())
    } else {
        Err(AppError::OutsideWorkspace(requested.to_owned()))
    }
}

/*
    Mirrors validateEntryName in src/core/paths.ts. The frontend trims names before sending
    them, so surrounding spaces are refused here rather than silently creating odd names.
*/
pub fn validate_entry_name(name: &str) -> AppResult<()> {
    const FORBIDDEN: &[char] = &['\\', '/', ':', '*', '?', '"', '<', '>', '|', '\0'];
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidName("Name cannot be empty.".into()));
    }
    if trimmed == "." || trimmed == ".." {
        return Err(AppError::InvalidName("Name cannot be '.' or '..'.".into()));
    }
    if trimmed.contains(FORBIDDEN) {
        return Err(AppError::InvalidName("Name cannot contain \\ / : * ? \" < > |".into()));
    }
    if trimmed != name {
        return Err(AppError::InvalidName("Name cannot start or end with spaces.".into()));
    }
    Ok(())
}

pub fn path_to_string(path: &Path) -> AppResult<String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| AppError::InvalidName(format!("{} is not valid UTF-8.", display_path(path))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn workspace_with_file() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("temp dir");
        fs::create_dir(dir.path().join("src")).expect("mkdir");
        fs::write(dir.path().join("src").join("main.rs"), "fn main() {}").expect("write");
        let root = canonical_dir(dir.path()).expect("root");
        (dir, root)
    }

    fn as_str(path: &Path) -> &str {
        path.to_str().expect("utf-8 path")
    }

    #[test]
    fn resolves_existing_files_inside_root() {
        let (_dir, root) = workspace_with_file();
        let file = root.join("src").join("main.rs");
        assert_eq!(resolve_existing(&root, as_str(&file)).expect("inside"), file);
    }

    #[test]
    fn rejects_parent_traversal() {
        let (_dir, root) = workspace_with_file();
        let escape = root.join("src").join("..").join("..");
        assert!(matches!(
            resolve_existing(&root, as_str(&escape)),
            Err(AppError::OutsideWorkspace(_))
        ));
    }

    #[test]
    fn rejects_new_entries_outside_root() {
        let (_dir, root) = workspace_with_file();
        let outside = root.parent().expect("parent").join("escape.txt");
        assert!(matches!(
            resolve_new(&root, as_str(&outside)),
            Err(AppError::OutsideWorkspace(_))
        ));
    }

    #[test]
    fn resolves_new_entries_by_parent() {
        let (_dir, root) = workspace_with_file();
        let target = root.join("src").join("lib.rs");
        assert_eq!(resolve_new(&root, as_str(&target)).expect("new"), target);
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinks_that_leave_root() {
        let (_dir, root) = workspace_with_file();
        let outside = tempfile::tempdir().expect("outside");
        let link = root.join("link");
        std::os::unix::fs::symlink(outside.path(), &link).expect("symlink");
        let through_link = link.join("secret.txt");
        assert!(matches!(
            resolve_new(&root, as_str(&through_link)),
            Err(AppError::OutsideWorkspace(_))
        ));
    }

    #[test]
    fn validates_entry_names() {
        assert!(validate_entry_name("notes.md").is_ok());
        for bad in ["", " ", ".", "..", "a/b", "a\\b", "what?", "trailing "] {
            assert!(validate_entry_name(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn open_requires_a_directory() {
        let (_dir, root) = workspace_with_file();
        let workspace = Workspace::default();
        assert!(matches!(workspace.root(), Err(AppError::NoWorkspace)));
        let file = root.join("src").join("main.rs");
        assert!(matches!(workspace.open(as_str(&file)), Err(AppError::NotADirectory(_))));
        assert_eq!(workspace.open(as_str(&root)).expect("open"), root);
        assert_eq!(workspace.root().expect("root"), root);
    }
}
