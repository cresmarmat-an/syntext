use serde::{Serialize, Serializer};

/*
    Every command returns this error. It crosses the IPC boundary as its display string,
    which the frontend shows in toasts and panels, so each message must read well on its own.
*/
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("No folder is open.")]
    NoWorkspace,
    #[error("{0} is outside the open folder.")]
    OutsideWorkspace(String),
    #[error("{0} is not a folder.")]
    NotADirectory(String),
    #[error("{0}")]
    InvalidName(String),
    #[error("{0} is binary or not UTF-8 text, so it cannot be opened.")]
    BinaryFile(String),
    #[error("{path} is {size} bytes, over the {limit} byte limit for opening files.")]
    FileTooLarge { path: String, size: u64, limit: u64 },
    #[error("{0} already exists.")]
    AlreadyExists(String),
    #[error("{0}")]
    InvalidSearch(String),
    #[error("{0}")]
    InvalidExtension(String),
    #[error("Extension {0} is not installed.")]
    ExtensionNotFound(String),
    #[error("Could not read the extension archive: {0}")]
    Archive(String),
    #[error("{0}")]
    Terminal(String),
    #[cfg(desktop)]
    #[error("Could not move {path} to the trash: {reason}")]
    Trash { path: String, reason: String },
    #[error("Could not watch the folder for changes: {0}")]
    Watch(String),
    // Only phones lack features; desktop builds never construct this.
    #[cfg(mobile)]
    #[error("{0} is not available on this device.")]
    Unsupported(&'static str),
    #[error("{0}")]
    Tauri(#[from] tauri::Error),
    // Only the Android bridge reports device errors.
    #[cfg(target_os = "android")]
    #[error("{0}")]
    Device(String),
    #[error("{0}")]
    Update(String),
    #[error("A background task stopped unexpectedly: {0}")]
    Background(String),
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;

// Formats a path for messages the user reads.
pub fn display_path(path: &std::path::Path) -> String {
    path.display().to_string()
}
