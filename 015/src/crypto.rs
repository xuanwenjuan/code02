use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use chrono::Utc;
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use uuid::Uuid;

use crate::error::{AppError, Result};
use crate::models::{Email, EncryptedEmail, KeyPair, PublicKey};

const NONCE_LENGTH: usize = 12;
const AES_KEY_LENGTH: usize = 32;

pub struct CryptoService;

impl CryptoService {
    pub fn generate_keypair(name: &str, email: &str, passphrase: &str) -> Result<KeyPair> {
        use rsa::{RsaPrivateKey, RsaPublicKey};

        let mut rng = rand::thread_rng();
        let bits = 4096;
        let private_key = RsaPrivateKey::new(&mut rng, bits)?;
        let public_key = RsaPublicKey::from(&private_key);

        let private_der = private_key.to_pkcs1_der()?;
        let public_der = public_key.to_pkcs1_der()?;

        let salt = Self::generate_salt();
        let key = Self::derive_key_from_passphrase(passphrase, &salt);

        let (priv_enc, priv_nonce) = Self::encrypt_symmetric(
            &STANDARD.encode(private_der.as_bytes()),
            &key,
        )?;

        let mut priv_key_armored = String::new();
        priv_key_armored.push_str("-----BEGIN ENCRYPTED PRIVATE KEY-----\n");
        priv_key_armored.push_str(&format!("Salt: {}\n", STANDARD.encode(&salt)));
        priv_key_armored.push_str(&format!("Nonce: {}\n", STANDARD.encode(&priv_nonce)));
        priv_key_armored.push_str(&STANDARD.encode(&priv_enc));
        priv_key_armored.push_str("\n-----END ENCRYPTED PRIVATE KEY-----\n");

        let pub_key_armored = Self::armor_public_key(&public_der);

        let fingerprint = Self::compute_fingerprint(public_der.as_bytes());

        Ok(KeyPair {
            id: Uuid::new_v4(),
            name: name.to_string(),
            email: email.to_string(),
            public_key_armored: pub_key_armored,
            private_key_armored: priv_key_armored,
            created_at: Utc::now(),
            fingerprint,
        })
    }

    fn armor_public_key(der_data: &[u8]) -> String {
        let mut armored = String::new();
        armored.push_str("-----BEGIN RSA PUBLIC KEY-----\n");
        let encoded = STANDARD.encode(der_data);
        for chunk in encoded.as_bytes().chunks(64) {
            armored.push_str(&String::from_utf8_lossy(chunk));
            armored.push('\n');
        }
        armored.push_str("-----END RSA PUBLIC KEY-----\n");
        armored
    }

    fn dearmor_public_key(armored: &str) -> Result<Vec<u8>> {
        let content = armored
            .lines()
            .filter(|l| !l.starts_with("-----") && !l.is_empty())
            .collect::<String>();
        Ok(STANDARD.decode(&content)?)
    }

    fn compute_fingerprint(data: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(data);
        let result = hasher.finalize();
        hex::encode(result)
    }

    pub fn export_keypair(keypair: &KeyPair, path: PathBuf) -> Result<()> {
        let content = format!(
            "--- PUBLIC KEY ---\n{}\n--- PRIVATE KEY ---\n{}",
            keypair.public_key_armored, keypair.private_key_armored
        );
        std::fs::write(path, content)?;
        Ok(())
    }

    pub fn export_public_key(key: &PublicKey, path: PathBuf) -> Result<()> {
        std::fs::write(path, &key.public_key_armored)?;
        Ok(())
    }

    pub fn import_public_key(armored: &str, name: Option<&str>, email: Option<&str>) -> Result<PublicKey> {
        let der_bytes = Self::dearmor_public_key(armored)?;
        let fingerprint = Self::compute_fingerprint(&der_bytes);

        Ok(PublicKey {
            id: Uuid::new_v4(),
            name: name.unwrap_or("").to_string(),
            email: email.unwrap_or("").to_string(),
            public_key_armored: armored.to_string(),
            fingerprint,
            created_at: Utc::now(),
        })
    }

