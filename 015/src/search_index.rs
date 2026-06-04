use std::collections::{HashMap, HashSet};
use uuid::Uuid;
use zeroize::Zeroize;

#[derive(Zeroize)]
#[zeroize(drop)]
pub struct SecureString {
    #[zeroize(skip)]
    inner: String,
}

impl SecureString {
    pub fn new(s: String) -> Self {
        Self { inner: s }
    }

    pub fn as_str(&self) -> &str {
        &self.inner
    }

    pub fn into_inner(mut self) -> String {
        std::mem::take(&mut self.inner)
    }
}

impl Drop for SecureString {
    fn drop(&mut self) {
        let bytes = unsafe { self.inner.as_bytes_mut() };
        bytes.zeroize();
    }
}

#[derive(Clone)]
pub struct SearchEntry {
    pub id: Uuid,
    pub subject: String,
    pub sender: String,
    pub recipients: String,
    pub body_snippet: String,
    pub folder: String,
    pub timestamp: chrono::DateTime<chrono::Utc>,
}

pub struct SearchIndex {
    inverted: HashMap<String, HashSet<Uuid>>,
    entries: HashMap<Uuid, SearchEntry>,
    indexed_count: usize,
}

impl SearchIndex {
    pub fn new() -> Self {
        Self {
            inverted: HashMap::new(),
            entries: HashMap::new(),
            indexed_count: 0,
        }
    }

    pub fn index_email(
        &mut self,
        id: Uuid,
        subject: &str,
        sender: &str,
        recipients: &str,
        body: &str,
        folder: &str,
        timestamp: chrono::DateTime<chrono::Utc>,
    ) {
        self.remove_email(id);

        let snippet = if body.len() > 200 {
            format!("{}...", &body[..200])
        } else {
            body.to_string()
        };

        let entry = SearchEntry {
            id,
            subject: subject.to_lowercase(),
            sender: sender.to_lowercase(),
            recipients: recipients.to_lowercase(),
            body_snippet: snippet.to_lowercase(),
            folder: folder.to_string(),
            timestamp,
        };

        let tokens = Self::tokenize(subject, sender, recipients, body);
        for token in tokens {
            self.inverted
                .entry(token)
                .or_insert_with(HashSet::new)
                .insert(id);
        }

        self.entries.insert(id, entry);
        self.indexed_count += 1;
    }

    pub fn search(&self, query: &str, limit: usize) -> Vec<SearchEntry> {
        if query.trim().is_empty() {
            return Vec::new();
        }

        let query_lower = query.to_lowercase();
        let terms: Vec<&str> = query_lower
            .split_whitespace()
            .filter(|t| t.len() >= 2)
            .collect();

        if terms.is_empty() {
            return Vec::new();
        }

        let mut score_map: HashMap<Uuid, f64> = HashMap::new();

        for term in &terms {
            let term_variants = Self::expand_term(term);
            for variant in &term_variants {
                if let Some(ids) = self.inverted.get(*variant) {
                    for &id in ids {
                        *score_map.entry(id).or_insert(0.0) += 1.0;
                    }
                }

                for (token, ids) in &self.inverted {
                    if token.starts_with(variant) && token != variant {
                        for &id in ids {
                            *score_map.entry(id).or_insert(0.0) += 0.5;
                        }
                    }
                }
            }

            if let Some(entry) = self.entries.values().find(|e| e.subject.contains(term)) {
                *score_map.entry(entry.id).or_insert(0.0) += 2.0;
            }
            if let Some(entry) = self.entries.values().find(|e| e.sender.contains(term)) {
                *score_map.entry(entry.id).or_insert(0.0) += 1.5;
            }
        }

        let mut scored: Vec<(Uuid, f64)> = score_map.into_iter().collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

        scored
            .into_iter()
            .take(limit)
            .filter_map(|(id, _)| {
                self.entries.get(&id).cloned()
            })
            .collect()
    }

    pub fn remove_email(&mut self, id: Uuid) {
        if self.entries.remove(&id).is_some() {
            for ids in self.inverted.values_mut() {
                ids.remove(&id);
            }
            self.inverted.retain(|_, ids| !ids.is_empty());
            self.indexed_count = self.indexed_count.saturating_sub(1);
        }
    }

