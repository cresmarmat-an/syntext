use std::path::PathBuf;

use serde::Serialize;
use tauri::ipc::Channel;

use crate::error::{AppError, AppResult};

/*
    Android and iOS apps cannot spawn an interactive shell, so the terminal commands exist
    with the same signatures and report that the feature is unavailable. The frontend hides
    the Terminal panel on phones, so users do not normally reach these.
*/

const FEATURE: &str = "The terminal";

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TerminalEvent {
    Data { data: String },
    Exit { code: Option<u32> },
}

#[derive(Default)]
pub struct Terminals;

impl Terminals {
    pub fn spawn(
        &self,
        _cwd: Option<PathBuf>,
        _cols: u16,
        _rows: u16,
        _events: Channel<TerminalEvent>,
    ) -> AppResult<u32> {
        Err(AppError::Unsupported(FEATURE))
    }

    pub fn write(&self, _id: u32, _data: &str) -> AppResult<()> {
        Err(AppError::Unsupported(FEATURE))
    }

    pub fn resize(&self, _id: u32, _cols: u16, _rows: u16) -> AppResult<()> {
        Err(AppError::Unsupported(FEATURE))
    }

    pub fn kill(&self, _id: u32) -> AppResult<()> {
        Err(AppError::Unsupported(FEATURE))
    }
}
