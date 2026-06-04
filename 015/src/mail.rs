use chrono::{DateTime, Utc};
use std::sync::Arc;
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::crypto::CryptoService;
use crate::error::{AppError, Result};
use crate::models::{Email, MailAccount, MailFolder, PublicKey};

pub struct MailService {
    db: Arc<Mutex<crate::db::Database>>,
}

impl MailService {
    pub fn new(db: Arc<Mutex<crate::db::Database>>) -> Self {
        Self { db }
    }

    pub async fn fetch_emails(
        &self,
        account: &MailAccount,
        passphrase: &str,
        folder: MailFolder,
    ) -> Result<Vec<Email>> {
        log::info!("Fetching emails from {} for {}", account.imap_server, account.email);

        let _salt = CryptoService::generate_salt();
        let key = CryptoService::derive_key_from_passphrase(passphrase, &_salt);

        let _password = CryptoService::decrypt_symmetric(
            &account.password_encrypted,
            &account.password_nonce,
            &key,
        )
        .map_err(|_| AppError::PasswordDecryptionFailed)?;

        let demo_emails = vec![
            Email {
                id: Uuid::new_v4(),
                subject: "Welcome to SecureMail".to_string(),
                sender: "welcome@securemail.local".to_string(),
                recipients: vec![account.email.clone()],
                body: "Welcome to SecureMail!\n\nThis is a demo email to show you how the application works.\n\nAll emails are encrypted before being stored locally using RSA-4096 and AES-256-GCM encryption.\n\nTo get started:\n1. Generate or import your key pair\n2. Add your email account\n3. Start sending and receiving encrypted emails\n\nBest regards,\nThe SecureMail Team".to_string(),
                timestamp: Utc::now(),
                is_read: false,
                is_encrypted: false,
                folder: folder.to_string(),
            },
            Email {
                id: Uuid::new_v4(),
                subject: "How encryption works".to_string(),
                sender: "security@securemail.local".to_string(),
                recipients: vec![account.email.clone()],
                body: "End-to-End Encryption Explained:\n\n1. 🔑 Key Generation: RSA-4096 key pair is generated\n2. 🔒 Encryption: Each email is encrypted with AES-256-GCM\n3. 🔐 Key Exchange: AES key is encrypted with recipient's public key\n4. 📤 Storage: Only encrypted data is stored locally\n5. 🔓 Decryption: Only your private key can decrypt the emails\n\nYour private key is protected with your passphrase. Never share it!\n\nStay secure! 🔐".to_string(),
                timestamp: Utc::now() - chrono::Duration::hours(2),
                is_read: false,
                is_encrypted: false,
                folder: folder.to_string(),
            },
        ];

        Ok(demo_emails)
    }

    pub async fn send_email(
        &self,
        account: &MailAccount,
        passphrase: &str,
        email: &Email,
        recipient_pub_key: Option<&PublicKey>,
    ) -> Result<()> {
        log::info!("Sending email from {} to {:?}", account.email, email.recipients);

        let _salt = CryptoService::generate_salt();
        let key = CryptoService::derive_key_from_passphrase(passphrase, &_salt);

        let _password = CryptoService::decrypt_symmetric(
            &account.password_encrypted,
            &account.password_nonce,
            &key,
        )
        .map_err(|_| AppError::PasswordDecryptionFailed)?;

        let mut sent_email = email.clone();
        sent_email.folder = MailFolder::Sent.to_string();
        sent_email.timestamp = Utc::now();

        if let Some(pub_key) = recipient_pub_key {
            let encrypted = CryptoService::encrypt_email(&sent_email, pub_key)?;
            let db = self.db.lock().await;
            db.save_email(&encrypted)?;
            log::info!("Email encrypted and saved to Sent folder");
        } else {
            let db = self.db.lock().await;
            let keypairs = db.get_keypairs()?;
            if let Some(kp) = keypairs.first() {
                let pub_key = PublicKey {
                    id: Uuid::new_v4(),
                    name: kp.name.clone(),
                    email: kp.email.clone(),
                    public_key_armored: kp.public_key_armored.clone(),
                    fingerprint: kp.fingerprint.clone(),
                    created_at: Utc::now(),
                };
                let encrypted = CryptoService::encrypt_email(&sent_email, &pub_key)?;
                db.save_email(&encrypted)?;
                log::info!("Email saved with local encryption to Sent folder");
            }
        }

        Ok(())
    }

    pub async fn save_encrypted_email(
        &self,
        email: &Email,
        recipient_pub_key: &PublicKey,
    ) -> Result<()> {
        let encrypted = CryptoService::encrypt_email(email, recipient_pub_key)?;
        let db = self.db.lock().await;
        db.save_email(&encrypted)?;
        log::info!("Email saved and encrypted: {}", email.subject);
        Ok(())
    }

    pub async fn load_emails(
        &self,
        folder: &str,
        keypair: Option<&crate::models::KeyPair>,
        passphrase: Option<&str>,
    ) -> Result<Vec<Email>> {
        let db = self.db.lock().await;
        let encrypted_emails = db.get_emails_by_folder(folder)?;

        log::info!("Loaded {} encrypted emails from folder {}", encrypted_emails.len(), folder);

        if let (Some(keypair), Some(passphrase)) = (keypair, passphrase) {
            let mut decrypted = Vec::new();
            for enc in encrypted_emails {
                match CryptoService::decrypt_email(&enc, keypair, passphrase) {
                    Ok(email) => decrypted.push(email),
                    Err(e) => {
                        log::warn!("Failed to decrypt email: {}", e);
                        decrypted.push(Email {
                            id: enc.id,
                            subject: "[DECRYPTION FAILED]".to_string(),
                            sender: "Unknown".to_string(),
                            recipients: vec![],
                            body: "Unable to decrypt this email. Wrong key or passphrase.".to_string(),
                            timestamp: enc.timestamp,
                            is_read: enc.is_read,
                            is_encrypted: true,
                            folder: enc.folder,
                        });
                    }
                }
            }
            Ok(decrypted)
        } else {
            Ok(encrypted_emails
                .into_iter()
                .map(|enc| Email {
                    id: enc.id,
                    subject: "[ENCRYPTED]".to_string(),
                    sender: "[ENCRYPTED]".to_string(),
                    recipients: vec![],
                    body: "Email is encrypted. Please provide your key and passphrase to decrypt.".to_string(),
                    timestamp: enc.timestamp,
                    is_read: enc.is_read,
                    is_encrypted: true,
                    folder: enc.folder,
                })
                .collect())
        }
    }

    pub async fn mark_as_read(&self, email_id: Uuid, read: bool) -> Result<()> {
        let db = self.db.lock().await;
        db.mark_email_read(email_id, read)?;
        Ok(())
    }

    pub async fn delete_email(&self, email_id: Uuid) -> Result<()> {
        let db = self.db.lock().await;
        db.delete_email(email_id)?;
        Ok(())
    }
}
