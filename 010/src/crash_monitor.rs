use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

#[derive(Clone, Debug)]
pub enum CrashKind {
    Segfault,
    AccessViolation,
    StackOverflow,
    Abort,
    Timeout,
    UnknownExitCode(i32),
}

impl CrashKind {
    pub fn as_str(&self) -> &str {
        match self {
            CrashKind::Segfault => "SIGSEGV",
            CrashKind::AccessViolation => "ACCESS_VIOLATION",
            CrashKind::StackOverflow => "STACK_OVERFLOW",
            CrashKind::Abort => "SIGABRT",
            CrashKind::Timeout => "TIMEOUT",
            CrashKind::UnknownExitCode(_) => "UNKNOWN",
        }
    }

    pub fn description(&self) -> String {
        match self {
            CrashKind::Segfault => "Segmentation fault".to_string(),
            CrashKind::AccessViolation => format!("Access violation (code {:?})", self),
            CrashKind::StackOverflow => "Stack overflow".to_string(),
            CrashKind::Abort => "Process aborted".to_string(),
            CrashKind::Timeout => "Process timed out".to_string(),
            CrashKind::UnknownExitCode(c) => format!("Exit code {}", c),
        }
    }
}

#[derive(Clone, Debug)]
pub struct CrashRecord {
    pub iteration: u64,
    pub strategy: String,
    pub field_index: usize,
    pub mutation_desc: String,
    pub crash_kind: CrashKind,
    pub packet_data: Vec<u8>,
    pub timestamp_ms: u64,
    pub exit_code: Option<i32>,
}

#[derive(Clone, Debug)]
pub enum TargetStatus {
    NotStarted,
    Running,
    FinishedClean,
    Crashed(CrashKind),
    TimedOut,
}

pub struct CrashMonitor {
    target_path: PathBuf,
    target_args: Vec<String>,
    timeout: Duration,
    stdin_mode: StdinMode,
}

#[derive(Clone, Debug)]
pub enum StdinMode {
    Pipe,
    FileArg(String),
}

impl CrashMonitor {
    pub fn new(target_path: PathBuf) -> Self {
        Self {
            target_path,
            target_args: Vec::new(),
            timeout: Duration::from_secs(5),
            stdin_mode: StdinMode::Pipe,
        }
    }

    pub fn with_args(mut self, args: Vec<String>) -> Self {
        self.target_args = args;
        self
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn with_stdin_mode(mut self, mode: StdinMode) -> Self {
        self.stdin_mode = mode;
        self
    }

    pub fn send_and_monitor(&self, packet: &[u8]) -> TargetStatus {
        match self.stdin_mode {
            StdinMode::Pipe => self.send_via_stdin(packet),
            StdinMode::FileArg(ref template) => self.send_via_file(packet, template),
        }
    }

    fn send_via_stdin(&self, packet: &[u8]) -> TargetStatus {
        let mut cmd = std::process::Command::new(&self.target_path);
        cmd.args(&self.target_args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(_) => {
                return TargetStatus::Crashed(CrashKind::UnknownExitCode(-1));
            }
        };

        if let Some(mut stdin) = child.stdin.take() {
            let _ = std::io::Write::write_all(&mut stdin, packet);
            drop(stdin);
        }

        let start = Instant::now();
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    return classify_exit(status);
                }
                Ok(None) => {
                    if start.elapsed() > self.timeout {
                        let _ = child.kill();
                        let _ = child.wait();
                        return TargetStatus::TimedOut;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(_) => {
                    return TargetStatus::Crashed(CrashKind::UnknownExitCode(-2));
                }
            }
        }
    }

    fn send_via_file(&self, packet: &[u8], template: &str) -> TargetStatus {
        let tmp_path = format!("fuzz_input_{}.bin", std::process::id());

        if let Err(_) = std::fs::write(&tmp_path, packet) {
            return TargetStatus::Crashed(CrashKind::UnknownExitCode(-3));
        }

        let args: Vec<String> = self.target_args.iter().map(|a| {
            if a == template {
                tmp_path.clone()
            } else {
                a.clone()
            }
        }).collect();

        let mut cmd = std::process::Command::new(&self.target_path);
        cmd.args(&args)
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(_) => {
                let _ = std::fs::remove_file(&tmp_path);
                return TargetStatus::Crashed(CrashKind::UnknownExitCode(-1));
            }
        };

        let start = Instant::now();
        let result = loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    break classify_exit(status);
                }
                Ok(None) => {
                    if start.elapsed() > self.timeout {
                        let _ = child.kill();
                        let _ = child.wait();
                        break TargetStatus::TimedOut;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                Err(_) => {
                    break TargetStatus::Crashed(CrashKind::UnknownExitCode(-2));
                }
            }
        };

        let _ = std::fs::remove_file(&tmp_path);
        result
    }

    pub fn target_path(&self) -> &PathBuf {
        &self.target_path
    }

    pub fn timeout(&self) -> Duration {
        self.timeout
    }
}

fn classify_exit(status: std::process::ExitStatus) -> TargetStatus {
    #[cfg(windows)]
    {
        let code = status.code().unwrap_or(-1);
        let code_u32 = code as u32;
        match code_u32 {
            0 => TargetStatus::FinishedClean,
            0xC0000005 => TargetStatus::Crashed(CrashKind::AccessViolation),
            0xC00000FD => TargetStatus::Crashed(CrashKind::StackOverflow),
            3 => TargetStatus::Crashed(CrashKind::Abort),
            c if c >= 0x40000000 => TargetStatus::Crashed(CrashKind::UnknownExitCode(c as i32)),
            _ => {
                if code == 0 {
                    TargetStatus::FinishedClean
                } else {
                    TargetStatus::Crashed(CrashKind::UnknownExitCode(code))
                }
            }
        }
    }

    #[cfg(not(windows))]
    {
        use std::os::unix::process::ExitStatusExt;
        match status.signal() {
            Some(11) => TargetStatus::Crashed(CrashKind::Segfault),
            Some(6) => TargetStatus::Crashed(CrashKind::Abort),
            Some(sig) => TargetStatus::Crashed(CrashKind::UnknownExitCode(sig)),
            None => {
                if status.success() {
                    TargetStatus::FinishedClean
                } else {
                    TargetStatus::Crashed(CrashKind::UnknownExitCode(status.code().unwrap_or(-1)))
                }
            }
        }
    }
}