    pub fn len(&self) -> usize {
        self.indexed_count
    }

    pub fn is_empty(&self) -> bool {
        self.indexed_count == 0
    }

    pub fn clear(&mut self) {
        self.inverted.clear();
        self.entries.clear();
        self.indexed_count = 0;
    }

    fn tokenize(subject: &str, sender: &str, recipients: &str, body: &str) -> Vec<String> {
        let combined = format!("{} {} {} {}", subject, sender, recipients, body).to_lowercase();
        combined
            .split(|c: char| !c.is_alphanumeric() && c != '@' && c != '.')
            .filter(|t| t.len() >= 2)
            .map(|t| t.to_string())
            .collect()
    }

    fn expand_term(term: &str) -> Vec<&str> {
        vec![term]
    }
}

pub struct DecryptionBatch {
    pub batch_size: usize,
    pub processed: usize,
    pub total: usize,
}

impl DecryptionBatch {
    pub fn new(total: usize, batch_size: usize) -> Self {
        Self {
            batch_size,
            processed: 0,
            total,
        }
    }

    pub fn next_offset(&self) -> usize {
        self.processed
    }

    pub fn remaining(&self) -> usize {
        self.total.saturating_sub(self.processed)
    }

    pub fn current_batch_size(&self) -> usize {
        self.remaining().min(self.batch_size)
    }

    pub fn advance(&mut self) {
        self.processed += self.batch_size;
    }

    pub fn is_complete(&self) -> bool {
        self.processed >= self.total
    }

    pub fn progress_percent(&self) -> f64 {
        if self.total == 0 {
            100.0
        } else {
            (self.processed as f64 / self.total as f64) * 100.0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    #[test]
    fn test_index_and_search() {
        let mut idx = SearchIndex::new();
        let id1 = Uuid::new_v4();
        let id2 = Uuid::new_v4();

        idx.index_email(
            id1,
            "Project Update",
            "alice@example.com",
            "bob@example.com",
            "The project deadline has been moved to next Friday.",
            "INBOX",
            Utc::now(),
        );
        idx.index_email(
            id2,
            "Meeting Reminder",
            "carol@example.com",
            "bob@example.com",
            "Don't forget our project review meeting tomorrow.",
            "INBOX",
            Utc::now(),
        );

        let results = idx.search("project", 10);
        assert!(results.len() >= 2);

        let results = idx.search("deadline", 10);
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, id1);

        let results = idx.search("meeting", 10);
        assert!(results.len() >= 1);
    }

    #[test]
    fn test_remove_email() {
        let mut idx = SearchIndex::new();
        let id = Uuid::new_v4();

        idx.index_email(id, "Test", "a@b.com", "c@d.com", "body text", "INBOX", Utc::now());
        assert_eq!(idx.len(), 1);

        idx.remove_email(id);
        assert_eq!(idx.len(), 0);

        let results = idx.search("test", 10);
        assert!(results.is_empty());
    }

    #[test]
    fn test_multi_term_search() {
        let mut idx = SearchIndex::new();
        let id1 = Uuid::new_v4();
        let id2 = Uuid::new_v4();

        idx.index_email(id1, "Security Report", "sec@example.com", "admin@example.com", "Quarterly security audit results.", "INBOX", Utc::now());
        idx.index_email(id2, "Security Alert", "monitor@example.com", "admin@example.com", "Critical vulnerability detected in production.", "INBOX", Utc::now());

        let results = idx.search("security vulnerability", 10);
        assert!(results.len() >= 1);
        assert_eq!(results[0].id, id2);
    }

    #[test]
    fn test_batch_progress() {
        let mut batch = DecryptionBatch::new(150, 50);
        assert_eq!(batch.progress_percent(), 0.0);
        assert!(!batch.is_complete());

        batch.advance();
        assert_eq!(batch.processed, 50);
        assert_eq!(batch.progress_percent(), 100.0 / 3.0);

        batch.advance();
        batch.advance();
        assert!(batch.is_complete());
    }
}
