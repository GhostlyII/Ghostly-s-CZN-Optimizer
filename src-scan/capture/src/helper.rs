//! Bridge to `win-helper.ps1` (byte-for-byte the Electron app's): one PowerShell process, one JSON
//! request per line on stdin, one JSON reply per line on stdout ({"ready":true} first, then
//! {"id","ok","result"|"error"}). Commands: foreground, window, input, click, drag, self. The script
//! itself refuses a click or drag unless the target window is in front and the point is inside it.
//! The WebView cannot start processes under Tauri, so `ScanSession` owns one of these.
use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct WinHelper {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
    next_id: u64,
}

impl WinHelper {
    /// Start the helper script and wait for its ready line (20 s, as in the Electron app).
    pub fn start(script: &std::path::Path) -> Result<WinHelper, String> {
        if !script.exists() {
            return Err("The window helper script is missing from this installation.".into());
        }
        let root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let ps = std::path::Path::new(&root).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
        let mut cmd = Command::new(ps);
        cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let mut child = cmd.spawn().map_err(|e| format!("Could not start the window helper: {e}"))?;
        let stdin = child.stdin.take().ok_or("Could not start the window helper.")?;
        let stdout = child.stdout.take().ok_or("Could not start the window helper.")?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        let mut h = WinHelper { child, stdin, lines: rx, next_id: 1 };
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = h.lines.recv_timeout(left).map_err(|_| {
                let _ = h.child.kill();
                "The window helper did not start within 20 seconds.".to_string()
            })?;
            if serde_json::from_str::<Value>(&line).ok().and_then(|v| v.get("ready").and_then(Value::as_bool)) == Some(true) {
                return Ok(h);
            }
        }
    }

    /// Send one command with its arguments; returns the reply's `result`, or its `error` as Err.
    /// Replies are matched by their parsed id; stale lines (from an earlier timed-out call) are skipped.
    pub fn call(&mut self, cmd: &str, args: Map<String, Value>, timeout: Duration) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let mut req = args;
        req.insert("id".into(), json!(id));
        req.insert("cmd".into(), json!(cmd));
        writeln!(self.stdin, "{}", Value::Object(req)).map_err(|e| format!("The window helper stopped: {e}"))?;
        self.stdin.flush().map_err(|e| format!("The window helper stopped: {e}"))?;
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = self.lines.recv_timeout(left).map_err(|_| format!("The window helper did not answer \"{cmd}\"."))?;
            let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
            if msg.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            return if msg.get("ok").and_then(Value::as_bool) == Some(true) {
                Ok(msg.get("result").cloned().unwrap_or(Value::Null))
            } else {
                Err(msg.get("error").and_then(Value::as_str).unwrap_or("Window helper error.").to_string())
            };
        }
    }
}

impl Drop for WinHelper {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
