use ratatui::{
    Frame,
    layout::{Constraint, Direction, Layout, Rect},
    style::{Color, Modifier, Style},
    text::{Line, Span},
    widgets::{Block, Borders, Gauge, List, ListItem, ListState, Paragraph, Scrollbar, ScrollbarOrientation, ScrollbarState, Wrap},
};

use crate::analyzer;
use crate::crash_monitor::CrashKind;
use crate::fuzz_session::{FuzzSession, FuzzState};
use crate::loader::PacketStream;
use crate::syntax_tree::{Endianness, FieldAnnotation, FieldType, ProtocolTree};
use crate::lua_gen;

const HEX_BYTES_PER_LINE: usize = 16;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pane {
    Hex,
    Tree,
    Fuzz,
    Help,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum InputMode {
    Normal,
    EditName,
    EditType,
    EditEndianness,
    EditDescription,
    EditProtocolName,
    EditPort,
    EditTargetPath,
    EditTargetArgs,
    EditFuzzSeed,
    EditFuzzMaxIter,
}

pub struct App {
    pub stream: PacketStream,
    pub tree: ProtocolTree,
    pub current_packet: usize,
    pub should_exit: bool,

    pane: Pane,
    input_mode: InputMode,
    hex_scroll: usize,
    tree_state: ListState,
    tree_scroll_offset: usize,

    selected_boundary: Option<usize>,

    edit_buffer: String,
    edit_field_idx: usize,

    protocol_name: String,
    dissector_port: u16,

    help_visible: bool,
    status_msg: String,

    fuzz_session: FuzzSession,
    crash_list_state: ListState,
    fuzz_scroll: usize,
}

impl App {
    pub fn new(stream: PacketStream, tree: ProtocolTree) -> Self {
        let data_len = stream.first_packet_data().len();
        let proto_name = stream.source.clone();
        let port: u16 = 9999;

        let base_packet = stream.first_packet_data().to_vec();
        let fuzz_tree = tree.clone();
        let fuzz_session = FuzzSession::new(base_packet, fuzz_tree, 42);

        Self {
            stream,
            tree,
            current_packet: 0,
            should_exit: false,
            pane: Pane::Hex,
            input_mode: InputMode::Normal,
            hex_scroll: 0,
            tree_state: ListState::default(),
            tree_scroll_offset: 0,
            selected_boundary: None,
            edit_buffer: String::new(),
            edit_field_idx: 0,
            protocol_name: proto_name,
            dissector_port: port,
            help_visible: false,
            status_msg: format!("Loaded {} packets, {} bytes", 1, data_len),
            fuzz_session,
            crash_list_state: ListState::default(),
            fuzz_scroll: 0,
        }
    }

    pub fn current_data(&self) -> Vec<u8> {
        if self.current_packet < self.stream.packets.len() {
            self.stream.packets[self.current_packet].data.clone()
        } else {
            Vec::new()
        }
    }

    pub fn handle_key(&mut self, key: crossterm::event::KeyEvent) {
        match self.input_mode {
            InputMode::Normal => self.handle_normal_key(key),
            _ => self.handle_edit_key(key),
        }
    }

    fn handle_normal_key(&mut self, key: crossterm::event::KeyEvent) {
        use crossterm::event::KeyCode;

        match key.code {
            KeyCode::Char('q') => {
                if self.fuzz_session.state == FuzzState::Running {
                    self.fuzz_session.stop();
                    self.status_msg = "Fuzz session stopped.".to_string();
                } else {
                    self.should_exit = true;
                }
            }
            KeyCode::Tab => {
                self.pane = match self.pane {
                    Pane::Hex => Pane::Tree,
                    Pane::Tree => Pane::Fuzz,
                    Pane::Fuzz => Pane::Hex,
                    Pane::Help => Pane::Hex,
                };
            }
            KeyCode::Char('?') => {
                self.help_visible = !self.help_visible;
                if self.help_visible {
                    self.pane = Pane::Help;
                }
            }
            KeyCode::Char('n') | KeyCode::Down => match self.pane {
                Pane::Hex => {
                    let data = self.current_data();
                    let max_scroll = data.len() / HEX_BYTES_PER_LINE;
                    if self.hex_scroll < max_scroll {
                        self.hex_scroll += 1;
                    }
                }
                Pane::Tree => self.tree_next(),
                Pane::Fuzz => {
                    self.fuzz_scroll = self.fuzz_scroll.saturating_add(1);
                }
                Pane::Help => {}
            },
            KeyCode::Char('p') | KeyCode::Up => match self.pane {
                Pane::Hex => {
                    if self.hex_scroll > 0 {
                        self.hex_scroll -= 1;
                    }
                }
                Pane::Tree => self.tree_prev(),
                Pane::Fuzz => {
                    self.fuzz_scroll = self.fuzz_scroll.saturating_sub(1);
                }
                Pane::Help => {}
            },
            KeyCode::Char('a') => {
                if let Some(idx) = self.selected_boundary {
                    self.edit_field_idx = idx;
                    let b = &self.tree.boundaries[idx];
                    let existing = self.tree.annotations.get(&b.start);
                    self.edit_buffer = existing
                        .map(|a| a.name.clone())
                        .unwrap_or_default();
                    self.input_mode = InputMode::EditName;
                    self.status_msg = "Enter field name (Esc to cancel):".to_string();
                }
            }
            KeyCode::Char('t') => {
                if let Some(idx) = self.selected_boundary {
                    self.edit_field_idx = idx;
                    let b = &self.tree.boundaries[idx];
                    let existing = self.tree.annotations.get(&b.start);
                    self.edit_buffer = existing
                        .map(|a| a.field_type.as_str().to_string())
                        .unwrap_or_else(|| b.label.clone());
                    self.input_mode = InputMode::EditType;
                    self.status_msg = "Enter field type (Esc to cancel):".to_string();
                }
            }
            KeyCode::Char('e') => {
                if let Some(idx) = self.selected_boundary {
                    self.edit_field_idx = idx;
                    let b = &self.tree.boundaries[idx];
                    let existing = self.tree.annotations.get(&b.start);
                    self.edit_buffer = existing
                        .map(|a| match a.endianness {
                            Endianness::Big => "be".to_string(),
                            Endianness::Little => "le".to_string(),
                        })
                        .unwrap_or_else(|| "be".to_string());
                    self.input_mode = InputMode::EditEndianness;
                    self.status_msg = "Endianness (be/le, Esc to cancel):".to_string();
                }
            }
            KeyCode::Char('d') => {
                if let Some(idx) = self.selected_boundary {
                    self.edit_field_idx = idx;
                    let b = &self.tree.boundaries[idx];
                    let existing = self.tree.annotations.get(&b.start);
                    self.edit_buffer = existing
                        .map(|a| a.description.clone())
                        .unwrap_or_default();
                    self.input_mode = InputMode::EditDescription;
                    self.status_msg = "Enter description (Esc to cancel):".to_string();
                }
            }
            KeyCode::Char('g') => {
                self.tree.fill_gaps();
                self.status_msg = "Filled gaps between boundaries.".to_string();
            }
            KeyCode::Char('r') => {
                let data = self.current_data();
                self.tree = analyzer::analyze(&data);
                self.selected_boundary = None;
                self.status_msg = "Re-analyzed data.".to_string();
            }
            KeyCode::Char('w') => {
                self.edit_buffer = self.protocol_name.clone();
                self.input_mode = InputMode::EditProtocolName;
                self.status_msg = "Protocol name for Lua dissector:".to_string();
            }
            KeyCode::Char('x') => {
                self.edit_buffer = self.dissector_port.to_string();
                self.input_mode = InputMode::EditPort;
                self.status_msg = "Dissector port number:".to_string();
            }
            KeyCode::Char('s') => {
                self.tree.fill_gaps();
                let lua = lua_gen::generate_lua_dissector(
                    &self.tree,
                    &self.protocol_name,
                    self.dissector_port,
                );
                let filename = format!("{}_dissector.lua", self.protocol_name.to_lowercase());
                match std::fs::write(&filename, &lua) {
                    Ok(()) => self.status_msg = format!("Saved dissector to {}", filename),
                    Err(e) => self.status_msg = format!("Error saving: {}", e),
                }
            }
            KeyCode::Char('c') => {
                if let Some(idx) = self.selected_boundary {
                    let start = self.tree.boundaries[idx].start;
                    self.tree.remove_annotation(start);
                    self.status_msg = format!("Cleared annotation at offset {}", start);
                }
            }
            KeyCode::Char('[') => {
                if self.current_packet > 0 {
                    self.current_packet -= 1;
                    let data = self.current_data();
                    self.tree = analyzer::analyze(&data);
                    self.hex_scroll = 0;
                    self.selected_boundary = None;
                    self.status_msg = format!("Packet {} / {}", self.current_packet + 1, self.stream.packets.len());
                }
            }
            KeyCode::Char(']') => {
                if self.current_packet < self.stream.packets.len() - 1 {
                    self.current_packet += 1;
                    let data = self.current_data();
                    self.tree = analyzer::analyze(&data);
                    self.hex_scroll = 0;
                    self.selected_boundary = None;
                    self.status_msg = format!("Packet {} / {}", self.current_packet + 1, self.stream.packets.len());
                }
            }
            KeyCode::PageDown => {
                let data = self.current_data();
                let max_scroll = data.len() / HEX_BYTES_PER_LINE;
                self.hex_scroll = (self.hex_scroll + 10).min(max_scroll);
            }
            KeyCode::PageUp => {
                self.hex_scroll = self.hex_scroll.saturating_sub(10);
            }

            KeyCode::Char('f') => {
                self.pane = Pane::Fuzz;
                self.status_msg = "Fuzz pane. F1=start F2=pause F3=stop".to_string();
            }
            KeyCode::F(1) => {
                if self.pane == Pane::Fuzz {
                    match self.fuzz_session.state {
                        FuzzState::Idle | FuzzState::Finished => {
                            self.fuzz_session.tree = self.tree.clone();
                            self.fuzz_session.base_packet = self.current_data();
                            self.fuzz_session.start();
                            self.status_msg = "Fuzzing started!".to_string();
                        }
                        FuzzState::Paused => {
                            self.fuzz_session.resume();
                            self.status_msg = "Fuzzing resumed.".to_string();
                        }
                        FuzzState::Running => {}
                    }
                }
            }
            KeyCode::F(2) => {
                if self.pane == Pane::Fuzz && self.fuzz_session.state == FuzzState::Running {
                    self.fuzz_session.pause();
                    self.status_msg = "Fuzzing paused.".to_string();
                }
            }
            KeyCode::F(3) => {
                if self.pane == Pane::Fuzz {
                    self.fuzz_session.stop();
                    self.status_msg = "Fuzzing stopped.".to_string();
                }
            }
            KeyCode::Char('o') => {
                if self.pane == Pane::Fuzz {
                    self.edit_buffer = String::new();
                    self.input_mode = InputMode::EditTargetPath;
                    self.status_msg = "Target binary path:".to_string();
                }
            }
            KeyCode::Char('m') => {
                if self.pane == Pane::Fuzz {
                    self.edit_buffer = self.fuzz_session.max_iterations.to_string();
                    self.input_mode = InputMode::EditFuzzMaxIter;
                    self.status_msg = "Max iterations:".to_string();
                }
            }
            KeyCode::Char('z') => {
                if self.pane == Pane::Fuzz {
                    self.edit_buffer = "42".to_string();
                    self.input_mode = InputMode::EditFuzzSeed;
                    self.status_msg = "RNG seed:".to_string();
                }
            }
            KeyCode::Char('v') => {
                if self.pane == Pane::Fuzz && !self.fuzz_session.crashes.is_empty() {
                    let report = self.fuzz_session.export_report();
                    let filename = "fuzz_report.txt";
                    match std::fs::write(filename, &report) {
                        Ok(()) => self.status_msg = format!("Fuzz report saved to {}", filename),
                        Err(e) => self.status_msg = format!("Error: {}", e),
                    }
                }
            }
            _ => {}
        }
    }

    fn handle_edit_key(&mut self, key: crossterm::event::KeyEvent) {
        use crossterm::event::KeyCode;

        match key.code {
            KeyCode::Esc => {
                self.input_mode = InputMode::Normal;
                self.status_msg = String::new();
            }
            KeyCode::Enter => {
                self.commit_edit();
                self.input_mode = InputMode::Normal;
            }
            KeyCode::Backspace => {
                self.edit_buffer.pop();
            }
            KeyCode::Char(c) => {
                self.edit_buffer.push(c);
            }
            _ => {}
        }
    }

    fn commit_edit(&mut self) {
        let idx = self.edit_field_idx;
        if idx >= self.tree.boundaries.len() && !matches!(self.input_mode,
            InputMode::EditProtocolName | InputMode::EditPort |
            InputMode::EditTargetPath | InputMode::EditTargetArgs |
            InputMode::EditFuzzSeed | InputMode::EditFuzzMaxIter)
        {
            self.status_msg = "Invalid boundary index.".to_string();
            return;
        }

        match self.input_mode {
            InputMode::EditName => {
                let b = &self.tree.boundaries[idx];
                let existing = self.tree.annotations.get(&b.start).cloned();
                let mut ann = existing.unwrap_or_else(|| FieldAnnotation {
                    name: self.edit_buffer.clone(),
                    field_type: FieldType::from_str(&b.label),
                    endianness: Endianness::Big,
                    description: String::new(),
                });
                ann.name = self.edit_buffer.clone();
                self.tree.annotate(b.start, ann);
                self.status_msg = format!("Name set to '{}'", self.edit_buffer);
            }
            InputMode::EditType => {
                let b = &self.tree.boundaries[idx];
                let existing = self.tree.annotations.get(&b.start).cloned();
                let mut ann = existing.unwrap_or_else(|| FieldAnnotation {
                    name: format!("field_{}", b.start),
                    field_type: FieldType::from_str(&self.edit_buffer),
                    endianness: Endianness::Big,
                    description: String::new(),
                });
                ann.field_type = FieldType::from_str(&self.edit_buffer);
                self.tree.annotate(b.start, ann);
                self.status_msg = format!("Type set to '{}'", self.edit_buffer);
            }
            InputMode::EditEndianness => {
                let b = &self.tree.boundaries[idx];
                let existing = self.tree.annotations.get(&b.start).cloned();
                let mut ann = existing.unwrap_or_else(|| FieldAnnotation {
                    name: format!("field_{}", b.start),
                    field_type: FieldType::from_str(&b.label),
                    endianness: Endianness::Big,
                    description: String::new(),
                });
                ann.endianness = match self.edit_buffer.as_str() {
                    "le" | "little" => Endianness::Little,
                    _ => Endianness::Big,
                };
                self.tree.annotate(b.start, ann);
                self.status_msg = format!("Endianness set to '{}'", self.edit_buffer);
            }
            InputMode::EditDescription => {
                let b = &self.tree.boundaries[idx];
                let existing = self.tree.annotations.get(&b.start).cloned();
                let mut ann = existing.unwrap_or_else(|| FieldAnnotation {
                    name: format!("field_{}", b.start),
                    field_type: FieldType::from_str(&b.label),
                    endianness: Endianness::Big,
                    description: self.edit_buffer.clone(),
                });
                ann.description = self.edit_buffer.clone();
                self.tree.annotate(b.start, ann);
                self.status_msg = "Description set.".to_string();
            }
            InputMode::EditProtocolName => {
                self.protocol_name = self.edit_buffer.clone();
                self.status_msg = format!("Protocol name set to '{}'", self.edit_buffer);
            }
            InputMode::EditPort => {
                if let Ok(port) = self.edit_buffer.parse::<u16>() {
                    self.dissector_port = port;
                    self.status_msg = format!("Dissector port set to {}", port);
                } else {
                    self.status_msg = "Invalid port number.".to_string();
                }
            }
            InputMode::EditTargetPath => {
                let path = std::path::PathBuf::from(&self.edit_buffer);
                self.fuzz_session.set_target(path, Vec::new(), 5, None);
                self.status_msg = format!("Target set to: {}", self.edit_buffer);
            }
            InputMode::EditTargetArgs => {
                self.status_msg = "Target args configured.".to_string();
            }
            InputMode::EditFuzzSeed => {
                if let Ok(seed) = self.edit_buffer.parse::<u64>() {
                    self.fuzz_session.fuzzer = crate::fuzzer::Fuzzer::new(seed);
                    self.status_msg = format!("Fuzz seed set to {}", seed);
                } else {
                    self.status_msg = "Invalid seed.".to_string();
                }
            }
            InputMode::EditFuzzMaxIter => {
                if let Ok(max) = self.edit_buffer.parse::<u64>() {
                    self.fuzz_session.max_iterations = max;
                    self.status_msg = format!("Max iterations set to {}", max);
                } else {
                    self.status_msg = "Invalid number.".to_string();
                }
            }
            InputMode::Normal => {}
        }
    }

    pub fn tick_fuzz(&mut self) {
        if self.fuzz_session.state == FuzzState::Running {
            self.fuzz_session.tick();
        }
    }

    fn tree_next(&mut self) {
        if self.tree.boundaries.is_empty() {
            return;
        }
        let next = self.selected_boundary.map_or(0, |i| (i + 1).min(self.tree.boundaries.len() - 1));
        self.selected_boundary = Some(next);
        self.tree_state.select(Some(next));
    }

    fn tree_prev(&mut self) {
        if self.tree.boundaries.is_empty() {
            return;
        }
        let prev = self.selected_boundary.map_or(0, |i| i.saturating_sub(1));
        self.selected_boundary = Some(prev);
        self.tree_state.select(Some(prev));
    }

    pub fn draw(&mut self, f: &mut Frame) {
        let chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Min(0),
                Constraint::Length(3),
            ])
            .split(f.area());

        let body = chunks[0];
        let status_area = chunks[1];

        if self.help_visible {
            self.draw_help(f, body);
        } else {
            let body_chunks = Layout::default()
                .direction(Direction::Horizontal)
                .constraints([
                    Constraint::Percentage(40),
                    Constraint::Percentage(30),
                    Constraint::Percentage(30),
                ])
                .split(body);

            self.draw_hex(f, body_chunks[0]);
            self.draw_tree(f, body_chunks[1]);
            self.draw_fuzz(f, body_chunks[2]);
        }

        self.draw_status(f, status_area);
    }

    fn draw_hex(&self, f: &mut Frame, area: Rect) {
        let data = self.current_data();
        let total_lines = (data.len() + HEX_BYTES_PER_LINE - 1) / HEX_BYTES_PER_LINE;
        let visible_lines = area.height.saturating_sub(2) as usize;

        let title = format!(
            " HEX [Pkt {}/{}] ",
            self.current_packet + 1,
            self.stream.packets.len()
        );

        let mut lines: Vec<Line> = Vec::new();

        for line_idx in 0..visible_lines {
            let data_idx = self.hex_scroll + line_idx;
            if data_idx >= total_lines {
                break;
            }

            let offset = data_idx * HEX_BYTES_PER_LINE;
            let end = (offset + HEX_BYTES_PER_LINE).min(data.len());

            let mut spans = Vec::new();

            let addr = format!("{:08x}  ", offset);
            spans.push(Span::styled(addr, Style::default().fg(Color::DarkGray)));

            for i in offset..end {
                let byte = data[i];
                let in_boundary = self.tree.boundaries.iter().position(|b| i >= b.start && i < b.end);
                let is_selected = in_boundary.map_or(false, |idx| Some(idx) == self.selected_boundary);

                let style = if is_selected {
                    Style::default().fg(Color::Black).bg(Color::Cyan).add_modifier(Modifier::BOLD)
                } else if let Some(bidx) = in_boundary {
                    let color = boundary_color(bidx);
                    Style::default().fg(color)
                } else {
                    Style::default().fg(Color::Gray)
                };

                spans.push(Span::styled(format!("{:02x} ", byte), style));
            }

            if end - offset < HEX_BYTES_PER_LINE {
                let padding = (HEX_BYTES_PER_LINE - (end - offset)) * 3;
                spans.push(Span::raw(" ".repeat(padding)));
            }

            spans.push(Span::raw(" "));

            for i in offset..end {
                let byte = data[i];
                let in_boundary = self.tree.boundaries.iter().position(|b| i >= b.start && i < b.end);
                let is_selected = in_boundary.map_or(false, |idx| Some(idx) == self.selected_boundary);

                let style = if is_selected {
                    Style::default().fg(Color::Black).bg(Color::Cyan)
                } else if let Some(bidx) = in_boundary {
                    let color = boundary_color(bidx);
                    Style::default().fg(color)
                } else {
                    Style::default().fg(Color::DarkGray)
                };

                let ch = if byte >= 0x20 && byte < 0x7f { byte as char } else { '.' };
                spans.push(Span::styled(ch.to_string(), style));
            }

            lines.push(Line::from(spans));
        }

        let block = Block::default()
            .title(title)
            .borders(Borders::ALL)
            .border_style(if self.pane == Pane::Hex {
                Style::default().fg(Color::Cyan)
            } else {
                Style::default()
            });

        let paragraph = Paragraph::new(lines).block(block);
        f.render_widget(paragraph, area);

        if total_lines > visible_lines {
            let mut scrollbar_state = ScrollbarState::new(total_lines)
                .position(self.hex_scroll);
            let scrollbar = Scrollbar::new(ScrollbarOrientation::VerticalRight);
            f.render_stateful_widget(scrollbar, area, &mut scrollbar_state);
        }
    }

    fn draw_tree(&mut self, f: &mut Frame, area: Rect) {
        let items: Vec<ListItem> = self
            .tree
            .boundaries
            .iter()
            .enumerate()
            .map(|(idx, b)| {
                let ann = self.tree.annotations.get(&b.start);
                let name = ann
                    .as_ref()
                    .map(|a| if a.name.is_empty() { "unnamed".to_string() } else { a.name.clone() })
                    .unwrap_or_else(|| "unnamed".to_string());
                let ftype = ann
                    .as_ref()
                    .map(|a| a.field_type.as_str().to_string())
                    .unwrap_or_else(|| b.label.clone());

                let color = boundary_color(idx);
                let field_len = b.end - b.start;

                let fuzz_marker = if b.fuzz_hint.fuzzable { "F" } else { "-" };
                let endian_marker = match &b.detected_endianness {
                    Some(crate::syntax_tree::Endianness::Big) => "BE",
                    Some(crate::syntax_tree::Endianness::Little) => "LE",
                    None => "--",
                };

                let line = Line::from(vec![
                    Span::styled(
                        format!(" {:>4}:{:<4} ", b.start, b.end),
                        Style::default().fg(Color::DarkGray),
                    ),
                    Span::styled(
                        format!("{:<12} ", name),
                        Style::default().fg(color).add_modifier(Modifier::BOLD),
                    ),
                    Span::styled(
                        format!("{:<10} ", ftype),
                        Style::default().fg(Color::Yellow),
                    ),
                    Span::styled(
                        format!("{}B", field_len),
                        Style::default().fg(Color::White),
                    ),
                    Span::styled(
                        format!(" {} ", endian_marker),
                        Style::default().fg(Color::LightBlue),
                    ),
                    Span::styled(
                        format!("{}", fuzz_marker),
                        Style::default().fg(Color::Magenta),
                    ),
                ]);

                ListItem::new(line)
            })
            .collect();

        let title = format!(
            " TREE [{} fields] ",
            self.tree.boundaries.len()
        );

        let block = Block::default()
            .title(title)
            .borders(Borders::ALL)
            .border_style(if self.pane == Pane::Tree {
                Style::default().fg(Color::Cyan)
            } else {
                Style::default()
            });

        let list = List::new(items)
            .block(block)
            .highlight_style(
                Style::default()
                    .bg(Color::DarkGray)
                    .add_modifier(Modifier::BOLD),
            );

        f.render_stateful_widget(list, area, &mut self.tree_state);
    }

    fn draw_fuzz(&mut self, f: &mut Frame, area: Rect) {
        let chunks = Layout::default()
            .direction(Direction::Vertical)
            .constraints([
                Constraint::Length(9),
                Constraint::Min(0),
            ])
            .split(area);

        self.draw_fuzz_stats(f, chunks[0]);
        self.draw_crash_list(f, chunks[1]);
    }

    fn draw_fuzz_stats(&self, f: &mut Frame, area: Rect) {
        let stats = &self.fuzz_session.stats;
        let state = &self.fuzz_session.state;

        let state_str = match state {
            FuzzState::Idle => "IDLE",
            FuzzState::Running => "RUNNING",
            FuzzState::Paused => "PAUSED",
            FuzzState::Finished => "DONE",
        };

        let state_color = match state {
            FuzzState::Idle => Color::Gray,
            FuzzState::Running => Color::Green,
            FuzzState::Paused => Color::Yellow,
            FuzzState::Finished => Color::Cyan,
        };

        let target = self.fuzz_session.monitor
            .as_ref()
            .map(|m| m.target_path().to_string_lossy().to_string())
            .unwrap_or_else(|| "(none)".to_string());

        let progress = if self.fuzz_session.max_iterations > 0 {
            (stats.total_iterations as f64 / self.fuzz_session.max_iterations as f64 * 100.0).min(100.0)
        } else {
            0.0
        };

        let lines = vec![
            Line::from(vec![
                Span::styled(" State: ", Style::default().fg(Color::White)),
                Span::styled(state_str, Style::default().fg(state_color).add_modifier(Modifier::BOLD)),
                Span::raw("  "),
                Span::styled(format!("Iter: {} ", stats.total_iterations), Style::default().fg(Color::White)),
            ]),
            Line::from(vec![
                Span::styled(" Crashes: ", Style::default().fg(Color::White)),
                Span::styled(format!("{}", stats.total_crashes), Style::default().fg(Color::Red).add_modifier(Modifier::BOLD)),
                Span::styled(" Timeouts: ", Style::default().fg(Color::White)),
                Span::styled(format!("{}", stats.total_timeouts), Style::default().fg(Color::Yellow)),
                Span::styled(" Clean: ", Style::default().fg(Color::White)),
                Span::styled(format!("{}", stats.total_clean), Style::default().fg(Color::Green)),
            ]),
            Line::from(vec![
                Span::styled(" Speed: ", Style::default().fg(Color::White)),
                Span::styled(format!("{:.0} iter/s", stats.iterations_per_sec), Style::default().fg(Color::Cyan)),
                Span::raw("  "),
                Span::styled(format!("Time: {:.1}s", stats.elapsed_secs), Style::default().fg(Color::DarkGray)),
            ]),
            Line::from(vec![
                Span::styled(" Target: ", Style::default().fg(Color::White)),
                Span::styled(target, Style::default().fg(Color::White)),
            ]),
            Line::from(vec![
                Span::styled(" Max: ", Style::default().fg(Color::White)),
                Span::styled(format!("{}", self.fuzz_session.max_iterations), Style::default().fg(Color::White)),
                Span::styled(format!("  Progress: {:.1}%", progress), Style::default().fg(Color::Cyan)),
            ]),
            Line::from(vec![
                Span::styled(" Unique crash types: ", Style::default().fg(Color::White)),
                Span::styled(format!("{}", stats.unique_crash_types), Style::default().fg(Color::Red)),
            ]),
        ];

        let block = Block::default()
            .title(" FUZZ ENGINE ")
            .borders(Borders::ALL)
            .border_style(if self.pane == Pane::Fuzz {
                Style::default().fg(Color::Magenta)
            } else {
                Style::default()
            });

        let paragraph = Paragraph::new(lines).block(block);
        f.render_widget(paragraph, area);

        if progress > 0.0 && self.fuzz_session.max_iterations > 0 {
            let gauge_area = Rect {
                x: area.x + 1,
                y: area.y + area.height - 1,
                width: area.width.saturating_sub(2),
                height: 1,
            };
            let gauge = Gauge::default()
                .gauge_style(Style::default().fg(Color::Magenta).bg(Color::DarkGray))
                .ratio(progress / 100.0);
            f.render_widget(gauge, gauge_area);
        }
    }

    fn draw_crash_list(&mut self, f: &mut Frame, area: Rect) {
        let crashes = &self.fuzz_session.crashes;
        let items: Vec<ListItem> = crashes
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let crash_color = match c.crash_kind {
                    CrashKind::Segfault | CrashKind::AccessViolation => Color::Red,
                    CrashKind::StackOverflow => Color::Magenta,
                    CrashKind::Abort => Color::Yellow,
                    CrashKind::Timeout => Color::DarkGray,
                    CrashKind::UnknownExitCode(_) => Color::White,
                };

                let line = Line::from(vec![
                    Span::styled(
                        format!(" #{:<3} ", i + 1),
                        Style::default().fg(Color::DarkGray),
                    ),
                    Span::styled(
                        format!("{:<8} ", c.crash_kind.as_str()),
                        Style::default().fg(crash_color).add_modifier(Modifier::BOLD),
                    ),
                    Span::styled(
                        format!("{:<12} ", c.strategy),
                        Style::default().fg(Color::Cyan),
                    ),
                    Span::styled(
                        format!("{}", c.mutation_desc),
                        Style::default().fg(Color::White),
                    ),
                ]);

                ListItem::new(line)
            })
            .collect();

        let title = format!(
            " CRASHES [{}] ",
            crashes.len()
        );

        let block = Block::default()
            .title(title)
            .borders(Borders::ALL)
            .border_style(if self.pane == Pane::Fuzz {
                Style::default().fg(Color::Red)
            } else {
                Style::default()
            });

        let list = List::new(items).block(block);
        f.render_stateful_widget(list, area, &mut self.crash_list_state);
    }

    fn draw_help(&self, f: &mut Frame, area: Rect) {
        let help_text = vec![
            Line::from(Span::styled(
                " PROTO-REWERSE - Binary Protocol Reverse Engineering Tool",
                Style::default().fg(Color::Cyan).add_modifier(Modifier::BOLD),
            )),
            Line::raw(""),
            Line::from(Span::styled(" Navigation", Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD))),
            Line::raw("  Tab         Switch Hex/Tree/Fuzz pane"),
            Line::raw("  n/p or Up/Dn  Scroll down/up"),
            Line::raw("  PgDn/PgUp   Fast scroll"),
            Line::raw("  [/]         Previous/Next packet"),
            Line::raw("  ?           Toggle this help"),
            Line::raw("  q           Quit (stop fuzz first if running)"),
            Line::raw(""),
            Line::from(Span::styled(" Field Annotation", Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD))),
            Line::raw("  a           Annotate field name"),
            Line::raw("  t           Set field type"),
            Line::raw("  e           Set endianness (be/le)"),
            Line::raw("  d           Set description"),
            Line::raw("  c           Clear annotation"),
            Line::raw(""),
            Line::from(Span::styled(" Analysis & Export", Style::default().fg(Color::Yellow).add_modifier(Modifier::BOLD))),
            Line::raw("  r           Re-analyze current packet"),
            Line::raw("  g           Fill gaps between boundaries"),
            Line::raw("  w           Set protocol name"),
            Line::raw("  x           Set dissector port"),
            Line::raw("  s           Save Wireshark Lua dissector"),
            Line::raw(""),
            Line::from(Span::styled(" Fuzz Engine (Fuzz pane)", Style::default().fg(Color::Magenta).add_modifier(Modifier::BOLD))),
            Line::raw("  f           Switch to Fuzz pane"),
            Line::raw("  F1          Start fuzzing"),
            Line::raw("  F2          Pause fuzzing"),
            Line::raw("  F3          Stop fuzzing"),
            Line::raw("  o           Set target binary path"),
            Line::raw("  m           Set max iterations"),
            Line::raw("  z           Set RNG seed"),
            Line::raw("  v           Export fuzz report"),
        ];

        let block = Block::default()
            .title(" HELP (? to close) ")
            .borders(Borders::ALL)
            .border_style(Style::default().fg(Color::Yellow));

        let paragraph = Paragraph::new(help_text)
            .block(block)
            .wrap(Wrap { trim: false });
        f.render_widget(paragraph, area);
    }

    fn draw_status(&self, f: &mut Frame, area: Rect) {
        let mode_str = match self.input_mode {
            InputMode::Normal => "NORMAL".to_string(),
            InputMode::EditName => format!("EDIT NAME: {}", self.edit_buffer),
            InputMode::EditType => format!("EDIT TYPE: {}", self.edit_buffer),
            InputMode::EditEndianness => format!("EDIT ENDIAN: {} (be/le)", self.edit_buffer),
            InputMode::EditDescription => format!("EDIT DESC: {}", self.edit_buffer),
            InputMode::EditProtocolName => format!("PROTO: {}", self.edit_buffer),
            InputMode::EditPort => format!("PORT: {}", self.edit_buffer),
            InputMode::EditTargetPath => format!("TARGET: {}", self.edit_buffer),
            InputMode::EditTargetArgs => format!("ARGS: {}", self.edit_buffer),
            InputMode::EditFuzzSeed => format!("SEED: {}", self.edit_buffer),
            InputMode::EditFuzzMaxIter => format!("MAX_ITER: {}", self.edit_buffer),
        };

        let mode_color = match self.input_mode {
            InputMode::Normal => Color::Green,
            _ => Color::Yellow,
        };

        let fuzz_indicator = if self.fuzz_session.state == FuzzState::Running {
            " [FUZZING]"
        } else if self.fuzz_session.state == FuzzState::Paused {
            " [PAUSED]"
        } else {
            ""
        };

        let line = Line::from(vec![
            Span::styled(
                format!(" {} ", mode_str),
                Style::default().fg(Color::Black).bg(mode_color).add_modifier(Modifier::BOLD),
            ),
            Span::styled(
                fuzz_indicator,
                Style::default().fg(Color::Magenta).add_modifier(Modifier::BOLD),
            ),
            Span::styled(
                format!(" {}", if self.status_msg.is_empty() { "?=help f=fuzz".to_string() } else { self.status_msg.clone() }),
                Style::default().fg(Color::White),
            ),
        ]);

        let block = Block::default()
            .title(format!(" {} | {} ", self.protocol_name, self.dissector_port))
            .borders(Borders::ALL)
            .border_style(Style::default().fg(Color::DarkGray));

        let paragraph = Paragraph::new(line).block(block);
        f.render_widget(paragraph, area);
    }
}

fn boundary_color(idx: usize) -> Color {
    let colors = [
        Color::Red,
        Color::Green,
        Color::Blue,
        Color::Magenta,
        Color::Cyan,
        Color::Yellow,
        Color::Rgb(255, 128, 0),
        Color::Rgb(128, 255, 0),
        Color::Rgb(0, 128, 255),
        Color::Rgb(255, 0, 128),
    ];
    colors[idx % colors.len()]
}
