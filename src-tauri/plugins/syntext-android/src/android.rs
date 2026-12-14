use serde::{Deserialize, Serialize};
use tauri::plugin::{PluginApi, PluginHandle};
use tauri::{AppHandle, Manager, Runtime};

// Package and class of SyntextPlugin.kt.
const PLUGIN_IDENTIFIER: &str = "dev.syntext.android";
const PLUGIN_CLASS: &str = "SyntextPlugin";

pub(crate) fn register<R: Runtime>(
    app: &AppHandle<R>,
    api: PluginApi<R, ()>,
) -> Result<(), Box<dyn std::error::Error>> {
    let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, PLUGIN_CLASS)?;
    app.manage(AndroidBridge(handle));
    Ok(())
}

// Kept in the app state; commands get it with app.state::<AndroidBridge<R>>().
pub struct AndroidBridge<R: Runtime>(PluginHandle<R>);

#[derive(Deserialize)]
struct Granted {
    granted: bool,
}

#[derive(Deserialize)]
struct PickedFolder {
    path: Option<String>,
}

// A file another app opened with Syntext.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
    pub path: String,
    // True when Syntext could not reach the original, so it opened a copy.
    pub copied: bool,
    // True when the original is on the device's storage and storage access would reach it.
    pub needs_access: bool,
}

#[derive(Deserialize)]
struct MaybeOpenedFile {
    path: Option<String>,
    #[serde(default)]
    copied: bool,
    #[serde(default, rename = "needsAccess")]
    needs_access: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenedFileArgs<'a> {
    copy_folder: &'a str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallUpdateArgs<'a> {
    url: &'a str,
    file_name: &'a str,
}

pub type BridgeResult<T> = Result<T, String>;

impl<R: Runtime> AndroidBridge<R> {
    pub async fn storage_access(&self) -> BridgeResult<bool> {
        let result: Granted = self.call("storageAccess", ()).await?;
        Ok(result.granted)
    }

    // Opens the system page or prompt for storage access, and returns whether it was granted.
    pub async fn request_storage_access(&self) -> BridgeResult<bool> {
        let result: Granted = self.call("requestStorageAccess", ()).await?;
        Ok(result.granted)
    }

    // The folder the user picked, or None when they cancelled.
    pub async fn pick_folder(&self) -> BridgeResult<Option<String>> {
        let result: PickedFolder = self.call("pickFolder", ()).await?;
        Ok(result.path)
    }

    pub async fn take_opened_file(&self, copy_folder: &str) -> BridgeResult<Option<OpenedFile>> {
        let result: MaybeOpenedFile = self.call("takeOpenedFile", OpenedFileArgs { copy_folder }).await?;
        Ok(result.path.map(|path| OpenedFile {
            path,
            copied: result.copied,
            needs_access: result.needs_access,
        }))
    }

    // Downloads the APK at url and opens the system installer with it.
    pub async fn install_update(&self, url: &str, file_name: &str) -> BridgeResult<()> {
        self.call::<serde::de::IgnoredAny, _>("installUpdate", InstallUpdateArgs { url, file_name })
            .await
            .map(|_| ())
    }

    async fn call<T, P>(&self, command: &str, payload: P) -> BridgeResult<T>
    where
        T: serde::de::DeserializeOwned,
        P: Serialize,
    {
        self.0
            .run_mobile_plugin_async(command, payload)
            .await
            .map_err(|error| error.to_string())
    }
}
