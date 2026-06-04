use crate::syntax_tree::{Endianness, FieldBoundary, FuzzHint, ProtocolTree};

const WINDOW_SIZE: usize = 4;
const ENTROPY_THRESHOLD_HIGH: f64 = 0.85;
const ENTROPY_THRESHOLD_LOW: f64 = 0.3;

#[derive(Clone, Debug)]
pub struct TlvElement {
    pub tag_start: usize,
    pub tag_end: usize,
    pub length_start: usize,
    pub length_end: usize,
    pub value_start: usize,
    pub value_end: usize,
    pub length_value: u64,
    pub endianness: Endianness,
    pub tag_value: u64,
}

pub fn read_uint_be(data: &[u8], len: usize) -> u64 {
    let mut val: u64 = 0;
    for &b in &data[..len.min(data.len())] {
        val = (val << 8) | b as u64;
    }
    val
}

pub fn read_uint_le(data: &[u8], len: usize) -> u64 {
    let mut val: u64 = 0;
    for (i, &b) in data.iter().take(len.min(data.len())).enumerate() {
        val |= (b as u64) << (i * 8);
    }
    val
}

pub fn shannon_entropy(data: &[u8]) -> f64 {
    if data.is_empty() {
        return 0.0;
    }
    let len = data.len() as f64;
    let mut freq = [0usize; 256];
    for &b in data {
        freq[b as usize] += 1;
    }
    let mut entropy = 0.0;
    for &count in &freq {
        if count > 0 {
            let p = count as f64 / len;
            entropy -= p * p.log2();
        }
    }
    entropy
}

pub fn byte_distribution_uniformity(data: &[u8]) -> f64 {
    if data.is_empty() {
        return 0.0;
    }
    let len = data.len() as f64;
    let mut freq = [0usize; 256];
    for &b in data {
        freq[b as usize] += 1;
    }
    let expected = len / 256.0;
    let mut chi_sq = 0.0;
    for &count in &freq {
        let diff = count as f64 - expected;
        chi_sq += diff * diff;
    }
    chi_sq /= expected;
    1.0 / (1.0 + chi_sq / len)
}

fn detect_repeat_patterns(data: &[u8], min_len: usize, max_len: usize) -> Vec<(usize, usize, usize)> {
    let mut results = Vec::new();
    let data_len = data.len();
    if data_len < min_len * 2 {
        return results;
    }

    for pat_len in min_len..=max_len.min(data_len / 2) {
        let mut seen: std::collections::HashMap<&[u8], Vec<usize>, _> =
            std::collections::HashMap::new();

        for offset in 0..=(data_len - pat_len) {
            let pattern = &data[offset..offset + pat_len];
            seen.entry(pattern).or_default().push(offset);
        }

        for (pattern, offsets) in &seen {
            if offsets.len() >= 2 && *pattern != &[0u8; 1] && pattern.iter().any(|&b| b != pattern[0]) {
                let first = offsets[0];
                let last = offsets[offsets.len() - 1];
                results.push((first, last + pat_len, pat_len));
            }
        }
    }

    results.sort_by_key(|r| r.2);
    results.dedup_by(|a, b| a.0 == b.0 && a.1 == b.1);
    results
}

fn sliding_entropy(data: &[u8], window: usize) -> Vec<f64> {
    if data.len() < window {
        return vec![shannon_entropy(data)];
    }
    let mut result = Vec::with_capacity(data.len() - window + 1);
    for i in 0..=(data.len() - window) {
        result.push(shannon_entropy(&data[i..i + window]));
    }
    result
}

fn detect_entropy_boundaries(data: &[u8]) -> Vec<usize> {
    let entropies = sliding_entropy(data, WINDOW_SIZE);
    let mut boundaries = vec![0];

    if entropies.is_empty() {
        return boundaries;
    }

    let mut prev_high = entropies[0] > ENTROPY_THRESHOLD_HIGH;

    for (i, &e) in entropies.iter().enumerate() {
        let cur_high = e > ENTROPY_THRESHOLD_HIGH;
        if cur_high != prev_high {
            boundaries.push(i + WINDOW_SIZE / 2);
        }
        prev_high = cur_high;
    }

    boundaries.push(data.len());
    boundaries.sort();
    boundaries.dedup();
    boundaries
}

