#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use dioxus::prelude::*;
use secure_mail_client::ui::App;

fn main() {
    env_logger::init();
    log::info!("Starting SecureMail Client...");
    launch(App);
}

#[cfg(test)]
mod tests {
    use secure_mail_client::crypto::CryptoService;
    use secure_mail_client::models::{Email, PublicKey};
    use chrono::Utc;
    use uuid::Uuid;

    #[test]
    fn test_full_email_workflow() {
        let keypair = CryptoService::generate_keypair(
            "Test User",
            "test@example.com",
            "mypassword123",
        )
        .unwrap();

        assert!(!keypair.public_key_armored.is_empty());
        assert!(!keypair.private_key_armored.is_empty());
        assert!(!keypair.fingerprint.is_empty());

        let pub_key = PublicKey {
            id: Uuid::new_v4(),
            name: keypair.name.clone(),
            email: keypair.email.clone(),
            public_key_armored: keypair.public_key_armored.clone(),
            fingerprint: keypair.fingerprint.clone(),
            created_at: Utc::now(),
        };

        let email = Email {
            id: Uuid::new_v4(),
            subject: "Test Subject".to_string(),
            sender: "sender@example.com".to_string(),
            recipients: vec!["test@example.com".to_string()],
            body: "This is a test email body with secret content.".to_string(),
            timestamp: Utc::now(),
            is_read: false,
            is_encrypted: false,
            folder: "INBOX".to_string(),
        };

        let encrypted = CryptoService::encrypt_email(&email, &pub_key).unwrap();
        assert!(!encrypted.subject_encrypted.is_empty());
        assert!(!encrypted.body_encrypted.is_empty());

        let decrypted =
            CryptoService::decrypt_email(&encrypted, &keypair, "mypassword123").unwrap();
        assert_eq!(decrypted.subject, email.subject);
        assert_eq!(decrypted.sender, email.sender);
        assert_eq!(decrypted.body, email.body);
        assert_eq!(decrypted.recipients, email.recipients);
        assert!(decrypted.is_encrypted);
    }

    #[test]
    fn test_keypair_import_export() {
        let keypair = CryptoService::generate_keypair(
            "Export Test",
            "export@test.com",
            "exportpass",
        )
        .unwrap();

        let imported =
            CryptoService::import_keypair(&keypair.private_key_armored, "exportpass").unwrap();

        assert_eq!(keypair.fingerprint, imported.fingerprint);
    }

    #[test]
    fn test_symmetric_encryption() {
        let data = "Hello, World!";
        let salt = CryptoService::generate_salt();
        let key = CryptoService::derive_key_from_passphrase("password", &salt);

        let (encrypted, nonce) = CryptoService::encrypt_symmetric(data, &key).unwrap();
        let decrypted = CryptoService::decrypt_symmetric(&encrypted, &nonce, &key).unwrap();

        assert_eq!(data, decrypted);
    }
}
