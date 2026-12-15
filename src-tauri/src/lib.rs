use std::sync::Arc;

use tauri::Manager;

mod commands;
mod device;
mod error;
mod extensions;
mod file_ops;
mod fs;
mod launch;
mod search;
mod updates;
mod watcher;
mod workspace;

#[cfg(desktop)]
mod terminal;
#[cfg(mobile)]
#[path = "terminal_mobile.rs"]
mod terminal;

use device::UpdaterAvailable;
use extensions::ExtensionStore;
use launch::LaunchFile;
use terminal::Terminals;
use watcher::FolderWatcher;
use workspace::Workspace;

// Installed extensions live here, inside the app's own data folder.
const EXTENSIONS_FOLDER: &str = "extensions";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    let updater_available = updates::updater_configured(context.config());
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_syntext_android::init());
    let builder = with_updater(builder, updater_available);
    let result = builder
        .manage(LaunchFile::from_args(std::env::args_os()))
        .manage(UpdaterAvailable(updater_available))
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
            commands::fs_read_bytes,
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
            device::storage_access,
            device::storage_request_access,
            device::storage_pick_folder,
            device::app_take_open_request,
            device::update_support,
            device::update_install_native,
            device::update_install_apk,
            device::update_open_release_page,
        ])
        .run(context);
    if let Err(error) = result {
        // Nothing can be shown in a window that failed to start, so report and exit non-zero.
        eprintln!("Syntext failed to start: {error}");
        std::process::exit(1);
    }
}

/*
    The updater refuses to start without a public key, and only release builds made with the
    signing secrets carry one, so the plugin is added only when the key is there.
*/
#[cfg(desktop)]
fn with_updater(builder: tauri::Builder<tauri::Wry>, available: bool) -> tauri::Builder<tauri::Wry> {
    if available {
        builder.plugin(tauri_plugin_updater::Builder::new().build())
    } else {
        builder
    }
}

#[cfg(mobile)]
fn with_updater(builder: tauri::Builder<tauri::Wry>, _available: bool) -> tauri::Builder<tauri::Wry> {
    builder
}