    pub fn import_keypair(armored: &str, passphrase: &str) -> Result<KeyPair> {
        let mut lines = armored.lines();
        let mut in_private = false;
        let mut salt_b64 = String::new();
        let mut nonce_b64 = String::new();
        let mut enc_data = String::new();

        while let Some(line) = lines.next() {
            if line.contains("ENCRYPTED PRIVATE KEY") {
                in_private = true;
                continue;
            }
            if in_private && line.starts_with("Salt: ") {
                salt_b64 = line.trim_start_matches("Salt: ").to_string();
            }
            if in_private && line.starts_with("Nonce: ") {
                nonce_b64 = line.trim_start_matches("Nonce: ").to_string();
            }
            if in_private && !line.starts_with("Salt:") && !line.starts_with("Nonce:") && !line.starts_with("-----") && !line.is_empty() {
                enc_data.push_str(line);
            }
        }

        if salt_b64.is_empty() || nonce_b64.is_empty() || enc_data.is_empty() {
            return Err(AppError::CryptoError("Invalid key format".to_string()));
        }

        let salt = STANDARD.decode(&salt_b64)?;
        let nonce = STANDARD.decode(&nonce_b64)?;
        let enc_bytes = STANDARD.decode(&enc_data)?;

        let key = Self::derive_key_from_passphrase(passphrase, &salt);
        let decrypted = Self::decrypt_symmetric(&enc_bytes, &nonce, &key)?;
        let private_der = STANDARD.decode(&decrypted)?;

        use rsa::{RsaPrivateKey, RsaPublicKey};
        let private_key = RsaPrivateKey::from_pkcs1_der(&private_der)?;
        let public_key = RsaPublicKey::from(&private_key);
        let public_der = public_key.to_pkcs1_der()?;

        let fingerprint = Self::compute_fingerprint(public_der.as_bytes());
        let pub_key_armored = Self::armor_public_key(&public_der);

        Ok(KeyPair {
            id: Uuid::new_v4(),
            name: String::new(),
            email: String::new(),
            public_key_armored: pub_key_armored,
            private_key_armored: armored.to_string(),
            created_at: Utc::now(),
            fingerprint,
        })
    }

    pub fn encrypt_email(email: &Email, recipient_pub_key: &PublicKey) -> Result<EncryptedEmail> {
        use rsa::{Oaep, RsaPublicKey};

        let der_bytes = Self::dearmor_public_key(&recipient_pub_key.public_key_armored)?;
        let public_key = RsaPublicKey::from_pkcs1_der(&der_bytes)?;

        let padding = Oaep::new::<Sha256>();

        let mut rng = rand::thread_rng();
        let mut aes_key = [0u8; AES_KEY_LENGTH];
        rng.fill_bytes(&mut aes_key);

        let subj_enc = Self::encrypt_with_key(&email.subject, &aes_key, &public_key, padding)?;
        let sender_enc = Self::encrypt_with_key(&email.sender, &aes_key, &public_key, padding)?;
        let recipients_str = serde_json::to_string(&email.recipients)?;
        let recipients_enc = Self::encrypt_with_key(&recipients_str, &aes_key, &public_key, padding)?;
        let body_enc = Self::encrypt_with_key(&email.body, &aes_key, &public_key, padding)?;

        let mut combined_nonce = Vec::new();
        combined_nonce.extend_from_slice(&subj_enc.1);
        combined_nonce.extend_from_slice(&sender_enc.1);
        combined_nonce.extend_from_slice(&recipients_enc.1);
        combined_nonce.extend_from_slice(&body_enc.1);

        Ok(EncryptedEmail {
            id: email.id,
            subject_encrypted: subj_enc.0,
            sender_encrypted: sender_enc.0,
            recipients_encrypted: recipients_enc.0,
            body_encrypted: body_enc.0,
            timestamp: email.timestamp,
            is_read: email.is_read,
            folder: email.folder.clone(),
            encryption_nonce: combined_nonce,
        })
    }

