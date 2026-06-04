use std::sync::Arc;
use tokio::sync::Mutex;
use uuid::Uuid;
use zeroize::Zeroize;

use crate::crypto::CryptoService;
use crate::db::Database;
use crate::error::Result;
use crate::models::{Email, EmailSummary, EncryptedEmail, KeyPair};
use crate::search_index::{DecryptionBatch, SearchEntry, SearchIndex};

const SEARCH_BATCH_SIZE: usize = 20;
const SEARCH_RESULT_LIMIT: usize = 100;

pub struct SearchService {
    index: Arc<Mutex<SearchIndex>>,
}

#[derive(Clone)]
pub struct SearchResults {
    pub entries: Vec<SearchEntry>,
    pub query: String,
    pub total_indexed: usize,
    pub search_duration_ms: u64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum IndexingState {
    Idle,
    Indexing { processed: usize, total: usize },
    Complete { total: usize },
    Error(String),
}

impl SearchService {
    pub fn new() -> Self {
        Self {
            index: Arc::new(Mutex::new(SearchIndex::new())),
        }
    }

    pub async fn build_index(
        &self,
        db: &Arc<Mutex<Database>>,
        keypair: &KeyPair,
        passphrase: &str,
    ) -> Result<usize> {
        let db_arc = db.clone();
        let db_conn = db_arc.lock().await;

        let all_encrypted = db_conn.get_all_encrypted_emails()?;
        let total = all_encrypted.len();
        drop(db_conn);

        if total == 0 {
            return Ok(0);
        }

        let kp = keypair.clone();
        let mut pass = passphrase.to_string();

        let mut batch = DecryptionBatch::new(total, SEARCH_BATCH_SIZE);
        let mut indexed_count = 0;

        while !batch.is_complete() {
            let start = batch.next_offset();
            let end = std::cmp::min(start + batch.current_batch_size(), total);
            let chunk: Vec<EncryptedEmail> = all_encrypted[start..end].to_vec();

            let kp_clone = kp.clone();
            let pass_clone = pass.clone();
            let decrypt_results = tokio::task::spawn_blocking(move || {
                let mut results = Vec::with_capacity(chunk.len());
                for enc in chunk {
                    match CryptoService::decrypt_email(&enc, &kp_clone, &pass_clone) {
                        Ok(email) => results.push(Some(email)),
                        Err(_) => results.push(None),
                    }
                }
                results
            })
            .await
            .unwrap_or_default();

            let mut idx = self.index.lock().await;
            for result in decrypt_results {
                if let Some(email) = result {
                    idx.index_email(
                        email.id,
                        &email.subject,
                        &email.sender,
                        &serde_json::to_string(&email.recipients).unwrap_or_default(),
                        &email.body,
                        &email.folder,
                        email.timestamp,
                    );
                    indexed_count += 1;
                }
            }

            batch.advance();
        }

        pass.zeroize();

        Ok(indexed_count)
    }

    pub async fn search(&self, query: &str) -> SearchResults {
        let start = std::time::Instant::now();

        let idx = self.index.lock().await;
        let entries = idx.search(query, SEARCH_RESULT_LIMIT);
        let total_indexed = idx.len();
        drop(idx);

        let duration = start.elapsed();

        SearchResults {
            entries,
            query: query.to_string(),
            total_indexed,
            search_duration_ms: duration.as_millis() as u64,
        }
    }

    pub async fn index_single_email(&self, email: &Email) {
        let mut idx = self.index.lock().await;
        idx.index_email(
            email.id,
            &email.subject,
            &email.sender,
            &serde_json::to_string(&email.recipients).unwrap_or_default(),
            &email.body,
            &email.folder,
            email.timestamp,
        );
    }

    pub async fn remove_email_from_index(&self, id: Uuid) {
        let mut idx = self.index.lock().await;
        idx.remove_email(id);
    }

    pub async fn clear_index(&self) {
        let mut idx = self.index.lock().await;
        idx.clear();
    }

    pub async fn indexed_count(&self) -> usize {
        self.index.lock().await.len()
    }

    pub async fn search_to_summaries(&self, query: &str) -> Vec<EmailSummary> {
        let results = self.search(query).await;
        results
            .entries
            .into_iter()
            .map(|entry| EmailSummary {
                id: entry.id,
                subject: entry.subject,
                sender: entry.sender,
                timestamp: entry.timestamp,
                is_read: false,
                is_encrypted: true,
                folder: entry.folder,
                body_preview: if entry.body_snippet.len() > 80 {
                    format!("{}...", &entry.body_snippet[..80])
                } else {
                    entry.body_snippet.clone()
                },
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_search_service_creation() {
        let service = SearchService::new();
        assert!(service.index.try_lock().unwrap().is_empty());
    }
}
