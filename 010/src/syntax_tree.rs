use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum FieldType {
    Unknown,
    Magic,
    Length,
    TypeId,
    Flags,
    Checksum,
    Sequence,
    Payload,
    Padding,
    Address,
    Timestamp,
    Custom(String),
}

impl FieldType {
    pub fn as_str(&self) -> &str {
        match self {
            FieldType::Unknown => "unknown",
            FieldType::Magic => "magic",
            FieldType::Length => "length",
            FieldType::TypeId => "type_id",
            FieldType::Flags => "flags",
            FieldType::Checksum => "checksum",
            FieldType::Sequence => "sequence",
            FieldType::Payload => "payload",
            FieldType::Padding => "padding",
            FieldType::Address => "address",
            FieldType::Timestamp => "timestamp",
            FieldType::Custom(s) => s.as_str(),
        }
    }

    pub fn all_variants() -> Vec<&'static str> {
        vec![
            "unknown", "magic", "length", "type_id", "flags", "checksum",
            "sequence", "payload", "padding", "address", "timestamp",
        ]
    }

    pub fn from_str(s: &str) -> Self {
        match s {
            "magic" => FieldType::Magic,
            "length" => FieldType::Length,
            "type_id" => FieldType::TypeId,
            "flags" => FieldType::Flags,
            "checksum" => FieldType::Checksum,
            "sequence" => FieldType::Sequence,
            "payload" => FieldType::Payload,
            "padding" => FieldType::Padding,
            "address" => FieldType::Address,
            "timestamp" => FieldType::Timestamp,
            other => FieldType::Custom(other.to_string()),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum Endianness {
    Big,
    Little,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FieldAnnotation {
    pub name: String,
    pub field_type: FieldType,
    pub endianness: Endianness,
    pub description: String,
}

impl Default for FieldAnnotation {
    fn default() -> Self {
        Self {
            name: String::new(),
            field_type: FieldType::Unknown,
            endianness: Endianness::Big,
            description: String::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FuzzHint {
    pub fuzzable: bool,
    pub weight: f64,
    pub mutation_types: Vec<String>,
}

impl Default for FuzzHint {
    fn default() -> Self {
        Self {
            fuzzable: true,
            weight: 1.0,
            mutation_types: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FieldBoundary {
    pub start: usize,
    pub end: usize,
    pub label: String,
    pub entropy: f64,
    pub auto_detected: bool,
    pub fuzz_hint: FuzzHint,
    pub detected_endianness: Option<Endianness>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProtocolTree {
    pub total_len: usize,
    pub boundaries: Vec<FieldBoundary>,
    pub annotations: std::collections::HashMap<usize, FieldAnnotation>,
}

impl ProtocolTree {
    pub fn new(total_len: usize) -> Self {
        Self {
            total_len,
            boundaries: Vec::new(),
            annotations: std::collections::HashMap::new(),
        }
    }

    pub fn add_boundary(&mut self, boundary: FieldBoundary) {
        if boundary.start >= boundary.end || boundary.end > self.total_len {
            return;
        }
        let dominated = self.boundaries.iter().any(|b| {
            b.start <= boundary.start && b.end >= boundary.end
                && (b.start < boundary.start || b.end > boundary.end)
        });
        if dominated {
            return;
        }
        let contains_existing = self.boundaries.iter().any(|b| {
            boundary.start <= b.start && boundary.end >= b.end
                && (boundary.start < b.start || boundary.end > b.end)
        });
        if contains_existing {
            return;
        }
        let exact_dup = self.boundaries.iter().any(|b| {
            b.start == boundary.start && b.end == boundary.end
        });
        if exact_dup {
            return;
        }
        let overlaps = self.boundaries.iter().any(|b| {
            let overlap_start = std::cmp::max(b.start, boundary.start);
            let overlap_end = std::cmp::min(b.end, boundary.end);
            overlap_start < overlap_end
                && !(b.start <= boundary.start && b.end >= boundary.end)
                && !(boundary.start <= b.start && boundary.end >= b.end)
        });
        if overlaps {
            return;
        }
        self.boundaries.push(boundary);
        self.boundaries.sort_by_key(|b| b.start);
    }

    pub fn annotate(&mut self, start: usize, annotation: FieldAnnotation) {
        self.annotations.insert(start, annotation);
    }

    pub fn remove_annotation(&mut self, start: usize) {
        self.annotations.remove(&start);
    }

    pub fn get_annotation(&self, start: usize) -> Option<&FieldAnnotation> {
        self.annotations.get(&start)
    }

    pub fn to_text(&self) -> String {
        let mut lines = Vec::new();
        lines.push(format!("Protocol Syntax Tree ({} bytes)", self.total_len));
        lines.push("─".repeat(60));

        if self.boundaries.is_empty() {
            lines.push("  No boundaries detected.".to_string());
            return lines.join("\n");
        }

        for b in &self.boundaries {
            let ann = self.annotations.get(&b.start);
            let name = ann
                .as_ref()
                .map(|a| a.name.as_str())
                .unwrap_or("unnamed");
            let ftype = ann
                .as_ref()
                .map(|a| a.field_type.as_str())
                .unwrap_or(&b.label);
            let marker = if b.auto_detected { "AUTO" } else { "USER" };
            let endian_marker = match &b.detected_endianness {
                Some(Endianness::Big) => "[BE]",
                Some(Endianness::Little) => "[LE]",
                None => "[--]",
            };

            lines.push(format!(
                "  [{:>4}:{:<4}] {:<12} type={:<10} entropy={:.2} {} [{}]",
                b.start, b.end, name, ftype, b.entropy, endian_marker, marker
            ));
        }

        lines.join("\n")
    }

    pub fn fill_gaps(&mut self) {
        if self.boundaries.is_empty() {
            return;
        }

        let mut filled = Vec::new();
        let mut cursor = 0;

        for b in &self.boundaries {
            if b.start > cursor {
                filled.push(FieldBoundary {
                    start: cursor,
                    end: b.start,
                    label: "gap".to_string(),
                    entropy: 0.0,
                    auto_detected: true,
                    fuzz_hint: FuzzHint::default(),
                    detected_endianness: None,
                });
            }
            filled.push(b.clone());
            cursor = b.end;
        }

        if cursor < self.total_len {
            filled.push(FieldBoundary {
                start: cursor,
                end: self.total_len,
                label: "gap".to_string(),
                entropy: 0.0,
                auto_detected: true,
                fuzz_hint: FuzzHint::default(),
                detected_endianness: None,
            });
        }

        self.boundaries = filled;
    }
}
