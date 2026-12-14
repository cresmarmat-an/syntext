/*
    Android parts of Syntext that need the Android SDK: storage access, a folder picker that
    returns real paths, files other apps open with Syntext, and installing a downloaded update.
    On other platforms the plugin registers nothing, and the app does not call it.
*/

use tauri::plugin::{Builder, TauriPlugin};
use tauri::Runtime;

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
pub use android::{AndroidBridge, OpenedFile};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("syntext-android")
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            android::register(_app, _api)?;
            Ok(())
        })
        .build()
}
