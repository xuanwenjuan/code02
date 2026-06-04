use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Email {
    pub id: Uuid,
    pub subject: String,
    pub sender: String,
    pub recipients: Vec<String>,
    pub body: String,
    pub timestamp: DateTime<Utc>,
    pub is_read: bool,
    pub is_encrypted: bool,
    pub folder: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmailSummary {
    pub id: Uuid,
    pub subject: String,
    pub sender: String,
    pub timestamp: DateTime<Utc>,
    pub is_read: bool,
    pub is_encrypted: bool,
    pub folder: String,
    pub body_preview: String,
}

impl From<Email> for EmailSummary {
    fn from(email: Email) -> Self {
        let body_preview = if email.body.len() > 80 {
            format!("{}...", &email.body[..80])
        } else {
            email.body.clone()
        };
        EmailSummary {
            id: email.id,
            subject: email.subject,
            sender: email.sender,
            timestamp: email.timestamp,
            is_read: email.is_read,
            is_encrypted: email.is_encrypted,
            folder: email.folder,
            body_preview,
        }
    }
}

impl From<&Email> for EmailSummary {
    fn from(email: &Email) -> Self {
        let body_preview = if email.body.len() > 80 {
            format!("{}...", &email.body[..80])
        } else {
            email.body.clone()
        };
        EmailSummary {
            id: email.id,
            subject: email.subject,
            sender: email.sender,
            timestamp: email.timestamp,
            is_read: email.is_read,
            is_encrypted: email.is_encrypted,
            folder: email.folder,
            body_preview,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedEmail {
    pub id: Uuid,
    pub subject_encrypted: Vec<u8>,
    pub sender_encrypted: Vec<u8>,
    pub recipients_encrypted: Vec<u8>,
    pub body_encrypted: Vec<u8>,
    pub timestamp: DateTime<Utc>,
    pub is_read: bool,
    pub folder: String,
    pub encryption_nonce: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyPair {
    pub id: Uuid,
    pub name: String,
    pub email: String,
    pub public_key_armored: String,
    pub private_key_armored: String,
    pub created_at: DateTime<Utc>,
    pub fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PublicKey {
    pub id: Uuid,
    pub name: String,
    pub email: String,
    pub public_key_armored: String,
    pub fingerprint: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MailAccount {
    pub id: Uuid,
    pub name: String,
    pub email: String,
    pub imap_server: String,
    pub imap_port: u16,
    pub smtp_server: String,
    pub smtp_port: u16,
    pub username: String,
    pub password_encrypted: Vec<u8>,
    pub password_nonce: Vec<u8>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub enum MailFolder {
    Inbox,
    Sent,
    Drafts,
    Trash,
    Archive,
    Custom(String),
}

impl MailFolder {
    pub fn to_string(&self) -> String {
        match self {
            MailFolder::Inbox => "INBOX".to_string(),
            MailFolder::Sent => "Sent".to_string(),
            MailFolder::Drafts => "Drafts".to_string(),
            MailFolder::Trash => "Trash".to_string(),
            MailFolder::Archive => "Archive".to_string(),
            MailFolder::Custom(name) => name.clone(),
        }
    }

    pub fn from_string(s: &str) -> Self {
        match s.to_uppercase().as_str() {
            "INBOX" => MailFolder::Inbox,
            "SENT" => MailFolder::Sent,
            "DRAFTS" => MailFolder::Drafts,
            "TRASH" => MailFolder::Trash,
            "ARCHIVE" => MailFolder::Archive,
            _ => MailFolder::Custom(s.to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppState {
    pub current_folder: String,
    pub selected_email: Option<Uuid>,
    pub emails: Vec<Email>,
    pub keypairs: Vec<KeyPair>,
    pub public_keys: Vec<PublicKey>,
    pub accounts: Vec<MailAccount>,
    pub is_decrypting: bool,
    pub error_message: Option<String>,
}
