use base64::Engine;
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use std::path::Path;

const ENC_PREFIX: &str = "enc:v1:";

/// Handles transparent AES-256-GCM authenticated encryption at rest for stored
/// OAuth tokens and IMAP/SMTP passwords, backed by a per-device 256-bit key file.
pub struct SecretCipher {
    key: LessSafeKey,
    rng: SystemRandom,
}

impl SecretCipher {
    pub fn load_or_create(data_dir: &Path) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir)
            .map_err(|e| format!("Failed creating key dir: {e}"))?;
        let key_path = data_dir.join(".horizon_secret.key");
        let rng = SystemRandom::new();

        let key_bytes: [u8; 32] = if key_path.exists() {
            let raw = std::fs::read(&key_path)
                .map_err(|e| format!("Failed reading secret key file: {e}"))?;
            if raw.len() == 32 {
                let mut arr = [0u8; 32];
                arr.copy_from_slice(&raw);
                arr
            } else {
                Self::generate_and_save_key(&rng, &key_path)?
            }
        } else {
            Self::generate_and_save_key(&rng, &key_path)?
        };

        let unbound = UnboundKey::new(&AES_256_GCM, &key_bytes)
            .map_err(|_| "Failed initializing AES-256-GCM key".to_string())?;
        Ok(Self {
            key: LessSafeKey::new(unbound),
            rng,
        })
    }

    pub fn ephemeral() -> Self {
        let rng = SystemRandom::new();
        let mut key_bytes = [0u8; 32];
        let _ = rng.fill(&mut key_bytes);
        let unbound = UnboundKey::new(&AES_256_GCM, &key_bytes).expect("valid key");
        Self {
            key: LessSafeKey::new(unbound),
            rng,
        }
    }

    fn generate_and_save_key(rng: &SystemRandom, key_path: &Path) -> Result<[u8; 32], String> {
        let mut key_bytes = [0u8; 32];
        rng.fill(&mut key_bytes)
            .map_err(|_| "Failed generating random encryption key".to_string())?;
        std::fs::write(key_path, key_bytes)
            .map_err(|e| format!("Failed writing secret key file: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(key_path, std::fs::Permissions::from_mode(0o600));
        }
        Ok(key_bytes)
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<String, String> {
        if plaintext.is_empty() {
            return Ok(String::new());
        }
        if plaintext.starts_with(ENC_PREFIX) {
            return Ok(plaintext.to_string());
        }
        let mut nonce_bytes = [0u8; NONCE_LEN];
        self.rng
            .fill(&mut nonce_bytes)
            .map_err(|_| "Failed generating nonce".to_string())?;
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);

        let mut in_out = plaintext.as_bytes().to_vec();
        self.key
            .seal_in_place_append_tag(nonce, Aad::empty(), &mut in_out)
            .map_err(|_| "Encryption failed".to_string())?;

        let mut combined = Vec::with_capacity(NONCE_LEN + in_out.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&in_out);
        Ok(format!(
            "{ENC_PREFIX}{}",
            base64::engine::general_purpose::STANDARD.encode(combined)
        ))
    }

    pub fn decrypt(&self, stored: &str) -> String {
        if !stored.starts_with(ENC_PREFIX) {
            // Transparent backward compatibility for pre-encryption plaintext records
            return stored.to_string();
        }
        let b64 = &stored[ENC_PREFIX.len()..];
        let Ok(mut combined) = base64::engine::general_purpose::STANDARD.decode(b64) else {
            return stored.to_string();
        };
        if combined.len() <= NONCE_LEN {
            return stored.to_string();
        }
        let mut nonce_bytes = [0u8; NONCE_LEN];
        nonce_bytes.copy_from_slice(&combined[..NONCE_LEN]);
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);
        let ciphertext = &mut combined[NONCE_LEN..];
        match self.key.open_in_place(nonce, Aad::empty(), ciphertext) {
            Ok(plain) => String::from_utf8(plain.to_vec()).unwrap_or_default(),
            Err(_) => String::new(),
        }
    }

    pub fn encrypt_opt(&self, value: Option<&str>) -> Result<Option<String>, String> {
        match value {
            Some(v) if !v.is_empty() => Ok(Some(self.encrypt(v)?)),
            _ => Ok(None),
        }
    }

    pub fn decrypt_opt(&self, value: Option<String>) -> Option<String> {
        value.map(|v| self.decrypt(&v)).filter(|v| !v.is_empty())
    }
}