fn detect_constant_regions(data: &[u8]) -> Vec<(usize, usize)> {
    let mut regions = Vec::new();
    if data.is_empty() {
        return regions;
    }

    let mut start = 0;
    let mut val = data[0];

    for (i, &b) in data.iter().enumerate().skip(1) {
        if b != val {
            if i - start >= 2 {
                regions.push((start, i));
            }
            start = i;
            val = b;
        }
    }

    if data.len() - start >= 2 {
        regions.push((start, data.len()));
    }

    regions
}

fn detect_length_fields(data: &[u8], max_field_len: usize) -> Vec<(usize, usize, f64, Endianness, u64)> {
    let mut candidates = Vec::new();
    let data_len = data.len();

    for field_len in 1..=max_field_len.min(4) {
        if field_len >= data_len {
            continue;
        }

        for offset in 0..=(field_len.min(data_len) - 1) {
            if offset + field_len > data_len {
                continue;
            }

            let raw_bytes = &data[offset..offset + field_len];
            let val_be = read_uint_be(raw_bytes, field_len);
            let val_le = read_uint_le(raw_bytes, field_len);
            let remaining = (data_len - offset - field_len) as u64;

            let score_be = evaluate_length_value(val_be, remaining);
            let score_le = evaluate_length_value(val_le, remaining);

            if score_be > score_le && score_be > 0.5 {
                candidates.push((offset, field_len, score_be, Endianness::Big, val_be));
            } else if score_le > score_be && score_le > 0.5 {
                candidates.push((offset, field_len, score_le, Endianness::Little, val_le));
            } else if score_be > 0.5 && score_le > 0.5 {
                if val_be > val_le && val_be as f64 / (val_le as f64 + 1.0) > 256.0 {
                    candidates.push((offset, field_len, score_le, Endianness::Little, val_le));
                } else {
                    candidates.push((offset, field_len, score_be, Endianness::Big, val_be));
                }
            }
        }
    }

    candidates.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap());
    candidates
}

fn evaluate_length_value(val: u64, remaining: u64) -> f64 {
    if val == 0 {
        return 0.0;
    }

    if val > remaining {
        return 0.0;
    }

    if remaining == 0 {
        return 0.0;
    }

    let ratio = val as f64 / remaining as f64;

    if val <= remaining && val <= 65536 {
        if ratio > 0.9 {
            return 1.0;
        } else if ratio > 0.5 {
            return 0.9;
        } else if ratio > 0.1 {
            return 0.8;
        } else {
            return 0.7;
        }
    }

    0.0
}

