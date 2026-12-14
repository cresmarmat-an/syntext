#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::{AppHandle, State};

use crate::error::{AppError, AppResult};
use crate::launch::{LaunchFile, OpenRequest};
use crate::updates::{self, Installer, UpdateSupport};
use crate::workspace::path_to_string;

/*
    Commands that differ by platform: storage access and the folder picker on Android, files
    opened from the system, and installing updates. Desktop builds answer the Android-only
    ones trivially, since the frontend uses the dialog plugin and real paths there.
*/

// Copies of files other apps shared with Syntext, inside the phone's Syntext folder.
#[cfg(target_os = "android")]
const OPENED_FILES_FOLDER: &str = "Opened files";

// Whether the updater plugin was registered for this build.
pub struct UpdaterAvailable(pub bool);

#[cfg(target_os = "android")]
fn bridge(app: &AppHandle) -> State<'_, tauri_plugin_syntext_android::AndroidBridge<tauri::Wry>> {
    app.state::<tauri_plugin_syntext_android::AndroidBridge<tauri::Wry>>()
}

#[tauri::command]
pub async fn storage_access(app: AppHandle) -> AppResult<bool> {
    #[cfg(target_os = "android")]
    return bridge(&app).storage_access().await.map_err(AppError::Device);
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(true)
    }
}

#[tauri::command]
pub async fn storage_request_access(app: AppHandle) -> AppResult<bool> {
    #[cfg(target_os = "android")]
    return bridge(&app).request_storage_access().await.map_err(AppError::Device);
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(true)
    }
}

#[tauri::command]
pub async fn storage_pick_folder(app: AppHandle) -> AppResult<Option<String>> {
    #[cfg(target_os = "android")]
    return bridge(&app).pick_folder().await.map_err(AppError::Device);
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(None)
    }
}

// The file the system asked Syntext to open, once.
#[tauri::command]
pub async fn app_take_open_request(app: AppHandle, launch: State<'_, LaunchFile>) -> AppResult<Option<OpenRequest>> {
    if let Some(path) = launch.take() {
        return Ok(Some(OpenRequest {
            path: path_to_string(&path)?,
            copied: false,
            needs_access: false,
        }));
    }
    #[cfg(target_os = "android")]
    {
        let folder = app
            .path()
            .app_data_dir()?
            .join(crate::commands::MOBILE_PROJECTS_FOLDER)
            .join(OPENED_FILES_FOLDER);
        let folder = path_to_string(&folder)?;
        let opened = bridge(&app).take_opened_file(&folder).await.map_err(AppError::Device)?;
        return Ok(opened.map(|file| OpenRequest {
            path: file.path,
            copied: file.copied,
            needs_access: file.needs_access,
        }));
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Ok(None)
    }
}

fn repository() -> Option<String> {
    updates::repository_slug(env!("CARGO_PKG_REPOSITORY"))
}

fn require_repository() -> AppResult<String> {
    repository().ok_or_else(|| AppError::Update("This build does not say where its releases are published.".into()))
}

#[tauri::command]
pub fn update_support(app: AppHandle, updater: State<'_, UpdaterAvailable>) -> UpdateSupport {
    let installer = if cfg!(target_os = "android") {
        Installer::Apk
    } else if updater.0 {
        Installer::Native
    } else {
        Installer::ReleasePage
    };
    UpdateSupport {
        current_version: app.package_info().version.to_string(),
        repository: repository(),
        installer,
    }
}

/*
    Downloads and installs the newest signed release, then restarts into it. Returns false when
    the release has no update files for this system, so the caller can offer the page instead.
*/
#[tauri::command]
pub async fn update_install_native(app: AppHandle, updater: State<'_, UpdaterAvailable>) -> AppResult<bool> {
    if !updater.0 {
        return Ok(false);
    }
    #[cfg(desktop)]
    {
        use tauri_plugin_updater::UpdaterExt;
        let update_error = |error: tauri_plugin_updater::Error| {
            AppError::Update(format!("The update could not be installed: {error}"))
        };
        let Some(update) = app
            .updater()
            .map_err(update_error)?
            .check()
            .await
            .map_err(update_error)?
        else {
            return Ok(false);
        };
        update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(update_error)?;
        app.restart();
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Ok(false)
    }
}

#[tauri::command]
pub async fn update_install_apk(app: AppHandle, url: String, file_name: String) -> AppResult<()> {
    let repository = require_repository()?;
    if !updates::is_release_asset_url(&repository, &url) || !updates::is_apk_file_name(&file_name) {
        return Err(AppError::Update("That update is not a Syntext release.".into()));
    }
    #[cfg(target_os = "android")]
    return bridge(&app)
        .install_update(&url, &file_name)
        .await
        .map_err(AppError::Update);
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err(AppError::Update("Only the Android app installs APK files.".into()))
    }
}

#[tauri::command]
pub fn update_open_release_page(app: AppHandle, url: String) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let repository = require_repository()?;
    if !updates::is_release_page_url(&repository, &url) {
        return Err(AppError::Update("That page is not a Syntext release.".into()));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| AppError::Update(format!("The release page could not be opened: {error}")))
}
