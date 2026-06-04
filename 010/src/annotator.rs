use crate::syntax_tree::{Endianness, FieldAnnotation, FieldType, ProtocolTree};
use crate::analyzer::{read_uint_be, read_uint_le};

pub fn apply_annotation(
    tree: &mut ProtocolTree,
    start: usize,
    name: &str,
    field_type: &str,
    endianness: &str,
    description: &str,
) {
    let ft = FieldType::from_str(field_type);
    let end = match endianness {
        "little" | "le" => Endianness::Little,
        _ => Endianness::Big,
    };

    let annotation = FieldAnnotation {
        name: name.to_string(),
        field_type: ft,
        endianness: end,
        description: description.to_string(),
    };

    tree.annotate(start, annotation);
}

pub fn list_field_types() -> Vec<&'static str> {
    FieldType::all_variants()
}

pub fn guess_field_type(data: &[u8], total_len: usize, offset: usize, field_len: usize) -> &'static str {
    if field_len == 0 || offset + field_len > data.len() {
        return "unknown";
    }

    let field_data = &data[offset..offset + field_len];

    if is_magic(field_data) {
        return "magic";
    }

    if field_len <= 4 && field_len >= 1 {
        let remaining = total_len.saturating_sub(offset + field_len) as u64;
        let val_be = read_uint_be(field_data, field_len);
        let val_le = read_uint_le(field_data, field_len);

        if (val_be > 0 && (val_be as usize) == remaining as usize) || 
           (val_le > 0 && (val_le as usize) == remaining as usize) {
            return "length";
        }
    }

    if field_len <= 2 && field_data.iter().any(|&b| b != 0) {
        return "type_id";
    }

    if field_len == 1 && field_data[0] <= 0x0f {
        return "flags";
    }

    if field_len >= 2 && is_likely_checksum(field_data) {
        return "checksum";
    }

    if field_len == 1 || field_len == 2 {
        let val = read_uint_be(field_data, field_len);
        if val < 256 {
            return "sequence";
        }
    }

    "unknown"
}

fn is_magic(data: &[u8]) -> bool {
    if data.len() < 2 {
        return false;
    }
    let common_magics: &[&[u8]] = &[
        b"HTTP", b"GET ", b"POST", b"RIFF", b"PK\x03\x04",
        b"\x7fELF", b"\x89PNG", b"MZ", b"\xfe\xff", b"\xff\xfe",
        b"\x00\x00\x00", b"BM", b"GIF8",
    ];
    common_magics.iter().any(|m| data.len() >= m.len() && &data[..m.len()] == *m)
}

fn is_likely_checksum(data: &[u8]) -> bool {
    if data.len() < 2 {
        return false;
    }
    let entropy = crate::analyzer::shannon_entropy(data);
    entropy > 3.0
}

pub fn guess_endianness(data: &[u8], field_len: usize, total_len: usize, offset: usize) -> (Endianness, u64) {
    if field_len == 0 || field_len > 4 {
        return (Endianness::Big, 0);
    }
    if offset + field_len > data.len() {
        return (Endianness::Big, 0);
    }

    let field_data = &data[offset..offset + field_len];
    let val_be = read_uint_be(field_data, field_len);
    let val_le = read_uint_le(field_data, field_len);
    let remaining = (total_len - offset - field_len) as u64;

    let score_be = evaluate_length(val_be, remaining);
    let score_le = evaluate_length(val_le, remaining);

    if score_be > score_le {
        (Endianness::Big, val_be)
    } else if score_le > score_be {
        (Endianness::Little, val_le)
    } else {
        if val_be > val_le && val_be > 256 {
            (Endianness::Little, val_le)
        } else {
            (Endianness::Big, val_be)
        }
    }
}

fn evaluate_length(val: u64, remaining: u64) -> f64 {
    if val == 0 {
        return 0.0;
    }
    if val == remaining {
        return 1.0;
    }
    if val < remaining {
        val as f64 / remaining as f64
    } else {
        0.0
    }
}

