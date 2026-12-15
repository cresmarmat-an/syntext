use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read};
use std::path::Path;

use serde::Serialize;

use crate::error::{display_path, AppError, AppResult};
use crate::workspace::{path_to_string, resolve_existing, resolve_for_write, resolve_new};

// Larger files freeze the editor and are almost never hand-edited source.
pub const MAX_TEXT_FILE_BYTES: u64 = 16 * 1024 * 1024;
// Files shown in a viewer (PDF, images, documents) are read whole into memory, so they are capped too.
pub const MAX_VIEW_FILE_BYTES: u64 = 256 * 1024 * 1024;
// Same heuristic git uses: a NUL byte near the start means the file is binary.
pub const BINARY_SNIFF_BYTES: usize = 8 * 1024;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EntryKind {
    File,
    Directory,
}

#[derive(Debug, Serialize)]
pub struct DirEntry {
    pub name: String,
    pub path: String,
    pub kind: EntryKind,
}

pub fn read_dir(root: &Path, path: &str) -> AppResult<Vec<DirEntry>> {
    let dir = resolve_existing(root, path)?;
    if !dir.is_dir() {
        return Err(AppError::NotADirectory(path.to_owned()));
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        // Names that are not UTF-8 cannot round-trip through the frontend, so they are skipped.
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let entry_path = dir.join(&name);
        // Follows symlinks so a linked folder shows as a folder; broken links show as files.
        let kind = match fs::metadata(&entry_path) {
            Ok(metadata) if metadata.is_dir() => EntryKind::Directory,
            _ => EntryKind::File,
        };
        entries.push(DirEntry {
            name,
            path: path_to_string(&entry_path)?,
            kind,
        });
    }
    Ok(entries)
}

pub fn read_file(root: &Path, path: &str) -> AppResult<String> {
    let file = resolve_existing(root, path)?;
    read_text_file(&file, MAX_TEXT_FILE_BYTES)
}

// Reads any file as bytes, for the viewers. Oversized files are refused with a message for the user.
pub fn read_bytes(root: &Path, path: &str) -> AppResult<Vec<u8>> {
    let file = resolve_existing(root, path)?;
    if file.is_dir() {
        return Err(AppError::InvalidName(format!("{path} is a folder.")));
    }
    read_bounded(&file, MAX_VIEW_FILE_BYTES)
}

fn read_bounded(file: &Path, max_bytes: u64) -> AppResult<Vec<u8>> {
    let size = fs::metadata(file)?.len();
    if size > max_bytes {
        return Err(AppError::FileTooLarge {
            path: display_path(file),
            size,
            limit: max_bytes,
        });
    }
    let mut bytes = Vec::new();
    // The length check above can race with a writer, so the read is bounded too.
    fs::File::open(file)?.take(max_bytes + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > max_bytes {
        return Err(AppError::FileTooLarge {
            path: display_path(file),
            size: bytes.len() as u64,
            limit: max_bytes,
        });
    }
    Ok(bytes)
}

// Reads a UTF-8 text file, refusing binary and oversized files with a message for the user.
pub fn read_text_file(file: &Path, max_bytes: u64) -> AppResult<String> {
    let bytes = read_bounded(file, max_bytes)?;
    decode_text(bytes).ok_or_else(|| AppError::BinaryFile(display_path(file)))
}

// Returns None for content that is binary or not UTF-8.
pub fn decode_text(bytes: Vec<u8>) -> Option<String> {
    let sniff = &bytes[..bytes.len().min(BINARY_SNIFF_BYTES)];
    if sniff.contains(&0) {
        return None;
    }
    String::from_utf8(bytes).ok()
}

pub fn write_file(root: &Path, path: &str, contents: &str) -> AppResult<()> {
    let file = resolve_for_write(root, path)?;
    if file.is_dir() {
        return Err(AppError::InvalidName(format!("{path} is a folder.")));
    }
    fs::write(file, contents)?;
    Ok(())
}

pub fn create_file(root: &Path, path: &str) -> AppResult<()> {
    let file = resolve_new(root, path)?;
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&file)
        .map(drop)
        .map_err(|error| already_exists_or(error, path))
}

pub fn create_dir(root: &Path, path: &str) -> AppResult<()> {
    let dir = resolve_new(root, path)?;
    fs::create_dir(dir).map_err(|error| already_exists_or(error, path))
}

fn already_exists_or(error: std::io::Error, path: &str) -> AppError {
    if error.kind() == ErrorKind::AlreadyExists {
        AppError::AlreadyExists(path.to_owned())
    } else {
        AppError::Io(error)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::canonical_dir;

    fn root() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = canonical_dir(dir.path()).expect("root");
        (dir, root)
    }

    fn child(root: &Path, name: &str) -> String {
        path_to_string(&root.join(name)).expect("utf-8")
    }

    #[test]
    fn creates_writes_and_reads_files() {
        let (_dir, root) = root();
        let file = child(&root, "notes.md");
        create_file(&root, &file).expect("create");
        write_file(&root, &file, "# Notes\n").expect("write");
        assert_eq!(read_file(&root, &file).expect("read"), "# Notes\n");
        assert!(matches!(create_file(&root, &file), Err(AppError::AlreadyExists(_))));
    }

    #[test]
    fn lists_entries_with_kinds() {
        let (_dir, root) = root();
        create_dir(&root, &child(&root, "src")).expect("mkdir");
        create_file(&root, &child(&root, "README.md")).expect("touch");
        let mut entries = read_dir(&root, &path_to_string(&root).expect("utf-8")).expect("list");
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "README.md");
        assert_eq!(entries[0].kind, EntryKind::File);
        assert_eq!(entries[1].kind, EntryKind::Directory);
    }

    #[test]
    fn refuses_binary_and_large_files() {
        let (_dir, root) = root();
        let binary = root.join("image.bin");
        fs::write(&binary, [0x89, b'P', 0, 1]).expect("write");
        assert!(matches!(
            read_text_file(&binary, MAX_TEXT_FILE_BYTES),
            Err(AppError::BinaryFile(_))
        ));
        let text = root.join("big.txt");
        fs::write(&text, "0123456789").expect("write");
        assert!(matches!(read_text_file(&text, 4), Err(AppError::FileTooLarge { .. })));
    }

    #[test]
    fn reads_binary_files_as_bytes() {
        let (_dir, root) = root();
        let binary = child(&root, "doc.pdf");
        fs::write(&binary, [0x25, 0x50, 0, 0xff]).expect("write");
        assert_eq!(read_bytes(&root, &binary).expect("read"), vec![0x25, 0x50, 0, 0xff]);
        let folder = child(&root, "nested");
        create_dir(&root, &folder).expect("mkdir");
        assert!(matches!(read_bytes(&root, &folder), Err(AppError::InvalidName(_))));
        let big = root.join("big.bin");
        fs::write(&big, [1u8; 8]).expect("write");
        assert!(matches!(read_bounded(&big, 4), Err(AppError::FileTooLarge { .. })));
    }

    #[test]
    fn rejects_invalid_utf8() {
        assert_eq!(decode_text(vec![0xff, 0xfe, b'a']), None);
        assert_eq!(decode_text(b"plain".to_vec()).as_deref(), Some("plain"));
    }
}
