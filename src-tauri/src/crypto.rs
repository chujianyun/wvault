use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use argon2::{Algorithm, Argon2, Params, Version};
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::{Digest, Sha256};
use thiserror::Error;
use x25519_dalek::{PublicKey, StaticSecret};

pub const VAULT_MAGIC: &[u8; 4] = b"WVLT";
pub const VAULT_VERSION: u8 = 1;
pub const DROP_MAGIC: &[u8; 4] = b"WDRP";
pub const DROP_VERSION: u8 = 1;
pub const NONCE_LEN: usize = 12;
pub const SALT_LEN: usize = 16;

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("密钥派生失败: {0}")]
    Kdf(String),
    #[error("加密失败")]
    Encrypt,
    #[error("解密失败（密码错误或数据已损坏）")]
    Decrypt,
    #[error("密文格式无效")]
    InvalidFormat,
}

pub fn random_bytes<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    OsRng.fill_bytes(&mut out);
    out
}

/// Derive a 256-bit key-encryption key (KEK) from the 3-number dial combination
/// and optional passphrase using Argon2id.
pub fn derive_kek(combo: [u8; 3], passphrase: &str, salt: &[u8; SALT_LEN]) -> Result<[u8; 32], CryptoError> {
    let material = format!(
        "WVAULT-V1:{:02}-{:02}-{:02}:{}",
        combo[0] % 100,
        combo[1] % 100,
        combo[2] % 100,
        passphrase.trim()
    );
    let params = Params::new(19_456, 2, 1, Some(32))
        .map_err(|e| CryptoError::Kdf(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = [0u8; 32];
    argon2
        .hash_password_into(material.as_bytes(), salt, &mut out)
        .map_err(|e| CryptoError::Kdf(e.to_string()))?;
    Ok(out)
}

/// Derive a 256-bit recovery KEK from the user-defined security question answer
/// using normalized matching (trimmed + lowercase) and Argon2id.
pub fn derive_recovery_kek(answer: &str, salt: &[u8; SALT_LEN]) -> Result<[u8; 32], CryptoError> {
    let normalized = answer.trim().to_lowercase();
    let material = format!("WVAULT-RECOVERY-V1:{}", normalized);
    let params = Params::new(19_456, 2, 1, Some(32))
        .map_err(|e| CryptoError::Kdf(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut out = [0u8; 32];
    argon2
        .hash_password_into(material.as_bytes(), salt, &mut out)
        .map_err(|e| CryptoError::Kdf(e.to_string()))?;
    Ok(out)
}

/// Encrypt bytes with AES-256-GCM:
/// Layout: "WVLT" (4) + version (1) + nonce (12) + ciphertext+tag
pub fn encrypt_bytes(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| CryptoError::Encrypt)?;
    let nonce_bytes = random_bytes::<NONCE_LEN>();
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = cipher
        .encrypt(nonce, plaintext)
        .map_err(|_| CryptoError::Encrypt)?;

    let mut out = Vec::with_capacity(4 + 1 + NONCE_LEN + ct.len());
    out.extend_from_slice(VAULT_MAGIC);
    out.push(VAULT_VERSION);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Decrypt a WVLT AES-256-GCM blob.
pub fn decrypt_bytes(key: &[u8; 32], blob: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let header_len = 4 + 1 + NONCE_LEN;
    if blob.len() < header_len + 16 {
        return Err(CryptoError::InvalidFormat);
    }
    if &blob[0..4] != VAULT_MAGIC || blob[4] != VAULT_VERSION {
        return Err(CryptoError::InvalidFormat);
    }
    let nonce = Nonce::from_slice(&blob[5..5 + NONCE_LEN]);
    let ct = &blob[header_len..];
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| CryptoError::Decrypt)?;
    cipher.decrypt(nonce, ct).map_err(|_| CryptoError::Decrypt)
}

/// Generate a persistent X25519 keypair for zero-knowledge locked Night Drop sealing.
/// Returns (public_key_bytes, secret_key_bytes).
pub fn generate_x25519_keypair() -> ([u8; 32], [u8; 32]) {
    let secret = StaticSecret::random_from_rng(OsRng);
    let public = PublicKey::from(&secret);
    (public.to_bytes(), secret.to_bytes())
}

fn derive_drop_aes_key(shared_secret: &[u8; 32], eph_pub: &[u8; 32]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(b"WVAULT-NIGHT-DROP-V1");
    hasher.update(shared_secret);
    hasher.update(eph_pub);
    let digest = hasher.finalize();
    let mut key = [0u8; 32];
    key.copy_from_slice(&digest);
    key
}

/// Seal a payload using only the vault's public key (safe can be completely locked).
/// Layout: "WDRP" (4) + version (1) + eph_pub (32) + nonce (12) + ciphertext+tag
pub fn seal_night_drop(vault_pubkey: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let eph_secret = StaticSecret::random_from_rng(OsRng);
    let eph_public = PublicKey::from(&eph_secret);
    let eph_pub_bytes = eph_public.to_bytes();

    let recipient_pub = PublicKey::from(*vault_pubkey);
    let shared = eph_secret.diffie_hellman(&recipient_pub);
    let aes_key = derive_drop_aes_key(shared.as_bytes(), &eph_pub_bytes);

    let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| CryptoError::Encrypt)?;
    let nonce_bytes = random_bytes::<NONCE_LEN>();
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = cipher
        .encrypt(nonce, plaintext)
        .map_err(|_| CryptoError::Encrypt)?;

    let mut out = Vec::with_capacity(4 + 1 + 32 + NONCE_LEN + ct.len());
    out.extend_from_slice(DROP_MAGIC);
    out.push(DROP_VERSION);
    out.extend_from_slice(&eph_pub_bytes);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ct);
    Ok(out)
}

/// Open a sealed Night Drop blob using the unlocked vault's X25519 private key.
pub fn open_night_drop(vault_privkey: &[u8; 32], blob: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let header_len = 4 + 1 + 32 + NONCE_LEN;
    if blob.len() < header_len + 16 {
        return Err(CryptoError::InvalidFormat);
    }
    if &blob[0..4] != DROP_MAGIC || blob[4] != DROP_VERSION {
        return Err(CryptoError::InvalidFormat);
    }
    let mut eph_pub_bytes = [0u8; 32];
    eph_pub_bytes.copy_from_slice(&blob[5..37]);
    let nonce = Nonce::from_slice(&blob[37..37 + NONCE_LEN]);
    let ct = &blob[header_len..];

    let secret = StaticSecret::from(*vault_privkey);
    let eph_pub = PublicKey::from(eph_pub_bytes);
    let shared = secret.diffie_hellman(&eph_pub);
    let aes_key = derive_drop_aes_key(shared.as_bytes(), &eph_pub_bytes);

    let cipher = Aes256Gcm::new_from_slice(&aes_key).map_err(|_| CryptoError::Decrypt)?;
    cipher.decrypt(nonce, ct).map_err(|_| CryptoError::Decrypt)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_aes_and_tamper_detection() {
        let salt = random_bytes::<SALT_LEN>();
        let key = derive_kek([15, 40, 75], "secret-pass", &salt).unwrap();
        let data = b"top secret financial ledger 2026".to_vec();
        let enc = encrypt_bytes(&key, &data).unwrap();
        assert_eq!(&enc[0..4], VAULT_MAGIC);

        let dec = decrypt_bytes(&key, &enc).unwrap();
        assert_eq!(dec, data);

        // Wrong combo fails
        let wrong_key = derive_kek([15, 40, 76], "secret-pass", &salt).unwrap();
        assert!(decrypt_bytes(&wrong_key, &enc).is_err());

        // Tampered byte fails GCM tag verification
        let mut tampered = enc.clone();
        let last = tampered.len() - 1;
        tampered[last] ^= 0xAA;
        assert!(decrypt_bytes(&key, &tampered).is_err());
    }

    #[test]
    fn night_drop_x25519_seal_and_open() {
        let (pub_k, priv_k) = generate_x25519_keypair();
        let payload = b"dropped while vault was completely locked";
        let sealed = seal_night_drop(&pub_k, payload).unwrap();
        assert_eq!(&sealed[0..4], DROP_MAGIC);

        let opened = open_night_drop(&priv_k, &sealed).unwrap();
        assert_eq!(opened, payload);

        let (_, other_priv) = generate_x25519_keypair();
        assert!(open_night_drop(&other_priv, &sealed).is_err());
    }

    #[test]
    fn recovery_kek_normalizes_answer() {
        let salt = random_bytes::<SALT_LEN>();
        let k1 = derive_recovery_kek("  豆豆  ", &salt).unwrap();
        let k2 = derive_recovery_kek("豆豆", &salt).unwrap();
        assert_eq!(k1, k2);

        let k3 = derive_recovery_kek("  AbC-123 ", &salt).unwrap();
        let k4 = derive_recovery_kek("abc-123", &salt).unwrap();
        assert_eq!(k3, k4);

        let k_wrong = derive_recovery_kek("xyz", &salt).unwrap();
        assert_ne!(k3, k_wrong);
    }
}
