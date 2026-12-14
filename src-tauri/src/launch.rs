use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

// A file Syntext was asked to open by the system, as "Open with" or a double click.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenRequest {
    pub path: String,
    // True when Syntext opened a copy because the original was out of its reach (Android).
    pub copied: bool,
    // True when storage access would let Syntext edit the original instead of a copy.
    pub needs_access: bool,
}

/*
    Desktop systems pass the file on the command line, so it is read once at startup and
    handed to the frontend when it asks.
*/
#[derive(Default)]
pub struct LaunchFile(Mutex<Option<PathBuf>>);

impl LaunchFile {
    pub fn from_args(args: impl IntoIterator<Item = OsString>) -> Self {
        let file = file_argument(args.into_iter().skip(1), |path| path.is_file());
        Self(Mutex::new(file))
    }

    pub fn take(&self) -> Option<PathBuf> {
        // A panic while holding the lock cannot leave the Option half written.
        self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).take()
    }
}

/*
    The first argument that names an existing file. Options from the installer or the
    updater never name a file, so they are skipped without having to know them.
*/
pub fn file_argument(args: impl IntoIterator<Item = OsString>, is_file: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    args.into_iter()
        .map(PathBuf::from)
        .find(|path| is_file(path))
        .map(|path| dunce::canonicalize(&path).unwrap_or(path))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<OsString> {
        values.iter().map(OsString::from).collect()
    }

    #[test]
    fn picks_the_first_existing_file() {
        let found = file_argument(args(&["--flag", "missing.txt", "notes.txt", "other.txt"]), |path| {
            path == Path::new("notes.txt") || path == Path::new("other.txt")
        });
        assert_eq!(found, Some(PathBuf::from("notes.txt")));
    }

    #[test]
    fn returns_none_without_a_file() {
        assert_eq!(file_argument(args(&[]), |_| true), None);
        assert_eq!(file_argument(args(&["/UPDATE", "--minimized"]), |_| false), None);
    }

    #[test]
    fn skips_the_program_name() {
        let launch = LaunchFile::from_args(args(&["syntext"]));
        assert_eq!(launch.take(), None);
    }

    #[test]
    fn hands_out_an_existing_file_once() {
        let folder = tempfile::tempdir().expect("temp folder");
        let file = folder.path().join("notes.txt");
        std::fs::write(&file, "hello").expect("write file");
        let launch = LaunchFile::from_args(vec![OsString::from("syntext"), file.clone().into_os_string()]);
        assert_eq!(launch.take(), Some(dunce::canonicalize(&file).expect("canonical path")));
        assert_eq!(launch.take(), None);
    }
}
