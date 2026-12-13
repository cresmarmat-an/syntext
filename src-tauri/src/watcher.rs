use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

use crate::error::{AppError, AppResult};
use crate::workspace::{canonical_dir, path_to_string};

// Event the frontend listens for; the payload lists the folders whose contents changed.
pub const FOLDERS_CHANGED_EVENT: &str = "workspace://folders-changed";
// The explorer only shows expanded folders, so a few hundred covers any real tree.
const MAX_WATCHED_FOLDERS: usize = 512;
// A save or a build touches many files at once; changes are batched until this much quiet.
const QUIET_PERIOD: Duration = Duration::from_millis(200);
// Under constant churn (a long build) the explorer still refreshes this often.
const MAX_BATCH_DELAY: Duration = Duration::from_millis(1000);

/*
    Watches the folders the explorer has expanded, each without recursion, so external
    changes (git checkout, a build, another editor) show up without pressing Refresh.
    Watching only what is on screen keeps inotify usage small on large projects.
*/
#[derive(Default)]
pub struct FolderWatcher {
    state: Mutex<WatchState>,
}

#[derive(Default)]
struct WatchState {
    watcher: Option<RecommendedWatcher>,
    watched: HashSet<PathBuf>,
}

impl FolderWatcher {
    // Replaces the watched set. Folders that vanished or lie outside the root are skipped.
    pub fn watch(&self, app: &AppHandle, root: &Path, folders: &[String]) -> AppResult<()> {
        let wanted: HashSet<PathBuf> = folders
            .iter()
            .take(MAX_WATCHED_FOLDERS)
            .filter_map(|folder| canonical_dir(Path::new(folder)).ok())
            .filter(|folder| folder.starts_with(root))
            .collect();
        let mut guard = self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let state = &mut *guard;
        let watcher = match &mut state.watcher {
            Some(watcher) => watcher,
            slot @ None => slot.insert(start_watcher(app.clone())?),
        };
        let watched = &mut state.watched;
        for stale in watched.difference(&wanted) {
            // A folder deleted from disk is already unwatched by the OS; that error is expected.
            let _ = watcher.unwatch(stale);
        }
        // A folder the OS refuses to watch (for example past the inotify limit) just stays unwatched.
        let mut now_watched = HashSet::with_capacity(wanted.len());
        for folder in wanted {
            if watched.contains(&folder) || watcher.watch(&folder, RecursiveMode::NonRecursive).is_ok() {
                now_watched.insert(folder);
            }
        }
        *watched = now_watched;
        Ok(())
    }
}

fn start_watcher(app: AppHandle) -> AppResult<RecommendedWatcher> {
    let (sender, receiver) = mpsc::channel::<PathBuf>();
    let watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        let Ok(event) = result else {
            return;
        };
        for path in event.paths {
            if let Some(parent) = path.parent() {
                // The receiver only goes away when the app shuts down.
                let _ = sender.send(parent.to_path_buf());
            }
        }
    })
    .map_err(|error| AppError::Watch(error.to_string()))?;
    // The thread ends when the watcher, and with it the sender, is dropped.
    std::thread::spawn(move || forward_batches(&app, &receiver));
    Ok(watcher)
}

fn forward_batches(app: &AppHandle, receiver: &Receiver<PathBuf>) {
    while let Ok(first) = receiver.recv() {
        let mut batch = BTreeSet::from([first]);
        let started = Instant::now();
        loop {
            let remaining = MAX_BATCH_DELAY.saturating_sub(started.elapsed());
            match receiver.recv_timeout(QUIET_PERIOD.min(remaining)) {
                Ok(folder) => {
                    batch.insert(folder);
                }
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if started.elapsed() >= MAX_BATCH_DELAY {
                break;
            }
        }
        let folders: Vec<String> = batch.iter().filter_map(|folder| path_to_string(folder).ok()).collect();
        if let Err(error) = app.emit(FOLDERS_CHANGED_EVENT, folders) {
            eprintln!("Syntext could not report folder changes: {error}");
        }
    }
}
