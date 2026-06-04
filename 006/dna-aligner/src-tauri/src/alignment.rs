use serde::{Deserialize, Serialize};
use crate::fasta::SequenceRecord;

const BAND_WIDTH: usize = 256;
const HEATMAP_MAX_DIM: usize = 500;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignmentResult {
    pub query_id: String,
    pub target_id: String,
    pub score: i32,
    pub query_alignment: String,
    pub target_alignment: String,
    pub alignment_string: String,
    pub identity: f64,
    pub matrix_heatmap: Vec<Vec<i32>>,
    pub query_start: usize,
    pub query_end: usize,
    pub target_start: usize,
    pub target_end: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiAlignmentResult {
    pub pairwise_results: Vec<AlignmentResult>,
    pub consensus: String,
    pub distance_matrix: Vec<Vec<f64>>,
    pub sequence_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlignParams {
    pub match_score: i32,
    pub mismatch_score: i32,
    pub gap_open: i32,
    pub gap_extend: i32,
}

impl Default for AlignParams {
    fn default() -> Self {
        Self {
            match_score: 2,
            mismatch_score: -1,
            gap_open: -3,
            gap_extend: -1,
        }
    }
}

#[derive(Debug, Clone)]
struct MatrixCell {
    score: i32,
    direction: u8,
}

const DIR_NONE: u8 = 0;
const DIR_DIAG: u8 = 1;
const DIR_UP: u8 = 2;
const DIR_LEFT: u8 = 3;

fn choose_cell(diag: i32, up: i32, left: i32) -> (i32, u8) {
    if diag >= up && diag >= left && diag > 0 {
        (diag, DIR_DIAG)
    } else if up >= left && up > 0 {
        (up, DIR_UP)
    } else if left > 0 {
        (left, DIR_LEFT)
    } else {
        (0, DIR_NONE)
    }
}

fn build_sw_matrix(q_seq: &[u8], t_seq: &[u8], params: &AlignParams) -> (Vec<Vec<MatrixCell>>, i32, usize, usize) {
    let m = q_seq.len();
    let n = t_seq.len();
    let use_band = m > BAND_WIDTH || n > BAND_WIDTH;
    let half_band = if use_band { BAND_WIDTH / 2 } else { n.max(m) };

    let mut matrix: Vec<Vec<MatrixCell>> = vec![
        vec![MatrixCell { score: 0, direction: 0 }; n + 1];
        m + 1
    ];

    let mut max_score = 0i32;
    let mut max_i = 0usize;
    let mut max_j = 0usize;

    for i in 1..=m {
        let j_start = if use_band {
            let diag = if n >= m {
                (i as i64 * n as i64 / m as i64) as usize
            } else {
                i
            };
            diag.saturating_sub(half_band).max(1)
        } else {
            1
        };
        let j_end = if use_band {
            let diag = if n >= m {
                (i as i64 * n as i64 / m as i64) as usize
            } else {
                i
            };
            (diag + half_band + 1).min(n)
        } else {
            n
        };

        for j in j_start..=j_end {
            let match_val = if q_seq[i - 1] == t_seq[j - 1] {
                params.match_score
            } else {
                params.mismatch_score
            };

            let diag = matrix[i - 1][j - 1].score + match_val;
            let up = matrix[i - 1][j].score + params.gap_open + params.gap_extend;
            let left = matrix[i][j - 1].score + params.gap_open + params.gap_extend;

            let (score, direction) = choose_cell(diag, up, left);
            matrix[i][j] = MatrixCell { score, direction };

            if score > max_score {
                max_score = score;
                max_i = i;
                max_j = j;
            }
        }
    }

    (matrix, max_score, max_i, max_j)
}

fn traceback(
    matrix: &[Vec<MatrixCell>],
    q_seq: &[u8],
    t_seq: &[u8],
    mut i: usize,
    mut j: usize,
) -> (String, String, String, usize, usize) {
    let mut q_align = Vec::new();
    let mut t_align = Vec::new();

    let mut q_start = i;
    let mut t_start = j;

    while i > 0 && j > 0 && matrix[i][j].score > 0 {
        q_start = i;
        t_start = j;

        match matrix[i][j].direction {
            DIR_DIAG => {
                q_align.push(q_seq[i - 1] as char);
                t_align.push(t_seq[j - 1] as char);
                i -= 1;
                j -= 1;
            }
            DIR_UP => {
                q_align.push(q_seq[i - 1] as char);
                t_align.push('-');
                i -= 1;
            }
            DIR_LEFT => {
                q_align.push('-');
                t_align.push(t_seq[j - 1] as char);
                j -= 1;
            }
            _ => break,
        }
    }

    if i > 0 || j > 0 {
        q_start = if i > 0 { i } else { 1 };
        t_start = if j > 0 { j } else { 1 };
    }

    q_align.reverse();
    t_align.reverse();

    let q_str: String = q_align.iter().collect();
    let t_str: String = t_align.iter().collect();
    let a_str: String = q_align
        .iter()
        .zip(t_align.iter())
        .map(|(a, b)| {
            if a == b {
                '|'
            } else if *a == '-' || *b == '-' {
                ' '
            } else {
                '.'
            }
        })
        .collect();

    (q_str, t_str, a_str, q_start.saturating_sub(1), t_start.saturating_sub(1))
}

fn downsample_heatmap(matrix: &[Vec<MatrixCell>], max_dim: usize) -> Vec<Vec<i32>> {
    let rows = matrix.len();
    let cols = if rows > 0 { matrix[0].len() } else { 0 };
    if rows <= max_dim && cols <= max_dim {
        return matrix
            .iter()
            .map(|row| row.iter().map(|cell| cell.score).collect())
            .collect();
    }

    let row_step = (rows as f64 / max_dim as f64).ceil() as usize;
    let col_step = (cols as f64 / max_dim as f64).ceil() as usize;
    let out_rows = (rows + row_step - 1) / row_step;
    let out_cols = (cols + col_step - 1) / col_step;

    let mut result = vec![vec![0i32; out_cols]; out_rows];

    for oi in 0..out_rows {
        let ri_start = oi * row_step;
        let ri_end = ((oi + 1) * row_step).min(rows);
        for oj in 0..out_cols {
            let cj_start = oj * col_step;
            let cj_end = ((oj + 1) * col_step).min(cols);

            let mut max_val = 0i32;
            for ri in ri_start..ri_end {
                for cj in cj_start..cj_end {
                    max_val = max_val.max(matrix[ri][cj].score);
                }
            }
            result[oi][oj] = max_val;
        }
    }

    result
}

#[tauri::command]
pub async fn smith_waterman_align(
    query: SequenceRecord,
    target: SequenceRecord,
    params: Option<AlignParams>,
) -> Result<AlignmentResult, String> {
    let p = params.unwrap_or_default();

    let q_seq = query.sequence.to_uppercase().into_bytes();
    let t_seq = target.sequence.to_uppercase().into_bytes();
    let m = q_seq.len();
    let n = t_seq.len();

    if m == 0 || n == 0 {
        return Err("序列不能为空".to_string());
    }

    let est_cells = (m as u64) * (n as u64);
    if est_cells > 10_000_000_000u64 {
        return Err(format!(
            "序列过长（{}×{} = {} 亿单元格），超出内存限制。请使用更短的序列或将序列分段比对。",
            m, n, est_cells / 100_000_000
        ));
    }

    let (matrix, score, q_end, t_end) = build_sw_matrix(&q_seq, &t_seq, &p);

    let (q_align, t_align, a_string, q_start, t_start) = traceback(&matrix, &q_seq, &t_seq, q_end, t_end);

    let matches = q_align
        .chars()
        .zip(t_align.chars())
        .filter(|(a, b)| a == b && *a != '-')
        .count();
    let align_len = q_align
        .chars()
        .filter(|c| *c != '-')
        .count()
        .max(t_align.chars().filter(|c| *c != '-').count());
    let identity = if align_len > 0 {
        matches as f64 / align_len as f64 * 100.0
    } else {
        0.0
    };

    let heatmap = downsample_heatmap(&matrix, HEATMAP_MAX_DIM);

    drop(matrix);

    Ok(AlignmentResult {
        query_id: query.id,
        target_id: target.id,
        score,
        query_alignment: q_align,
        target_alignment: t_align,
        alignment_string: a_string,
        identity,
        matrix_heatmap: heatmap,
        query_start: q_start,
        query_end: q_end,
        target_start: t_start,
        target_end: t_end,
    })
}

#[tauri::command]
pub async fn multi_sequence_align(
    sequences: Vec<SequenceRecord>,
    params: Option<AlignParams>,
) -> Result<MultiAlignmentResult, String> {
    if sequences.len() < 2 {
        return Err("至少需要两条序列进行比对".to_string());
    }

    let p = params.unwrap_or_default();
    let n = sequences.len();
    let sequence_ids: Vec<String> = sequences.iter().map(|s| s.id.clone()).collect();

    let pairs: Vec<(usize, usize)> = (0..n)
        .flat_map(|i| ((i + 1)..n).map(move |j| (i, j)))
        .collect();

    let mut pairwise_results = Vec::with_capacity(pairs.len());
    let mut distance_matrix = vec![vec![0.0f64; n]; n];

    for (i, j) in pairs {
        let result = smith_waterman_align(
            sequences[i].clone(),
            sequences[j].clone(),
            Some(p.clone()),
        )
        .await?;

        let dist = 100.0 - result.identity;
        distance_matrix[i][j] = dist;
        distance_matrix[j][i] = dist;
        pairwise_results.push(result);
    }

    let consensus = compute_consensus(&sequences, &pairwise_results);

    Ok(MultiAlignmentResult {
        pairwise_results,
        consensus,
        distance_matrix,
        sequence_ids,
    })
}

fn compute_consensus(sequences: &[SequenceRecord], _results: &[AlignmentResult]) -> String {
    if sequences.is_empty() {
        return String::new();
    }

    let max_len = sequences.iter().map(|s| s.sequence.len()).max().unwrap_or(0);
    let mut consensus = String::new();

    for pos in 0..max_len {
        let mut counts: std::collections::HashMap<char, usize> = std::collections::HashMap::new();
        for seq in sequences {
            if let Some(c) = seq.sequence.chars().nth(pos) {
                *counts.entry(c).or_insert(0) += 1;
            }
        }
        let best = counts
            .iter()
            .max_by_key(|(_, &v)| v)
            .map(|(&k, _)| k)
            .unwrap_or('N');
        consensus.push(best);
    }

    consensus
}
