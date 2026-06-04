use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceRecord {
    pub id: String,
    pub description: String,
    pub sequence: String,
    pub quality: Option<String>,
    pub timestamp: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ParseResult {
    pub records: Vec<SequenceRecord>,
    pub format: String,
    pub total_count: usize,
}

#[tauri::command]
pub fn parse_fasta(content: String) -> Result<ParseResult, String> {
    let records = parse_fasta_content(&content)?;
    Ok(ParseResult {
        total_count: records.len(),
        format: "FASTA".to_string(),
        records,
    })
}

#[tauri::command]
pub fn parse_fastq(content: String) -> Result<ParseResult, String> {
    let records = parse_fastq_content(&content)?;
    Ok(ParseResult {
        total_count: records.len(),
        format: "FASTQ".to_string(),
        records,
    })
}

pub fn parse_fasta_file(path: &Path) -> Result<Vec<SequenceRecord>, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("读取文件失败: {}", e))?;
    parse_fasta_content(&content)
}

pub fn parse_fastq_file(path: &Path) -> Result<Vec<SequenceRecord>, String> {
    let content = fs::read_to_string(path).map_err(|e| format!("读取文件失败: {}", e))?;
    parse_fastq_content(&content)
}

fn parse_fasta_content(content: &str) -> Result<Vec<SequenceRecord>, String> {
    let mut records = Vec::new();
    let mut current_id = String::new();
    let mut current_desc = String::new();
    let mut current_seq = String::new();

    for line in content.lines() {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('>') {
            if !current_id.is_empty() {
                records.push(SequenceRecord {
                    id: current_id.clone(),
                    description: current_desc.clone(),
                    sequence: current_seq.to_uppercase(),
                    quality: None,
                    timestamp: extract_timestamp(&current_id),
                });
            }
            let header = line.strip_prefix('>').unwrap_or(line);
            let parts: Vec<&str> = header.splitn(2, |c: char| c.is_whitespace()).collect();
            current_id = parts.first().unwrap_or(&"").to_string();
            current_desc = parts.get(1).unwrap_or(&"").to_string();
            current_seq = String::new();
        } else {
            current_seq.push_str(line);
        }
    }

    if !current_id.is_empty() {
        records.push(SequenceRecord {
            id: current_id.clone(),
            description: current_desc.clone(),
            sequence: current_seq.to_uppercase(),
            quality: None,
            timestamp: extract_timestamp(&current_id),
        });
    }

    if records.is_empty() {
        return Err("未找到有效的FASTA记录".to_string());
    }

    Ok(records)
}

fn parse_fastq_content(content: &str) -> Result<Vec<SequenceRecord>, String> {
    let mut records = Vec::new();
    let lines: Vec<&str> = content.lines().collect();
    let mut i = 0;

    while i + 3 < lines.len() {
        let header = lines[i].trim();
        let sequence = lines[i + 1].trim();
        let _separator = lines[i + 2].trim();
        let quality = lines[i + 3].trim();

        if header.starts_with('@') {
            let header_text = header.strip_prefix('@').unwrap_or(header);
            let parts: Vec<&str> = header_text.splitn(2, |c: char| c.is_whitespace()).collect();
            let id = parts.first().unwrap_or(&"").to_string();
            let desc = parts.get(1).unwrap_or(&"").to_string();

            records.push(SequenceRecord {
                id,
                description: desc,
                sequence: sequence.to_uppercase(),
                quality: Some(quality.to_string()),
                timestamp: None,
            });
        }
        i += 4;
    }

    if records.is_empty() {
        return Err("未找到有效的FASTQ记录".to_string());
    }

    Ok(records)
}

fn extract_timestamp(id: &str) -> Option<String> {
    let lower = id.to_lowercase();
    let prefixes = ["t", "time"];

    for prefix in prefixes {
        if let Some(pos) = lower.find(prefix) {
            let after = &id[pos + prefix.len()..];
            let cleaned: String = after
                .chars()
                .skip_while(|c| *c == '-' || *c == '_')
                .take_while(|c| c.is_ascii_digit() || *c == '-' || *c == '_')
                .collect();
            let digits: String = cleaned.chars().filter(|c| c.is_ascii_digit()).collect();
            if digits.len() >= 8 {
                let year = &digits[0..4];
                let month = &digits[4..6];
                let day = &digits[6..8];
                if let (Ok(y), Ok(m), Ok(d)) = (year.parse::<u32>(), month.parse::<u32>(), day.parse::<u32>()) {
                    if y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31 {
                        return Some(format!("{}-{:02}-{:02}", y, m, d));
                    }
                }
            }
        }
    }

    None
}