    pub fn decrypt_email(
        encrypted: &EncryptedEmail,
        keypair: &KeyPair,
        passphrase: &str,
    ) -> Result<Email> {
        use rsa::{Oaep, RsaPrivateKey};

        let mut lines = keypair.private_key_armored.lines();
        let mut salt_b64 = String::new();
        let mut nonce_b64 = String::new();
        let mut enc_data = String::new();
        let mut in_private = false;

        while let Some(line) = lines.next() {
            if line.contains("ENCRYPTED PRIVATE KEY") {
                in_private = true;
                continue;
            }
            if in_private && line.starts_with("Salt: ") {
                salt_b64 = line.trim_start_matches("Salt: ").to_string();
            }
            if in_private && line.starts_with("Nonce: ") {
                nonce_b64 = line.trim_start_matches("Nonce: ").to_string();
            }
            if in_private && !line.starts_with("Salt:") && !line.starts_with("Nonce:") && !line.starts_with("-----") && !line.is_empty() {
                enc_data.push_str(line);
            }
        }

        let salt = STANDARD.decode(&salt_b64)?;
        let nonce = STANDARD.decode(&nonce_b64)?;
        let enc_bytes = STANDARD.decode(&enc_data)?;

        let key = Self::derive_key_from_passphrase(passphrase, &salt);
        let decrypted = Self::decrypt_symmetric(&enc_bytes, &nonce, &key)?;
        let private_der = STANDARD.decode(&decrypted)?;

        let private_key = RsaPrivateKey::from_pkcs1_der(&private_der)?;
        let padding = Oaep::new::<Sha256>();

        let nonce_len = NONCE_LENGTH;
        let subject_nonce = &encrypted.encryption_nonce[0..nonce_len];
        let sender_nonce = &encrypted.encryption_nonce[nonce_len..2 * nonce_len];
        let recipients_nonce = &encrypted.encryption_nonce[2 * nonce_len..3 * nonce_len];
        let body_nonce = &encrypted.encryption_nonce[3 * nonce_len..4 * nonce_len];

        let subject = Self::decrypt_with_key(
            &encrypted.subject_encrypted,
            subject_nonce,
            &private_key,
            padding,
        )?;
        let sender = Self::decrypt_with_key(
            &encrypted.sender_encrypted,
            sender_nonce,
            &private_key,
            padding,
        )?;
        let recipients_str = Self::decrypt_with_key(
            &encrypted.recipients_encrypted,
            recipients_nonce,
            &private_key,
            padding,
        )?;
        let body = Self::decrypt_with_key(
            &encrypted.body_encrypted,
            body_nonce,
            &private_key,
            padding,
        )?;

        let recipients: Vec<String> = serde_json::from_str(&recipients_str)?;

        Ok(Email {
            id: encrypted.id,
            subject,
            sender,
            recipients,
            body,
            timestamp: encrypted.timestamp,
            is_read: encrypted.is_read,
            is_encrypted: true,
            folder: encrypted.folder.clone(),
        })
    }

    fn encrypt_with_key(
        plaintext: &str,
        aes_key: &[u8],
        public_key: &rsa::RsaPublicKey,
        padding: rsa::Oaep<sha2::Sha256>,
    ) -> Result<(Vec<u8>, Vec<u8>)> {
        let mut rng = rand::thread_rng();
        let mut nonce_bytes = [0u8; NONCE_LENGTH];
        rng.fill_bytes(&mut nonce_bytes);

        let nonce = Nonce::from_slice(&nonce_bytes);
        let key = Key::<Aes256Gcm>::from_slice(aes_key);
        let cipher = Aes256Gcm::new(key);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| AppError::AesError(e.to_string()))?;

        let encrypted_aes_key = public_key.encrypt(&mut rng, padding, aes_key)?;

        let mut result = Vec::new();
        result.extend_from_slice(&(encrypted_aes_key.len() as u32).to_be_bytes());
        result.extend_from_slice(&encrypted_aes_key);
        result.extend_from_slice(&ciphertext);

