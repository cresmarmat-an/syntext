use std::sync::Arc;

use tauri::Manager;

mod commands;
mod error;
mod extensions;
mod file_ops;
mod fs;
mod search;
mod watcher;
mod workspace;

#[cfg(desktop)]
mod terminal;
#[cfg(mobile)]
#[path = "terminal_mobile.rs"]
mod terminal;

use extensions::ExtensionStore;
use terminal::Terminals;
use watcher::FolderWatcher;
use workspace::Workspace;

// Installed extensions live here, inside the app's own data folder.
const EXTENSIONS_FOLDER: &str = "extensions";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Arc::new(Workspace::default()))
        .manage(Terminals::default())
        .manage(Arc::new(FolderWatcher::default()))
        .setup(|app| {
            let extensions_dir = app.path().app_data_dir()?.join(EXTENSIONS_FOLDER);
            app.manage(Arc::new(ExtensionStore::new(extensions_dir)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::workspace_default_root,
            commands::workspace_open,
            commands::fs_read_dir,
            commands::fs_read_file,
            commands::fs_write_file,
            commands::fs_create_file,
            commands::fs_create_dir,
            commands::fs_move,
            commands::fs_copy,
            commands::fs_delete,
            commands::fs_reveal,
            commands::fs_watch,
            commands::workspace_list_files,
            commands::workspace_search,
            commands::extensions_list,
            commands::extensions_read_file,
            commands::extensions_install_zip,
            commands::extensions_install_folder,
            commands::extensions_uninstall,
            commands::terminal_spawn,
            commands::terminal_write,
            commands::terminal_resize,
            commands::terminal_kill,
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        // Nothing can be shown in a window that failed to start, so report and exit non-zero.
        eprintln!("Syntext failed to start: {error}");
        std::process::exit(1);
    }
}
