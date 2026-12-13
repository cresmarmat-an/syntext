use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};

use portable_pty::{native_pty_system, Child, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::ipc::Channel;

use crate::error::{AppError, AppResult};

/*
    Integrated terminal sessions backed by a pseudo terminal running the user's default shell.
    Output streams to the frontend over a Channel; a reader thread per session forwards it.
    Desktop only: Android apps cannot spawn an interactive shell.
*/

const READ_BUFFER_BYTES: usize = 16 * 1024;
// Terminals smaller than this break most shells' line editing.
const MIN_COLUMNS: u16 = 2;
const MIN_ROWS: u16 = 1;

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TerminalEvent {
    Data { data: String },
    Exit { code: Option<u32> },
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

type Sessions = Arc<Mutex<HashMap<u32, Session>>>;

#[derive(Default)]
pub struct Terminals {
    next_id: AtomicU32,
    sessions: Sessions,
}

impl Terminals {
    pub fn spawn(&self, cwd: Option<PathBuf>, cols: u16, rows: u16, events: Channel<TerminalEvent>) -> AppResult<u32> {
        let pair = native_pty_system()
            .openpty(pty_size(cols, rows))
            .map_err(terminal_error)?;
        let mut command = CommandBuilder::new_default_prog();
        if let Some(cwd) = cwd {
            command.cwd(cwd);
        }
        // Lets shells and tools pick colors and key handling that xterm.js understands.
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        let child = pair.slave.spawn_command(command).map_err(terminal_error)?;
        // The slave end belongs to the child now; keeping it open would hide the child's exit.
        drop(pair.slave);
        let reader = pair.master.try_clone_reader().map_err(terminal_error)?;
        let writer = pair.master.take_writer().map_err(terminal_error)?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let killer = child.clone_killer();
        self.lock().insert(
            id,
            Session {
                master: pair.master,
                writer,
                killer,
            },
        );
        let output_events = events.clone();
        let spawned = std::thread::Builder::new()
            .name(format!("terminal-{id}-output"))
            .spawn(move || forward_output(reader, output_events))
            .and_then(|output| {
                let sessions = Arc::clone(&self.sessions);
                std::thread::Builder::new()
                    .name(format!("terminal-{id}-wait"))
                    .spawn(move || wait_for_exit(id, child, output, events, sessions))
            });
        if let Err(error) = spawned {
            // Without its threads the session can never report output or exit, so end it now.
            if let Some(mut session) = self.lock().remove(&id) {
                let _ = session.killer.kill();
            }
            return Err(error.into());
        }
        Ok(id)
    }

    pub fn write(&self, id: u32, data: &str) -> AppResult<()> {
        let mut sessions = self.lock();
        let session = sessions.get_mut(&id).ok_or_else(|| missing(id))?;
        session.writer.write_all(data.as_bytes())?;
        session.writer.flush()?;
        Ok(())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> AppResult<()> {
        let sessions = self.lock();
        let session = sessions.get(&id).ok_or_else(|| missing(id))?;
        session.master.resize(pty_size(cols, rows)).map_err(terminal_error)
    }

    // Ends the shell; the wait thread then cleans up and reports the exit as usual.
    pub fn kill(&self, id: u32) -> AppResult<()> {
        match self.lock().get_mut(&id) {
            Some(session) => Ok(session.killer.kill()?),
            None => Ok(()),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u32, Session>> {
        self.sessions.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(MIN_ROWS),
        cols: cols.max(MIN_COLUMNS),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn terminal_error(error: impl std::fmt::Display) -> AppError {
    AppError::Terminal(format!("Terminal error: {error}"))
}

fn missing(id: u32) -> AppError {
    AppError::Terminal(format!("Terminal {id} has already closed."))
}

/*
    Forwards output until the pty closes. Reads can split a multi-byte character, so
    incomplete UTF-8 at the end of a chunk waits for the next read.
*/
fn forward_output(mut reader: Box<dyn Read + Send>, events: Channel<TerminalEvent>) {
    let mut buffer = [0u8; READ_BUFFER_BYTES];
    let mut pending = Vec::new();
    loop {
        match reader.read(&mut buffer) {
            Ok(0) | Err(_) => break,
            Ok(count) => {
                pending.extend_from_slice(&buffer[..count]);
                let text = take_complete_utf8(&mut pending);
                if !text.is_empty() && events.send(TerminalEvent::Data { data: text }).is_err() {
                    // The webview is gone; nobody is listening for this session any more.
                    break;
                }
            }
        }
    }
}

/*
    Waits for the shell to exit, then drops the session. Dropping the master matters on
    Windows, where the output pipe only closes once the pseudo console is released. The exit
    event is sent after the output thread finishes so it always arrives after the last output.
*/
fn wait_for_exit(
    id: u32,
    mut child: Box<dyn Child + Send + Sync>,
    output: std::thread::JoinHandle<()>,
    events: Channel<TerminalEvent>,
    sessions: Sessions,
) {
    let code = child.wait().ok().map(|status| status.exit_code());
    drop(
        sessions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .remove(&id),
    );
    // A panic in the output thread only loses output; the exit is still worth reporting.
    let _ = output.join();
    // Sending fails only when the webview has closed, and then there is no one to tell.
    let _ = events.send(TerminalEvent::Exit { code });
}

// Drains the longest valid UTF-8 prefix; invalid bytes become U+FFFD as a terminal would show.
fn take_complete_utf8(pending: &mut Vec<u8>) -> String {
    let complete = match std::str::from_utf8(pending) {
        Ok(_) => pending.len(),
        Err(error) if error.error_len().is_none() => error.valid_up_to(),
        Err(_) => pending.len(),
    };
    let text = String::from_utf8_lossy(&pending[..complete]).into_owned();
    pending.drain(..complete);
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_split_characters_for_the_next_read() {
        let euro = "\u{20AC}".as_bytes();
        let mut pending = vec![b'a', euro[0], euro[1]];
        assert_eq!(take_complete_utf8(&mut pending), "a");
        assert_eq!(pending, vec![euro[0], euro[1]]);
        pending.push(euro[2]);
        assert_eq!(take_complete_utf8(&mut pending), "\u{20AC}");
        assert!(pending.is_empty());
    }

    #[test]
    fn replaces_invalid_bytes() {
        let mut pending = vec![b'a', 0xff, b'b'];
        assert_eq!(take_complete_utf8(&mut pending), "a\u{FFFD}b");
        assert!(pending.is_empty());
    }

    #[test]
    fn clamps_tiny_sizes() {
        let size = pty_size(0, 0);
        assert_eq!((size.cols, size.rows), (MIN_COLUMNS, MIN_ROWS));
    }
}