fn detect_tlv_patterns(data: &[u8]) -> Vec<TlvElement> {
    let mut elements = Vec::new();
    let data_len = data.len();

    let tag_sizes = [1, 2, 4];
    let length_sizes = [1, 2, 4];

    let mut best_sets: Vec<(usize, usize, usize, usize, Endianness, Vec<TlvElement>)> = Vec::new();

    for &tag_size in &tag_sizes {
        for &length_size in &length_sizes {
            let header_size = tag_size + length_size;
            if header_size >= data_len {
                continue;
            }

            let mut offset = 0;
            let mut tlvs_in_row = 0;
            let mut last_endianness: Option<Endianness> = None;
            let mut current_set: Vec<TlvElement> = Vec::new();

            while offset + header_size <= data_len {
                let tag_bytes = &data[offset..offset + tag_size];
                let length_bytes = &data[offset + tag_size..offset + header_size];

                let tag_be = read_uint_be(tag_bytes, tag_size);
                let tag_le = read_uint_le(tag_bytes, tag_size);

                let len_be = read_uint_be(length_bytes, length_size);
                let len_le = read_uint_le(length_bytes, length_size);

                let remaining_after = (data_len - offset - header_size) as u64;

                let (length_value, endianness, tag_value) = select_endianness(
                    len_be, len_le, tag_be, tag_le, remaining_after, &mut last_endianness
                );

                if length_value == 0 {
                    offset += 1;
                    tlvs_in_row = 0;
                    current_set.clear();
                    continue;
                }

                let value_end = offset + header_size + length_value as usize;

                if value_end > data_len {
                    offset += 1;
                    tlvs_in_row = 0;
                    current_set.clear();
                    continue;
                }

                let element = TlvElement {
                    tag_start: offset,
                    tag_end: offset + tag_size,
                    length_start: offset + tag_size,
                    length_end: offset + header_size,
                    value_start: offset + header_size,
                    value_end,
                    length_value,
                    endianness: endianness.clone(),
                    tag_value,
                };

                current_set.push(element);
                tlvs_in_row += 1;

                if tlvs_in_row >= 2 {
                    let coverage: usize = current_set.iter().map(|e| e.value_end - e.tag_start).sum();
                    best_sets.push((tlvs_in_row, coverage, tag_size, length_size, endianness, current_set.clone()));
                }

                offset = value_end;
            }
        }
    }

    if !best_sets.is_empty() {
        best_sets.sort_by(|a, b| {
            b.0.cmp(&a.0)
                .then_with(|| b.1.cmp(&a.1))
                .then_with(|| a.2.cmp(&b.2))
                .then_with(|| a.3.cmp(&b.3))
        });

        let selected = &best_sets[0].5;
        for e in selected {
            elements.push(e.clone());
        }
    }

    if elements.is_empty() {
        let mut single_tlvs: Vec<(f64, Endianness, TlvElement)> = Vec::new();
        for &tag_size in &tag_sizes {
            for &length_size in &length_sizes {
                let header_size = tag_size + length_size;
                if header_size >= data_len {
                    continue;
                }

                let mut offset = 0;
                let mut last_endianness: Option<Endianness> = None;

                while offset + header_size <= data_len {
                    let tag_bytes = &data[offset..offset + tag_size];
                    let length_bytes = &data[offset + tag_size..offset + header_size];

                    let tag_be = read_uint_be(tag_bytes, tag_size);
                    let tag_le = read_uint_le(tag_bytes, tag_size);

                    let len_be = read_uint_be(length_bytes, length_size);
                    let len_le = read_uint_le(length_bytes, length_size);

                    let remaining_after = (data_len - offset - header_size) as u64;

                    let (length_value, endianness, tag_value) = select_endianness(
                        len_be, len_le, tag_be, tag_le, remaining_after, &mut last_endianness
                    );

                    if length_value == 0 || length_value > remaining_after {
                        offset += 1;
                        continue;
                    }

                    let value_end = offset + header_size + length_value as usize;

                    if value_end > data_len {
                        offset += 1;
                        continue;
                    }

                    let element = TlvElement {
                        tag_start: offset,
                        tag_end: offset + tag_size,
                        length_start: offset + tag_size,
                        length_end: offset + header_size,
                        value_start: offset + header_size,
                        value_end,
                        length_value,
                        endianness,
                        tag_value,
                    };

                    let score = evaluate_length_value(length_value, remaining_after);
                    single_tlvs.push((score, element.endianness.clone(), element));
                    offset = value_end;
                }
            }
        }

        single_tlvs.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        let mut used_offsets = std::collections::HashSet::new();
        for (_, _, element) in single_tlvs {
            if !used_offsets.contains(&element.tag_start) {
                used_offsets.insert(element.tag_start);
                elements.push(element);
            }
        }
    }

    elements.dedup_by(|a, b| {
        a.tag_start == b.tag_start && a.length_start == b.length_start && a.value_start == b.value_start
    });

    elements.sort_by_key(|e| e.tag_start);
    elements
}

