use std::path::PathBuf;
use std::sync::Arc;

use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::extensions::{ExtensionStore, InstalledExtension};
use crate::file_ops::{CopyReport, DeleteReport};
use crate::fs::DirEntry;
use crate::search::{SearchOptions, SearchResult};
use crate::terminal::{TerminalEvent, Terminals};
use crate::watcher::FolderWatcher;
use crate::workspace::{path_to_string, Workspace};

/*
    The IPC surface called from src/platform/tauri-backend.ts; names and argument shapes must
    match it. Disk work runs on the blocking pool because synchronous commands run on the
    main thread and would freeze the window during a large search or install.
*/

// Folder inside the app's storage that phones open by default.
pub(crate) const MOBILE_PROJECTS_FOLDER: &str = "Projects";

type SharedWorkspace<'a> = State<'a, Arc<Workspace>>;
type SharedExtensions<'a> = State<'a, Arc<ExtensionStore>>;

async fn blocking<T, F>(work: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| AppError::Background(error.to_string()))?
}

#[tauri::command]
pub async fn workspace_default_root(app: AppHandle) -> AppResult<String> {
    let folder = app.path().app_data_dir()?.join(MOBILE_PROJECTS_FOLDER);
    blocking(move || {
        std::fs::create_dir_all(&folder)?;
        path_to_string(&folder)
    })
    .await
}

#[tauri::command]
pub async fn workspace_open(path: String, workspace: SharedWorkspace<'_>) -> AppResult<String> {
    let workspace = Arc::clone(&workspace);
    blocking(move || path_to_string(&workspace.open(&path)?)).await
}

#[tauri::command]
pub async fn fs_read_dir(path: String, workspace: SharedWorkspace<'_>) -> AppResult<Vec<DirEntry>> {
    let root = workspace.root()?;
    blocking(move || crate::fs::read_dir(&root, &path)).await
}

#[tauri::command]
pub async fn fs_read_file(path: String, workspace: SharedWorkspace<'_>) -> AppResult<String> {
    let root = workspace.root()?;
    blocking(move || crate::fs::read_file(&root, &path)).await
}

