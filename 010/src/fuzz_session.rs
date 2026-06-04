use crate::crash_monitor::{CrashMonitor, CrashRecord, StdinMode, TargetStatus};
use crate::fuzzer::{Fuzzer, MutatedPacket, MutationStrategy};
use crate::syntax_tree::ProtocolTree;
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FuzzState {
    Idle,
    Running,
    Paused,
    Finished,
}

#[derive(Clone, Debug)]
pub struct FuzzStats {
    pub total_iterations: u64,
    pub total_crashes: usize,
    pub total_timeouts: usize,
    pub total_clean: u64,
    pub iterations_per_sec: f64,
    pub elapsed_secs: f64,
    pub unique_crash_types: usize,
}

impl FuzzStats {
    pub fn new() -> Self {
        Self {
            total_iterations: 0,
            total_crashes: 0,
            total_timeouts: 0,
            total_clean: 0,
            iterations_per_sec: 0.0,
            elapsed_secs: 0.0,
            unique_crash_types: 0,
        }
    }
}

pub struct FuzzSession {
    pub fuzzer: Fuzzer,
    pub monitor: Option<CrashMonitor>,
    pub state: FuzzState,
    pub crashes: Vec<CrashRecord>,
    pub stats: FuzzStats,
    pub max_iterations: u64,
    pub base_packet: Vec<u8>,
    pub tree: ProtocolTree,
    pub last_packet: Option<MutatedPacket>,
    pub strategy_filter: Vec<String>,
    pub crash_output_dir: Option<String>,
    start_time: Option<Instant>,
    pause_accumulated: Duration,
    pause_start: Option<Instant>,
}

impl FuzzSession {
    pub fn new(base_packet: Vec<u8>, tree: ProtocolTree, seed: u64) -> Self {
        Self {
            fuzzer: Fuzzer::new(seed),
            monitor: None,
            state: FuzzState::Idle,
            crashes: Vec::new(),
            stats: FuzzStats::new(),
            max_iterations: 10000,
            base_packet,
            tree,
            last_packet: None,
            strategy_filter: Vec::new(),
            crash_output_dir: Some("crashes".to_string()),
            start_time: None,
            pause_accumulated: Duration::ZERO,
            pause_start: None,
        }
    }

    pub fn set_target(&mut self, path: PathBuf, args: Vec<String>, timeout_secs: u64, file_arg: Option<String>) {
        let stdin_mode = match file_arg {
            Some(template) => StdinMode::FileArg(template),
            None => StdinMode::Pipe,
        };
        let monitor = CrashMonitor::new(path)
            .with_args(args)
            .with_timeout(Duration::from_secs(timeout_secs))
            .with_stdin_mode(stdin_mode);
        self.monitor = Some(monitor);
    }

    pub fn set_strategy_filter(&mut self, strategies: Vec<String>) {
        self.strategy_filter = strategies.clone();
        if strategies.is_empty() {
            self.fuzzer = Fuzzer::new(self.fuzzer.iteration());
        } else {
            let filtered: Vec<MutationStrategy> = MutationStrategy::all()
                .into_iter()
                .filter(|s| strategies.iter().any(|f| f == s.name()))
                .collect();
            if !filtered.is_empty() {
                self.fuzzer = Fuzzer::with_strategies(self.fuzzer.iteration(), filtered);
            }
        }
    }

    pub fn start(&mut self) {
        if self.state == FuzzState::Idle || self.state == FuzzState::Finished {
            self.start_time = Some(Instant::now());
            self.pause_accumulated = Duration::ZERO;
        }
        self.state = FuzzState::Running;
        if let Some(ref dir) = self.crash_output_dir {
            let _ = std::fs::create_dir_all(dir);
        }
    }

    pub fn pause(&mut self) {
        if self.state == FuzzState::Running {
            self.state = FuzzState::Paused;
            self.pause_start = Some(Instant::now());
        }
    }

    pub fn resume(&mut self) {
        if self.state == FuzzState::Paused {
            if let Some(ps) = self.pause_start.take() {
                self.pause_accumulated += ps.elapsed();
            }
            self.state = FuzzState::Running;
        }
    }

    pub fn stop(&mut self) {
        self.state = FuzzState::Finished;
    }

