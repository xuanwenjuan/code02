use serde::{Serialize, Deserialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Primer {
    pub sequence: String,
    pub start: usize,
    pub end: usize,
    pub length: usize,
    pub tm: f64,
    pub gc_content: f64,
    pub gc_clamp: usize,
    pub poly_n_run: usize,
    pub self_dimer_score: f64,
    pub cross_dimer_score: Option<f64>,
    pub hairpin_score: f64,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrimerPair {
    pub forward: Primer,
    pub reverse: Primer,
    pub product_size: usize,
    pub pair_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrimerDesignParams {
    pub primer_length_min: usize,
    pub primer_length_max: usize,
    pub tm_min: f64,
    pub tm_max: f64,
    pub tm_optimal: f64,
    pub gc_min: f64,
    pub gc_max: f64,
    pub gc_optimal: f64,
    pub product_size_min: usize,
    pub product_size_max: usize,
    pub max_poly_n: usize,
    pub gc_clamp_min: usize,
    pub gc_clamp_max: usize,
}

impl Default for PrimerDesignParams {
    fn default() -> Self {
        PrimerDesignParams {
            primer_length_min: 18,
            primer_length_max: 25,
            tm_min: 55.0,
            tm_max: 65.0,
            tm_optimal: 60.0,
            gc_min: 40.0,
            gc_max: 60.0,
            gc_optimal: 50.0,
            product_size_min: 100,
            product_size_max: 500,
            max_poly_n: 4,
            gc_clamp_min: 1,
            gc_clamp_max: 3,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrimerDesignResult {
    pub target_sequence: String,
    pub primer_pairs: Vec<PrimerPair>,
    pub params: PrimerDesignParams,
}

fn calculate_gc_content(seq: &str) -> f64 {
    let gc_count = seq.chars().filter(|c| matches!(c, 'G' | 'C' | 'g' | 'c')).count();
    (gc_count as f64 / seq.len() as f64) * 100.0
}

fn calculate_tm(seq: &str) -> f64 {
    let gc = calculate_gc_content(seq);
    let len = seq.len() as f64;
    64.9 + 41.0 * (gc * len / 100.0 - 16.4) / len
}

fn count_gc_clamp(seq: &str) -> usize {
    let chars: Vec<char> = seq.chars().rev().collect();
    let mut count = 0;
    for c in chars {
        if matches!(c, 'G' | 'C' | 'g' | 'c') {
            count += 1;
        } else {
            break;
        }
    }
    count
}

fn max_poly_n_run(seq: &str) -> usize {
    let seq_upper = seq.to_uppercase();
    let mut max_run = 1;
    let mut current_run = 1;
    let chars: Vec<char> = seq_upper.chars().collect();
    
    for i in 1..chars.len() {
        if chars[i] == chars[i-1] {
            current_run += 1;
            max_run = max_run.max(current_run);
        } else {
            current_run = 1;
        }
    }
    max_run
}

fn complement_base(c: char) -> char {
    match c {
        'A' | 'a' => 'T',
        'T' | 't' => 'A',
        'G' | 'g' => 'C',
        'C' | 'c' => 'G',
        _ => 'N',
    }
}

fn reverse_complement(seq: &str) -> String {
    seq.chars()
        .rev()
        .map(complement_base)
        .collect()
}

fn calculate_self_dimer_score(seq: &str) -> f64 {
    let seq_upper = seq.to_uppercase();
    let rev_comp = reverse_complement(seq);
    let mut max_score = 0.0;
    
    for offset in 0..seq_upper.len() / 2 {
        let mut score = 0.0;
        let mut consecutive = 0;
        
        for i in 0..seq_upper.len() - offset {
            let j = i + offset;
            if j < rev_comp.len() && seq_upper.chars().nth(i) == rev_comp.chars().nth(j) {
                consecutive += 1;
                score += match seq_upper.chars().nth(i) {
                    Some('G') | Some('C') => 3.0,
                    Some('A') | Some('T') => 2.0,
                    _ => 0.0,
                };
            } else {
                consecutive = 0;
            }
            
            if consecutive >= 4 {
                score += consecutive as f64 * 2.0;
            }
        }
        max_score = max_score.max(score);
    }
    max_score
}

fn calculate_cross_dimer_score(seq1: &str, seq2: &str) -> f64 {
    let seq1_upper = seq1.to_uppercase();
    let seq2_rev = reverse_complement(seq2);
    let mut max_score = 0.0;
    
    for offset in 0..seq1_upper.len() {
        let mut score = 0.0;
        let mut consecutive = 0;
        
        for i in 0..seq1_upper.len().saturating_sub(offset) {
            let j = i + offset;
            if j < seq2_rev.len() && seq1_upper.chars().nth(i) == seq2_rev.chars().nth(j) {
                consecutive += 1;
                score += match seq1_upper.chars().nth(i) {
                    Some('G') | Some('C') => 3.0,
                    Some('A') | Some('T') => 2.0,
                    _ => 0.0,
                };
            } else {
                consecutive = 0;
            }
            
            if consecutive >= 4 {
                score += consecutive as f64 * 2.0;
            }
        }
        max_score = max_score.max(score);
    }
    max_score
}

fn calculate_hairpin_score(seq: &str) -> f64 {
    let seq_upper = seq.to_uppercase();
    let mut max_score = 0.0;
    
    for stem_len in 3..=8 {
        for loop_len in 3..=10 {
            for start in 0..seq_upper.len().saturating_sub(stem_len * 2 + loop_len) {
                let stem1 = &seq_upper[start..start + stem_len];
                let stem2_start = start + stem_len + loop_len;
                let stem2 = &seq_upper[stem2_start..stem2_start + stem_len];
                
                let mut matches = 0;
                for (c1, c2) in stem1.chars().zip(stem2.chars().rev()) {
                    if complement_base(c1) == c2 {
                        matches += 1;
                    }
                }
                
                if matches >= stem_len * 3 / 4 {
                    let score = matches as f64 * 2.5;
                    max_score = max_score.max(score);
                }
            }
        }
    }
    max_score
}

fn score_primer(primer: &Primer, params: &PrimerDesignParams) -> f64 {
    let mut score = 0.0;
    
    let tm_diff = (primer.tm - params.tm_optimal).abs();
    if tm_diff <= 2.0 {
        score += 20.0;
    } else if tm_diff <= 5.0 {
        score += 10.0;
    } else {
        score -= tm_diff * 2.0;
    }
    
    let gc_diff = (primer.gc_content - params.gc_optimal).abs();
    if gc_diff <= 5.0 {
        score += 15.0;
    } else if gc_diff <= 10.0 {
        score += 8.0;
    } else {
        score -= gc_diff;
    }
    
    if primer.gc_clamp >= params.gc_clamp_min && primer.gc_clamp <= params.gc_clamp_max {
        score += 10.0;
    }
    
    if primer.poly_n_run <= params.max_poly_n {
        score += 10.0;
    } else {
        score -= (primer.poly_n_run - params.max_poly_n) as f64 * 5.0;
    }
    
    if primer.self_dimer_score < 10.0 {
        score += 15.0;
    } else if primer.self_dimer_score < 20.0 {
        score += 5.0;
    } else {
        score -= primer.self_dimer_score;
    }
    
    if primer.hairpin_score < 5.0 {
        score += 10.0;
    } else if primer.hairpin_score < 10.0 {
        score += 3.0;
    } else {
        score -= primer.hairpin_score * 2.0;
    }
    
    score
}

fn generate_candidate_primers(
    seq: &str,
    is_forward: bool,
    params: &PrimerDesignParams,
) -> Vec<Primer> {
    let mut candidates = Vec::new();
    let seq_len = seq.len();
    
    for len in params.primer_length_min..=params.primer_length_max {
        for start in 0..seq_len.saturating_sub(len) {
            let primer_seq = if is_forward {
                seq[start..start + len].to_string()
            } else {
                reverse_complement(&seq[start..start + len])
            };
            
            let tm = calculate_tm(&primer_seq);
            if tm < params.tm_min || tm > params.tm_max {
                continue;
            }
            
            let gc_content = calculate_gc_content(&primer_seq);
            if gc_content < params.gc_min || gc_content > params.gc_max {
                continue;
            }
            
            let gc_clamp = count_gc_clamp(&primer_seq);
            let poly_n_run = max_poly_n_run(&primer_seq);
            
            if poly_n_run > params.max_poly_n {
                continue;
            }
            
            let self_dimer_score = calculate_self_dimer_score(&primer_seq);
            let hairpin_score = calculate_hairpin_score(&primer_seq);
            
            let primer = Primer {
                sequence: primer_seq.clone(),
                start: if is_forward { start } else { seq_len - start - len },
                end: if is_forward { start + len } else { seq_len - start },
                length: len,
                tm,
                gc_content,
                gc_clamp,
                poly_n_run,
                self_dimer_score,
                cross_dimer_score: None,
                hairpin_score,
                score: 0.0,
            };
            
            candidates.push(primer);
        }
    }
    
    for primer in &mut candidates {
        primer.score = score_primer(primer, params);
    }
    
    candidates.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    candidates.truncate(50);
    
    candidates
}

#[tauri::command]
pub fn design_primers(
    target_sequence: String,
    params: Option<PrimerDesignParams>,
) -> Result<PrimerDesignResult, String> {
    let params = params.unwrap_or_default();
    
    let seq_upper = target_sequence.to_uppercase();
    
    if !seq_upper.chars().all(|c| matches!(c, 'A' | 'T' | 'G' | 'C' | 'N')) {
        return Err("Invalid DNA sequence. Only A, T, G, C, N characters are allowed.".to_string());
    }
    
    if seq_upper.len() < params.product_size_min {
        return Err(format!("Sequence too short. Minimum length for product size {} is {} bases", 
            params.product_size_min, params.product_size_min));
    }
    
    let forward_candidates = generate_candidate_primers(&seq_upper, true, &params);
    let reverse_candidates = generate_candidate_primers(&seq_upper, false, &params);
    
    if forward_candidates.is_empty() {
        return Err("No valid forward primers found with given parameters".to_string());
    }
    if reverse_candidates.is_empty() {
        return Err("No valid reverse primers found with given parameters".to_string());
    }
    
    let mut primer_pairs = Vec::new();
    
    for forward in &forward_candidates {
        for reverse in &reverse_candidates {
            let product_size = reverse.end - forward.start;
            
            if product_size < params.product_size_min || product_size > params.product_size_max {
                continue;
            }
            
            if forward.start >= reverse.start {
                continue;
            }
            
            let tm_diff = (forward.tm - reverse.tm).abs();
            if tm_diff > 5.0 {
                continue;
            }
            
            let cross_dimer = calculate_cross_dimer_score(&forward.sequence, &reverse.sequence);
            
            if cross_dimer > 20.0 {
                continue;
            }
            
            let pair_score = forward.score + reverse.score - cross_dimer - tm_diff * 2.0;
            
            let mut forward_with_cross = forward.clone();
            forward_with_cross.cross_dimer_score = Some(cross_dimer);
            
            let mut reverse_with_cross = reverse.clone();
            reverse_with_cross.cross_dimer_score = Some(cross_dimer);
            
            primer_pairs.push(PrimerPair {
                forward: forward_with_cross,
                reverse: reverse_with_cross,
                product_size,
                pair_score,
            });
        }
    }
    
    primer_pairs.sort_by(|a, b| b.pair_score.partial_cmp(&a.pair_score).unwrap_or(std::cmp::Ordering::Equal));
    primer_pairs.truncate(10);
    
    Ok(PrimerDesignResult {
        target_sequence: seq_upper,
        primer_pairs,
        params,
    })
}

#[tauri::command]
pub fn analyze_primer(sequence: String) -> Result<Primer, String> {
    let seq_upper = sequence.to_uppercase();
    
    if !seq_upper.chars().all(|c| matches!(c, 'A' | 'T' | 'G' | 'C' | 'N')) {
        return Err("Invalid DNA sequence. Only A, T, G, C, N characters are allowed.".to_string());
    }
    
    if seq_upper.len() < 10 {
        return Err("Primer sequence too short. Minimum length is 10 bases.".to_string());
    }
    
    let tm = calculate_tm(&seq_upper);
    let gc_content = calculate_gc_content(&seq_upper);
    let gc_clamp = count_gc_clamp(&seq_upper);
    let poly_n_run = max_poly_n_run(&seq_upper);
    let self_dimer_score = calculate_self_dimer_score(&seq_upper);
    let hairpin_score = calculate_hairpin_score(&seq_upper);
    
    let params = PrimerDesignParams::default();
    let mut primer = Primer {
        sequence: seq_upper.clone(),
        start: 0,
        end: seq_upper.len(),
        length: seq_upper.len(),
        tm,
        gc_content,
        gc_clamp,
        poly_n_run,
        self_dimer_score,
        cross_dimer_score: None,
        hairpin_score,
        score: 0.0,
    };
    
    primer.score = score_primer(&primer, &params);
    
    Ok(primer)
}