fn select_endianness(
    len_be: u64,
    len_le: u64,
    tag_be: u64,
    tag_le: u64,
    remaining: u64,
    last_endianness: &mut Option<Endianness>,
) -> (u64, Endianness, u64) {
    let score_be = evaluate_length_value(len_be, remaining);
    let score_le = evaluate_length_value(len_le, remaining);

    if let Some(ref last) = last_endianness {
        match last {
            Endianness::Big => {
                if score_be >= score_le * 0.5 {
                    return (len_be, Endianness::Big, tag_be);
                }
            }
            Endianness::Little => {
                if score_le >= score_be * 0.5 {
                    return (len_le, Endianness::Little, tag_le);
                }
            }
        }
    }

    if score_be > score_le && score_be > 0.3 {
        *last_endianness = Some(Endianness::Big);
        (len_be, Endianness::Big, tag_be)
    } else if score_le > score_be && score_le > 0.3 {
        *last_endianness = Some(Endianness::Little);
        (len_le, Endianness::Little, tag_le)
    } else if score_be > 0.3 && score_le > 0.3 {
        let be_looks_like_length = len_be < remaining && len_be > 0 && len_be < 65536;
        let le_looks_like_length = len_le < remaining && len_le > 0 && len_le < 65536;

        if be_looks_like_length && !le_looks_like_length {
            *last_endianness = Some(Endianness::Big);
            (len_be, Endianness::Big, tag_be)
        } else if le_looks_like_length && !be_looks_like_length {
            *last_endianness = Some(Endianness::Little);
            (len_le, Endianness::Little, tag_le)
        } else {
            if len_be > len_le && len_be as f64 / (len_le as f64 + 1.0) > 256.0 {
                *last_endianness = Some(Endianness::Little);
                (len_le, Endianness::Little, tag_le)
            } else if len_le > len_be && len_le as f64 / (len_be as f64 + 1.0) > 256.0 {
                *last_endianness = Some(Endianness::Big);
                (len_be, Endianness::Big, tag_be)
            } else {
                *last_endianness = Some(Endianness::Big);
                (len_be, Endianness::Big, tag_be)
            }
        }
    } else {
        (0, Endianness::Big, 0)
    }
}

fn classify_region(data: &[u8]) -> &'static str {
    if data.is_empty() {
        return "empty";
    }

    let entropy = shannon_entropy(data);
    let uniformity = byte_distribution_uniformity(data);

    if data.iter().all(|&b| b == data[0]) {
        return "padding";
    }

    if entropy < ENTROPY_THRESHOLD_LOW {
        if data.len() <= 4 && data.iter().all(|&b| b < 0x10) {
            return "length";
        }
        if data.len() == 1 || data.len() == 2 {
            return "type_id";
        }
        return "constant";
    }

    if entropy > ENTROPY_THRESHOLD_HIGH {
        return "payload";
    }

    if uniformity > 0.7 {
        return "data";
    }

    if data.len() <= 4 {
        return "field";
    }

    "mixed"
}

fn auto_annotate_tlv(tree: &mut ProtocolTree, tlv: &TlvElement) {
    use crate::syntax_tree::{FieldAnnotation, FieldType};

    let endian_str = match tlv.endianness {
        Endianness::Big => "BE",
        Endianness::Little => "LE",
    };

    let tag_ann = FieldAnnotation {
        name: format!("tag_{}", tlv.tag_value),
        field_type: FieldType::TypeId,
        endianness: tlv.endianness.clone(),
        description: format!("TLV tag field, value={}", tlv.tag_value),
    };
    tree.annotate(tlv.tag_start, tag_ann);

    let length_ann = FieldAnnotation {
        name: "length".to_string(),
        field_type: FieldType::Length,
        endianness: tlv.endianness.clone(),
        description: format!(
            "TLV length field ({}), value={}, describes {} bytes of data",
            endian_str, tlv.length_value, tlv.length_value
        ),
    };
    tree.annotate(tlv.length_start, length_ann);

    let value_ann = FieldAnnotation {
        name: format!("value_tag_{}", tlv.tag_value),
        field_type: FieldType::Payload,
        endianness: tlv.endianness.clone(),
        description: format!("TLV value data for tag {}", tlv.tag_value),
    };
    tree.annotate(tlv.value_start, value_ann);
}

