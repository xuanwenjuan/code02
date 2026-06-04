use chrono::{DateTime, Utc};
use rusqlite::{params, Connection};
use std::path::PathBuf;
use uuid::Uuid;

use crate::error::Result;
use crate::models::{EncryptedEmail, KeyPair, MailAccount, PublicKey};

pub struct Database {
    conn: Connection,
}

impl Database {
    pub fn new() -> Result<Self> {
        let db_path = Self::get_db_path()?;
        std::fs::create_dir_all(db_path.parent().unwrap())?;
        let conn = Connection::open(&db_path)?;
        let db = Self { conn };
        db.init_tables()?;
        Ok(db)
    }

    fn get_db_path() -> Result<PathBuf> {
        let mut path = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
        path.push("SecureMailClient");
        path.push("mail.db");
        Ok(path)
    }

    fn init_tables(&self) -> Result<()> {
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS emails (
                id TEXT PRIMARY KEY,
                subject_encrypted BLOB NOT NULL,
                sender_encrypted BLOB NOT NULL,
                recipients_encrypted BLOB NOT NULL,
                body_encrypted BLOB NOT NULL,
                timestamp TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                folder TEXT NOT NULL,
                encryption_nonce BLOB NOT NULL
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS keypairs (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                public_key_armored TEXT NOT NULL,
                private_key_armored TEXT NOT NULL,
                created_at TEXT NOT NULL,
                fingerprint TEXT NOT NULL UNIQUE
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS public_keys (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                public_key_armored TEXT NOT NULL,
                fingerprint TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            )",
            [],
        )?;

        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS accounts (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL,
                imap_server TEXT NOT NULL,
                imap_port INTEGER NOT NULL,
                smtp_server TEXT NOT NULL,
                smtp_port INTEGER NOT NULL,
                username TEXT NOT NULL,
                password_encrypted BLOB NOT NULL,
                password_nonce BLOB NOT NULL,
                created_at TEXT NOT NULL
            )",
            [],
        )?;

        Ok(())
    }

