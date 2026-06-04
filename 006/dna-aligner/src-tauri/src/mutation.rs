use serde::{Deserialize, Serialize};
use crate::alignment::AlignmentResult;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MutationSite {
    pub position: usize,
    pub ref_base: char,
    pub alt_base: char,
    pub mutation_type: String,
    pub context: String,
    pub quality: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MutationTrackResult {
    pub query_id: String,
    pub target_id: String,
    pub mutations: Vec<MutationSite>,
    pub mutation_count: usize,
    pub mutation_rate: f64,
    pub alignment_length: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineMutation {
    pub sample_id: String,
    pub timestamp: String,
    pub mutations: Vec<MutationSite>,
    pub cumulative_count: usize,
    pub mutation_rate: f64,
}

#[tauri::command]
pub fn detect_mutations(alignment: AlignmentResult) -> Result<MutationTrackResult, String> {
    let q: Vec<char> = alignment.query_alignment.chars().collect();
    let t: Vec<char> = alignment.target_alignment.chars().collect();

    if q.len() != t.len() {
        return Err("比对序列长度不一致".to_string());
    }

    let mut mutations = Vec::new();
    let mut query_pos = alignment.query_start;
    let mut target_pos = alignment.target_start;

    for i in 0..q.len() {
        let qb = q[i];
        let tb = t[i];

        if qb == '-' && tb != '-' {
            mutations.push(MutationSite {
                position: target_pos,
                ref_base: tb,
                alt_base: '-',
                mutation_type: "deletion".to_string(),
                context: get_context(&alignment.target_alignment, i, 3),
                quality: None,
            });
            target_pos += 1;
        } else if tb == '-' && qb != '-' {
            mutations.push(MutationSite {
                position: query_pos,
                ref_base: '-',
                alt_base: qb,
                mutation_type: "insertion".to_string(),
                context: get_context(&alignment.query_alignment, i, 3),
                quality: None,
            });
            query_pos += 1;
        } else if qb != tb {
            mutations.push(MutationSite {
                position: query_pos,
                ref_base: tb,
                alt_base: qb,
                mutation_type: classify_substitution(tb, qb),
                context: get_context(&alignment.target_alignment, i, 3),
                quality: None,
            });
            query_pos += 1;
            target_pos += 1;
        } else {
            query_pos += 1;
            target_pos += 1;
        }
    }

    let alignment_len = q.iter().filter(|c| **c != '-').count();
    let rate = if alignment_len > 0 {
        mutations.len() as f64 / alignment_len as f64 * 100.0
    } else {
        0.0
    };

    Ok(MutationTrackResult {
        query_id: alignment.query_id,
        target_id: alignment.target_id,
        mutation_count: mutations.len(),
        mutation_rate: rate,
        alignment_length: alignment_len,
        mutations,
    })
}

#[tauri::command]
pub fn track_mutations_over_time(
    alignments: Vec<AlignmentResult>,
    timestamps: Vec<String>,
) -> Result<Vec<TimelineMutation>, String> {
    if alignments.len() != timestamps.len() {
        return Err("比对结果与时间戳数量不匹配".to_string());
    }

    let mut timeline = Vec::new();
    let mut cumulative = 0usize;

    let mut sorted: Vec<_> = alignments.into_iter().zip(timestamps.into_iter()).collect();
    sorted.sort_by(|a, b| a.1.cmp(&b.1));

    for (alignment, timestamp) in sorted {
        let mutation_result = detect_mutations(alignment.clone())?;
        cumulative += mutation_result.mutation_count;

        timeline.push(TimelineMutation {
            sample_id: alignment.query_id,
            timestamp,
            mutations: mutation_result.mutations,
            cumulative_count: cumulative,
            mutation_rate: mutation_result.mutation_rate,
        });
    }

    Ok(timeline)
}

fn classify_substitution(ref_base: char, alt_base: char) -> String {
    match (ref_base, alt_base) {
        ('A', 'G') | ('G', 'A') => "transition".to_string(),
        ('C', 'T') | ('T', 'C') => "transition".to_string(),
        ('A', 'C') | ('C', 'A') => "transversion".to_string(),
        ('A', 'T') | ('T', 'A') => "transversion".to_string(),
        ('G', 'C') | ('C', 'G') => "transversion".to_string(),
        ('G', 'T') | ('T', 'G') => "transversion".to_string(),
        _ => "substitution".to_string(),
    }
}

fn get_context(alignment: &str, pos: usize, radius: usize) -> String {
    let chars: Vec<char> = alignment.chars().collect();
    let start = pos.saturating_sub(radius);
    let end = (pos + radius + 1).min(chars.len());
    chars[start..end].iter().collect()
}