// Bytes go back as a raw response, so a large PDF does not become a JSON number array.
#[tauri::command]
pub async fn fs_read_bytes(path: String, workspace: SharedWorkspace<'_>) -> AppResult<Response> {
    let root = workspace.root()?;
    let bytes = blocking(move || crate::fs::read_bytes(&root, &path)).await?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn fs_write_file(path: String, contents: String, workspace: SharedWorkspace<'_>) -> AppResult<()> {
    let root = workspace.root()?;
    blocking(move || crate::fs::write_file(&root, &path, &contents)).await
}

#[tauri::command]
pub async fn fs_create_file(path: String, workspace: SharedWorkspace<'_>) -> AppResult<()> {
    let root = workspace.root()?;
    blocking(move || crate::fs::create_file(&root, &path)).await
}

#[tauri::command]
pub async fn fs_create_dir(path: String, workspace: SharedWorkspace<'_>) -> AppResult<()> {
    let root = workspace.root()?;
    blocking(move || crate::fs::create_dir(&root, &path)).await
}

#[tauri::command]
pub async fn fs_move(from: String, to: String, workspace: SharedWorkspace<'_>) -> AppResult<()> {
    let root = workspace.root()?;
    blocking(move || crate::file_ops::move_entry(&root, &from, &to)).await
}

#[tauri::command]
pub async fn fs_copy(from: String, to: String, workspace: SharedWorkspace<'_>) -> AppResult<CopyReport> {
    let root = workspace.root()?;
    blocking(move || crate::file_ops::copy_entry(&root, &from, &to)).await
}

#[tauri::command]
pub async fn fs_delete(path: String, permanent: bool, workspace: SharedWorkspace<'_>) -> AppResult<DeleteReport> {
    let root = workspace.root()?;
    blocking(move || crate::file_ops::delete_entry(&root, &path, permanent)).await
}

#[cfg(desktop)]
#[tauri::command]
pub async fn fs_reveal(path: String, workspace: SharedWorkspace<'_>) -> AppResult<()> {
    let root = workspace.root()?;
    blocking(move || crate::file_ops::reveal_entry(&root, &path)).await
}

#[cfg(mobile)]
#[tauri::command]
pub async fn fs_reveal(_path: String) -> AppResult<()> {
    Err(AppError::Unsupported("Showing files in a file manager"))
}

#[tauri::command]
pub async fn fs_watch(
    folders: Vec<String>,
    app: AppHandle,
    workspace: SharedWorkspace<'_>,
    watcher: State<'_, Arc<FolderWatcher>>,
) -> AppResult<()> {
    let root = workspace.root()?;
    let watcher = Arc::clone(&watcher);
    blocking(move || watcher.watch(&app, &root, &folders)).await
}

#[tauri::command]
pub async fn workspace_list_files(limit: usize, workspace: SharedWorkspace<'_>) -> AppResult<Vec<String>> {
    let root = workspace.root()?;
    blocking(move || Ok(crate::search::list_files(&root, limit))).await
}

#[tauri::command]
pub async fn workspace_search(
    options: SearchOptions,
    max_matches: usize,
    workspace: SharedWorkspace<'_>,
) -> AppResult<SearchResult> {
    let root = workspace.root()?;
    blocking(move || crate::search::search(&root, &options, max_matches)).await
}

#[tauri::command]
pub async fn extensions_list(store: SharedExtensions<'_>) -> AppResult<Vec<InstalledExtension>> {
    let store = Arc::clone(&store);
    blocking(move || store.list()).await
}

#[tauri::command]
pub async fn extensions_read_file(
    extension_id: String,
    relative_path: String,
    store: SharedExtensions<'_>,
) -> AppResult<String> {
    let store = Arc::clone(&store);
    blocking(move || store.read_file(&extension_id, &relative_path)).await
}

// The archive arrives as the raw request body, not JSON, so 50 MiB does not become a number array.
#[tauri::command]
pub async fn extensions_install_zip(
    request: Request<'_>,
    store: SharedExtensions<'_>,
) -> AppResult<InstalledExtension> {
    let InvokeBody::Raw(archive) = request.body() else {
        return Err(AppError::InvalidExtension(
            "Expected the archive bytes as the request body.".into(),
        ));
    };
    let archive = archive.clone();
    let store = Arc::clone(&store);
    blocking(move || store.install_zip(&archive)).await
}

#[tauri::command]
pub async fn extensions_install_folder(path: String, store: SharedExtensions<'_>) -> AppResult<InstalledExtension> {
    let store = Arc::clone(&store);
    blocking(move || store.install_folder(&path)).await
}

#[tauri::command]
pub async fn extensions_uninstall(extension_id: String, store: SharedExtensions<'_>) -> AppResult<()> {
    let store = Arc::clone(&store);
    blocking(move || store.uninstall(&extension_id)).await
}

// A missing or deleted folder falls back to the shell's own default rather than failing.
#[tauri::command]
pub fn terminal_spawn(
    cwd: Option<String>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
    terminals: State<'_, Terminals>,
) -> AppResult<u32> {
    let cwd = cwd.map(PathBuf::from).filter(|path| path.is_dir());
    terminals.spawn(cwd, cols, rows, on_event)
}

#[tauri::command]
pub fn terminal_write(id: u32, data: String, terminals: State<'_, Terminals>) -> AppResult<()> {
    terminals.write(id, &data)
}

#[tauri::command]
pub fn terminal_resize(id: u32, cols: u16, rows: u16, terminals: State<'_, Terminals>) -> AppResult<()> {
    terminals.resize(id, cols, rows)
}

#[tauri::command]
pub fn terminal_kill(id: u32, terminals: State<'_, Terminals>) -> AppResult<()> {
    terminals.kill(id)
}