    pub fn save_email(&self, email: &EncryptedEmail) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO emails 
             (id, subject_encrypted, sender_encrypted, recipients_encrypted, 
              body_encrypted, timestamp, is_read, folder, encryption_nonce)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                email.id.to_string(),
                email.subject_encrypted,
                email.sender_encrypted,
                email.recipients_encrypted,
                email.body_encrypted,
                email.timestamp.to_rfc3339(),
                email.is_read as i32,
                email.folder,
                email.encryption_nonce,
            ],
        )?;
        Ok(())
    }

    pub fn get_emails_by_folder(&self, folder: &str) -> Result<Vec<EncryptedEmail>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, subject_encrypted, sender_encrypted, recipients_encrypted,
                    body_encrypted, timestamp, is_read, folder, encryption_nonce
             FROM emails WHERE folder = ?1 ORDER BY timestamp DESC",
        )?;

        let rows = stmt.query_map(params![folder], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(EncryptedEmail {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                subject_encrypted: row.get(1)?,
                sender_encrypted: row.get(2)?,
                recipients_encrypted: row.get(3)?,
                body_encrypted: row.get(4)?,
                timestamp: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                is_read: row.get::<_, i32>(6)? != 0,
                folder: row.get(7)?,
                encryption_nonce: row.get(8)?,
            })
        })?;

        let mut emails = Vec::new();
        for row in rows {
            emails.push(row?);
        }
        Ok(emails)
    }

    pub fn get_email_count_by_folder(&self, folder: &str) -> Result<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM emails WHERE folder = ?1",
            params![folder],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }

    pub fn get_emails_by_folder_paginated(
        &self,
        folder: &str,
        offset: usize,
        limit: usize,
    ) -> Result<Vec<EncryptedEmail>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, subject_encrypted, sender_encrypted, recipients_encrypted,
                    body_encrypted, timestamp, is_read, folder, encryption_nonce
             FROM emails WHERE folder = ?1 ORDER BY timestamp DESC LIMIT ?2 OFFSET ?3",
        )?;

        let rows = stmt.query_map(params![folder, limit as i64, offset as i64], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(EncryptedEmail {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                subject_encrypted: row.get(1)?,
                sender_encrypted: row.get(2)?,
                recipients_encrypted: row.get(3)?,
                body_encrypted: row.get(4)?,
                timestamp: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                is_read: row.get::<_, i32>(6)? != 0,
                folder: row.get(7)?,
                encryption_nonce: row.get(8)?,
            })
        })?;

        let mut emails = Vec::new();
        for row in rows {
            emails.push(row?);
        }
        Ok(emails)
    }

    pub fn get_email_by_id(&self, id: Uuid) -> Result<Option<EncryptedEmail>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, subject_encrypted, sender_encrypted, recipients_encrypted,
                    body_encrypted, timestamp, is_read, folder, encryption_nonce
             FROM emails WHERE id = ?1",
        )?;

        let mut rows = stmt.query(params![id.to_string()])?;

        if let Some(row) = rows.next()? {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(Some(EncryptedEmail {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                subject_encrypted: row.get(1)?,
                sender_encrypted: row.get(2)?,
                recipients_encrypted: row.get(3)?,
                body_encrypted: row.get(4)?,
                timestamp: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                is_read: row.get::<_, i32>(6)? != 0,
                folder: row.get(7)?,
                encryption_nonce: row.get(8)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn mark_email_read(&self, id: Uuid, is_read: bool) -> Result<()> {
        self.conn.execute(
            "UPDATE emails SET is_read = ?1 WHERE id = ?2",
            params![is_read as i32, id.to_string()],
        )?;
        Ok(())
    }

    pub fn delete_email(&self, id: Uuid) -> Result<()> {
        self.conn.execute(
            "DELETE FROM emails WHERE id = ?1",
            params![id.to_string()],
        )?;
        Ok(())
    }

    pub fn save_keypair(&self, keypair: &KeyPair) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO keypairs 
             (id, name, email, public_key_armored, private_key_armored, created_at, fingerprint)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                keypair.id.to_string(),
                keypair.name,
                keypair.email,
                keypair.public_key_armored,
                keypair.private_key_armored,
                keypair.created_at.to_rfc3339(),
                keypair.fingerprint,
            ],
        )?;
        Ok(())
    }

    pub fn get_keypairs(&self) -> Result<Vec<KeyPair>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, email, public_key_armored, private_key_armored, created_at, fingerprint
             FROM keypairs ORDER BY created_at DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(KeyPair {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                name: row.get(1)?,
                email: row.get(2)?,
                public_key_armored: row.get(3)?,
                private_key_armored: row.get(4)?,
                created_at: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                fingerprint: row.get(6)?,
            })
        })?;

        let mut keypairs = Vec::new();
        for row in rows {
            keypairs.push(row?);
        }
        Ok(keypairs)
    }

    pub fn delete_keypair(&self, id: Uuid) -> Result<()> {
        self.conn.execute(
            "DELETE FROM keypairs WHERE id = ?1",
            params![id.to_string()],
        )?;
        Ok(())
    }

    pub fn save_public_key(&self, key: &PublicKey) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO public_keys 
             (id, name, email, public_key_armored, fingerprint, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                key.id.to_string(),
                key.name,
                key.email,
                key.public_key_armored,
                key.fingerprint,
                key.created_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_public_keys(&self) -> Result<Vec<PublicKey>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, email, public_key_armored, fingerprint, created_at
             FROM public_keys ORDER BY created_at DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(PublicKey {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                name: row.get(1)?,
                email: row.get(2)?,
                public_key_armored: row.get(3)?,
                fingerprint: row.get(4)?,
                created_at: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
            })
        })?;

        let mut keys = Vec::new();
        for row in rows {
            keys.push(row?);
        }
        Ok(keys)
    }

    pub fn delete_public_key(&self, id: Uuid) -> Result<()> {
        self.conn.execute(
            "DELETE FROM public_keys WHERE id = ?1",
            params![id.to_string()],
        )?;
        Ok(())
    }

    pub fn get_public_key_by_email(&self, email: &str) -> Result<Option<PublicKey>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, email, public_key_armored, fingerprint, created_at
             FROM public_keys WHERE email = ?1 LIMIT 1",
        )?;

        let mut rows = stmt.query(params![email])?;

        if let Some(row) = rows.next()? {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(Some(PublicKey {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                name: row.get(1)?,
                email: row.get(2)?,
                public_key_armored: row.get(3)?,
                fingerprint: row.get(4)?,
                created_at: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
            }))
        } else {
            Ok(None)
        }
    }

    pub fn save_account(&self, account: &MailAccount) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO accounts 
             (id, name, email, imap_server, imap_port, smtp_server, smtp_port,
              username, password_encrypted, password_nonce, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                account.id.to_string(),
                account.name,
                account.email,
                account.imap_server,
                account.imap_port as i32,
                account.smtp_server,
                account.smtp_port as i32,
                account.username,
                account.password_encrypted,
                account.password_nonce,
                account.created_at.to_rfc3339(),
            ],
        )?;
        Ok(())
    }

    pub fn get_accounts(&self) -> Result<Vec<MailAccount>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, name, email, imap_server, imap_port, smtp_server, smtp_port,
                    username, password_encrypted, password_nonce, created_at
             FROM accounts ORDER BY created_at DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(10)?;
            Ok(MailAccount {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                name: row.get(1)?,
                email: row.get(2)?,
                imap_server: row.get(3)?,
                imap_port: row.get::<_, i32>(4)? as u16,
                smtp_server: row.get(5)?,
                smtp_port: row.get::<_, i32>(6)? as u16,
                username: row.get(7)?,
                password_encrypted: row.get(8)?,
                password_nonce: row.get(9)?,
                created_at: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
            })
        })?;

        let mut accounts = Vec::new();
        for row in rows {
            accounts.push(row?);
        }
        Ok(accounts)
    }

    pub fn delete_account(&self, id: Uuid) -> Result<()> {
        self.conn.execute(
            "DELETE FROM accounts WHERE id = ?1",
            params![id.to_string()],
        )?;
        Ok(())
    }

    pub fn get_all_encrypted_emails(&self) -> Result<Vec<EncryptedEmail>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, subject_encrypted, sender_encrypted, recipients_encrypted,
                    body_encrypted, timestamp, is_read, folder, encryption_nonce
             FROM emails ORDER BY timestamp DESC",
        )?;

        let rows = stmt.query_map([], |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(EncryptedEmail {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                subject_encrypted: row.get(1)?,
                sender_encrypted: row.get(2)?,
                recipients_encrypted: row.get(3)?,
                body_encrypted: row.get(4)?,
                timestamp: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                is_read: row.get::<_, i32>(6)? != 0,
                folder: row.get(7)?,
                encryption_nonce: row.get(8)?,
            })
        })?;

        let mut emails = Vec::new();
        for row in rows {
            emails.push(row?);
        }
        Ok(emails)
    }

    pub fn get_emails_by_ids(&self, ids: &[Uuid]) -> Result<Vec<EncryptedEmail>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }

        let placeholders: Vec<String> = ids.iter().enumerate().map(|(i, _)| format!("?{}", i + 1)).collect();
        let query = format!(
            "SELECT id, subject_encrypted, sender_encrypted, recipients_encrypted,
                    body_encrypted, timestamp, is_read, folder, encryption_nonce
             FROM emails WHERE id IN ({}) ORDER BY timestamp DESC",
            placeholders.join(", ")
        );

        let id_strings: Vec<String> = ids.iter().map(|id| id.to_string()).collect();
        let params: Vec<&dyn rusqlite::ToSql> = id_strings.iter().map(|s| s as &dyn rusqlite::ToSql).collect();

        let mut stmt = self.conn.prepare(&query)?;
        let rows = stmt.query_map(params.as_slice(), |row| {
            let id_str: String = row.get(0)?;
            let timestamp_str: String = row.get(5)?;
            Ok(EncryptedEmail {
                id: Uuid::parse_str(&id_str).unwrap_or_default(),
                subject_encrypted: row.get(1)?,
                sender_encrypted: row.get(2)?,
                recipients_encrypted: row.get(3)?,
                body_encrypted: row.get(4)?,
                timestamp: DateTime::parse_from_rfc3339(&timestamp_str)
                    .map(|dt| dt.with_timezone(&Utc))
                    .unwrap_or_else(|_| Utc::now()),
                is_read: row.get::<_, i32>(6)? != 0,
                folder: row.get(7)?,
                encryption_nonce: row.get(8)?,
            })
        })?;

        let mut emails = Vec::new();
        for row in rows {
            emails.push(row?);
        }
        Ok(emails)
    }

    pub fn get_total_email_count(&self) -> Result<usize> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM emails",
            [],
            |row| row.get(0),
        )?;
        Ok(count as usize)
    }
}