pub fn analyze(data: &[u8]) -> ProtocolTree {
    let mut tree = ProtocolTree::new(data.len());

    let tlv_elements = detect_tlv_patterns(data);
    for tlv in &tlv_elements {
        let endian_str = match tlv.endianness {
            Endianness::Big => "BE",
            Endianness::Little => "LE",
        };

        if tlv.tag_start < tlv.tag_end {
            let tag_entropy = shannon_entropy(&data[tlv.tag_start..tlv.tag_end]);
            tree.add_boundary(FieldBoundary {
                start: tlv.tag_start,
                end: tlv.tag_end,
                label: format!("tlv_tag({},{})", tlv.tag_value, endian_str),
                entropy: tag_entropy,
                auto_detected: true,
                fuzz_hint: FuzzHint::default(),
                detected_endianness: Some(tlv.endianness.clone()),
            });
        }

        if tlv.length_start < tlv.length_end {
            let len_entropy = shannon_entropy(&data[tlv.length_start..tlv.length_end]);
            tree.add_boundary(FieldBoundary {
                start: tlv.length_start,
                end: tlv.length_end,
                label: format!("tlv_len({},{})", tlv.length_value, endian_str),
                entropy: len_entropy,
                auto_detected: true,
                fuzz_hint: FuzzHint::default(),
                detected_endianness: Some(tlv.endianness.clone()),
            });
        }

        if tlv.value_start < tlv.value_end {
            let val_entropy = shannon_entropy(&data[tlv.value_start..tlv.value_end]);
            tree.add_boundary(FieldBoundary {
                start: tlv.value_start,
                end: tlv.value_end,
                label: format!("tlv_value(tag={})", tlv.tag_value),
                entropy: val_entropy,
                auto_detected: true,
                fuzz_hint: FuzzHint::default(),
                detected_endianness: None,
            });
        }

        auto_annotate_tlv(&mut tree, tlv);
    }

    let entropy_boundaries = detect_entropy_boundaries(data);
    if entropy_boundaries.len() > 2 {
        for i in 0..entropy_boundaries.len() - 1 {
            let start = entropy_boundaries[i];
            let end = entropy_boundaries[i + 1];
            if start < end && end <= data.len() {
                let region_data = &data[start..end];
                let region_type = classify_region(region_data);
                let entropy = shannon_entropy(region_data);
                tree.add_boundary(FieldBoundary {
                    start,
                    end,
                    label: region_type.to_string(),
                    entropy,
                    auto_detected: true,
                    fuzz_hint: FuzzHint::default(),
                    detected_endianness: None,
                });
            }
        }
    }

    let constant_regions = detect_constant_regions(data);
    for (start, end) in &constant_regions {
        let entropy = shannon_entropy(&data[*start..*end]);
        let existing = tree.boundaries.iter().any(|b| {
            b.start <= *start && b.end >= *end
        });
        if !existing {
            tree.add_boundary(FieldBoundary {
                start: *start,
                end: *end,
                label: "constant".to_string(),
                entropy,
                auto_detected: true,
                fuzz_hint: FuzzHint::default(),
                detected_endianness: None,
            });
        }
    }

    let max_pat_len = data.len().min(16);
    let repeats = detect_repeat_patterns(data, 2, max_pat_len);
    for (start, end, pat_len) in &repeats {
        let entropy = shannon_entropy(&data[*start..*end]);
        tree.add_boundary(FieldBoundary {
            start: *start,
            end: *end,
            label: format!("repeat(len={})", pat_len),
            entropy,
            auto_detected: true,
            fuzz_hint: FuzzHint::default(),
            detected_endianness: None,
        });
    }

    let length_candidates = detect_length_fields(data, 4);
    for (offset, field_len, score, endianness, value) in &length_candidates {
        if *score > 0.5 {
            let entropy = shannon_entropy(&data[*offset..*offset + *field_len]);
            let endian_str = match endianness {
                Endianness::Big => "BE",
                Endianness::Little => "LE",
            };

            let dominated = tree.boundaries.iter().any(|b| {
                b.start <= *offset && b.end >= *offset + *field_len
                    && (b.start < *offset || b.end > *offset + *field_len)
            });

            if !dominated {
                tree.add_boundary(FieldBoundary {
                    start: *offset,
                    end: *offset + *field_len,
                    label: format!("length(val={},{},conf={:.2})", value, endian_str, score),
                    entropy,
                    auto_detected: true,
                    fuzz_hint: FuzzHint::default(),
                    detected_endianness: Some(endianness.clone()),
                });
            }
        }
    }

    tree
}