    pub fn tick(&mut self) -> bool {
        if self.state != FuzzState::Running {
            return false;
        }

        if self.stats.total_iterations >= self.max_iterations {
            self.state = FuzzState::Finished;
            return false;
        }

        let mutated = self.fuzzer.generate_one(&self.base_packet, &self.tree);
        self.last_packet = Some(mutated.clone());
        self.stats.total_iterations += 1;

        if let Some(ref monitor) = self.monitor {
            let status = monitor.send_and_monitor(&mutated.data);

            match status {
                TargetStatus::FinishedClean => {
                    self.stats.total_clean += 1;
                }
                TargetStatus::Crashed(kind) => {
                    self.stats.total_crashes += 1;
                    let record = CrashRecord {
                        iteration: self.stats.total_iterations,
                        strategy: mutated.strategy.clone(),
                        field_index: mutated.field_index,
                        mutation_desc: mutated.mutation_desc.clone(),
                        crash_kind: kind.clone(),
                        packet_data: mutated.data.clone(),
                        timestamp_ms: self.elapsed_ms(),
                        exit_code: None,
                    };

                    self.save_crash(&record);
                    self.crashes.push(record);
                    self.update_unique_crash_types();
                }
                TargetStatus::TimedOut => {
                    self.stats.total_timeouts += 1;
                }
                TargetStatus::NotStarted | TargetStatus::Running => {}
            }
        }

        self.update_stats();

        true
    }

    pub fn tick_batch(&mut self, count: usize) -> usize {
        let mut completed = 0;
        for _ in 0..count {
            if !self.tick() {
                break;
            }
            completed += 1;
        }
        completed
    }

    fn elapsed_ms(&self) -> u64 {
        self.start_time
            .map(|t| {
                let elapsed = t.elapsed() - self.pause_accumulated;
                elapsed.as_millis() as u64
            })
            .unwrap_or(0)
    }

    fn update_stats(&mut self) {
        if let Some(start) = self.start_time {
            let elapsed = start.elapsed() - self.pause_accumulated;
            self.stats.elapsed_secs = elapsed.as_secs_f64();
            if self.stats.elapsed_secs > 0.0 {
                self.stats.iterations_per_sec =
                    self.stats.total_iterations as f64 / self.stats.elapsed_secs;
            }
        }
    }

    fn update_unique_crash_types(&mut self) {
        let mut kinds = std::collections::HashSet::new();
        for c in &self.crashes {
            kinds.insert(c.crash_kind.as_str().to_string());
        }
        self.stats.unique_crash_types = kinds.len();
    }

    fn save_crash(&self, record: &CrashRecord) {
        if let Some(ref dir) = self.crash_output_dir {
            let filename = format!(
                "{}/crash_{}_{}.bin",
                dir, record.iteration, record.crash_kind.as_str()
            );
            let _ = std::fs::write(&filename, &record.packet_data);

            let meta_filename = format!(
                "{}/crash_{}_{}.txt",
                dir, record.iteration, record.crash_kind.as_str()
            );
            let meta = format!(
                "Iteration: {}\nStrategy: {}\nField: {}\nMutation: {}\nCrash: {}\nTimestamp: {}ms\nDataLen: {}\n",
                record.iteration,
                record.strategy,
                record.field_index,
                record.mutation_desc,
                record.crash_kind.description(),
                record.timestamp_ms,
                record.packet_data.len(),
            );
            let _ = std::fs::write(&meta_filename, meta);
        }
    }

    pub fn export_report(&self) -> String {
        let mut lines = Vec::new();
        lines.push("═══════════════════════════════════════".to_string());
        lines.push("  FUZZ SESSION REPORT".to_string());
        lines.push("═══════════════════════════════════════".to_string());
        lines.push(format!("Total iterations: {}", self.stats.total_iterations));
        lines.push(format!("Total crashes:    {}", self.stats.total_crashes));
        lines.push(format!("Total timeouts:   {}", self.stats.total_timeouts));
        lines.push(format!("Clean runs:       {}", self.stats.total_clean));
        lines.push(format!("Iter/sec:         {:.1}", self.stats.iterations_per_sec));
        lines.push(format!("Elapsed:          {:.1}s", self.stats.elapsed_secs));
        lines.push("".to_string());

        if !self.crashes.is_empty() {
            lines.push("── CRASH DETAILS ──".to_string());
            for c in &self.crashes {
                lines.push(format!(
                    "  [iter {}] {} | {} | {}",
                    c.iteration, c.crash_kind.as_str(), c.strategy, c.mutation_desc
                ));
            }
        }

        lines.join("\n")
    }
}
