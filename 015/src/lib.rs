pub mod models;
pub mod error;
pub mod db;
pub mod crypto;
pub mod mail;
pub mod ui;
pub mod search_index;
pub mod search_service;

pub use models::*;
pub use error::*;
pub use db::Database;
pub use crypto::CryptoService;
pub use mail::MailService;
pub use search_index::{SearchIndex, SearchEntry, DecryptionBatch};
pub use search_service::{SearchService, SearchResults, IndexingState};