        Ok((result, nonce_bytes.to_vec()))
    }

    fn decrypt_with_key(
        encrypted: &[u8],
        nonce: &[u8],
        private_key: &rsa::RsaPrivateKey,
        padding: rsa::Oaep<sha2::Sha256>,
    ) -> Result<String> {
        let key_len_bytes = encrypted.get(0..4)
            .ok_or_else(|| AppError::CryptoError("Invalid encrypted data".to_string()))?;
        let key_len = u32::from_be_bytes(key_len_bytes.try_into().unwrap()) as usize;

        let encrypted_key = encrypted.get(4..4 + key_len)
            .ok_or_else(|| AppError::CryptoError("Invalid encrypted data".to_string()))?;
        let ciphertext = encrypted.get(4 + key_len..)
            .ok_or_else(|| AppError::CryptoError("Invalid encrypted data".to_string()))?;

        let aes_key = private_key.decrypt(padding, encrypted_key)?;

        let nonce = Nonce::from_slice(nonce);
        let key = Key::<Aes256Gcm>::from_slice(&aes_key);
        let cipher = Aes256Gcm::new(key);
        let plaintext = cipher
            .decrypt(nonce, ciphertext)
            .map_err(|e| AppError::AesError(e.to_string()))?;

        Ok(String::from_utf8(plaintext)?)
    }

    pub fn encrypt_symmetric(data: &str, key: &[u8]) -> Result<(Vec<u8>, Vec<u8>)> {
        let mut rng = rand::thread_rng();
        let mut nonce_bytes = [0u8; NONCE_LENGTH];
        rng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);

        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
        let ciphertext = cipher
            .encrypt(nonce, data.as_bytes())
            .map_err(|e| AppError::AesError(e.to_string()))?;

        Ok((ciphertext, nonce_bytes.to_vec()))
    }

    pub fn decrypt_symmetric(encrypted: &[u8], nonce: &[u8], key: &[u8]) -> Result<String> {
        let nonce = Nonce::from_slice(nonce);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
        let plaintext = cipher
            .decrypt(nonce, encrypted)
            .map_err(|e| AppError::AesError(e.to_string()))?;
        Ok(String::from_utf8(plaintext)?)
    }

    pub fn derive_key_from_passphrase(passphrase: &str, salt: &[u8]) -> Vec<u8> {
        let mut hasher = Sha256::new();
        hasher.update(passphrase.as_bytes());
        hasher.update(salt);
        let result = hasher.finalize();
        result.to_vec()
    }

    pub fn generate_salt() -> Vec<u8> {
        let mut rng = rand::thread_rng();
        let mut salt = [0u8; 16];
        rng.fill_bytes(&mut salt);
        salt.to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    #[test]
    fn test_symmetric_encryption() {
        let data = "test data";
        let salt = CryptoService::generate_salt();
        let key = CryptoService::derive_key_from_passphrase("password", &salt);
        let (encrypted, nonce) = CryptoService::encrypt_symmetric(data, &key).unwrap();
        let decrypted = CryptoService::decrypt_symmetric(&encrypted, &nonce, &key).unwrap();
        assert_eq!(data, decrypted);
    }

    #[test]
    fn test_keypair_generation() {
        let keypair = CryptoService::generate_keypair("Test User", "test@example.com", "pass123").unwrap();
        assert!(!keypair.public_key_armored.is_empty());
        assert!(!keypair.private_key_armored.is_empty());
        assert!(!keypair.fingerprint.is_empty());
    }

    #[test]
    fn test_keypair_import_export() {
        let keypair = CryptoService::generate_keypair("Test", "test@test.com", "mypass").unwrap();

        let mut imported = CryptoService::import_keypair(&keypair.private_key_armored, "mypass").unwrap();
        imported.id = keypair.id;
        imported.created_at = keypair.created_at;

        assert_eq!(keypair.fingerprint, imported.fingerprint);
    }

    #[test]
    fn test_email_encryption_decryption() {
        let keypair = CryptoService::generate_keypair("Test", "test@test.com", "pass").unwrap();
        let pub_key = PublicKey {
            id: Uuid::new_v4(),
            name: "Test".to_string(),
            email: "test@test.com".to_string(),
            public_key_armored: keypair.public_key_armored.clone(),
            fingerprint: keypair.fingerprint.clone(),
            created_at: Utc::now(),
        };

        let email = Email {
            id: Uuid::new_v4(),
            subject: "Hello".to_string(),
            sender: "sender@test.com".to_string(),
            recipients: vec!["test@test.com".to_string()],
            body: "This is a secret message".to_string(),
            timestamp: Utc::now(),
            is_read: false,
            is_encrypted: false,
            folder: "INBOX".to_string(),
        };

        let encrypted = CryptoService::encrypt_email(&email, &pub_key).unwrap();
        let decrypted = CryptoService::decrypt_email(&encrypted, &keypair, "pass").unwrap();

        assert_eq!(email.subject, decrypted.subject);
        assert_eq!(email.sender, decrypted.sender);
        assert_eq!(email.body, decrypted.body);
        assert_eq!(email.recipients, decrypted.recipients);
    }
}
