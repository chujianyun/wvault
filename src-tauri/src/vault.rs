use crate::crypto::{
    decrypt_bytes, derive_kek, derive_recovery_kek, encrypt_bytes, generate_x25519_keypair,
    open_night_drop, random_bytes, seal_night_drop, CryptoError, SALT_LEN,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Cursor, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub const DEFAULT_REAL_COMBO: [u8; 3] = [15, 40, 75];
pub const DEFAULT_DECOY_COMBO: [u8; 3] = [0, 0, 0];

fn default_style() -> String {
    "bank".to_string()
}
fn default_sound_enabled() -> bool {
    true
}
fn default_sound_volume() -> f32 {
    0.88
}
fn default_auto_lock() -> u32 {
    60
}
fn default_deposit_mode() -> String {
    "move".to_string()
}
fn default_restore_mode() -> String {
    "original".to_string()
}
fn default_true() -> bool {
    true
}

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("序列化错误: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("{0}")]
    Crypto(#[from] CryptoError),
    #[error("压缩/解压目录失败: {0}")]
    Zip(String),
    #[error("保险箱当前处于锁定状态，请先开锁")]
    Locked,
    #[error("密码错误，门栓已锁死")]
    WrongCombo,
    #[error("恢复问题答案不正确，请重试")]
    WrongRecoveryAnswer,
    #[error("尚未配置自定义恢复问题")]
    RecoveryNotConfigured,
    #[error("需要选择还原目标目录")]
    DestRequired,
    #[error("诱饵金库不支持此操作")]
    DecoyRestricted,
    #[error("输入无效: {0}")]
    InvalidInput(String),
    #[error("文件不存在: {0}")]
    NotFound(String),
    #[error("状态锁异常")]
    Poisoned,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSettings {
    #[serde(default = "default_style", alias = "theme")]
    pub style: String, // "industrial" | "bank" | "braun" | "antique" | "cyber"
    #[serde(default = "default_sound_enabled")]
    pub sound_enabled: bool,
    #[serde(default = "default_sound_volume")]
    pub sound_volume: f32,
    #[serde(default = "default_auto_lock")]
    pub auto_lock_seconds: u32,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default = "default_deposit_mode")]
    pub deposit_mode: String, // "move" (default) | "copy"
    #[serde(default = "default_restore_mode")]
    pub restore_mode: String, // "original" (default) | "ask"
    #[serde(default = "default_true")]
    pub decoy_enabled: bool,
}

impl Default for VaultSettings {
    fn default() -> Self {
        Self {
            style: default_style(),
            sound_enabled: default_sound_enabled(),
            sound_volume: default_sound_volume(),
            auto_lock_seconds: default_auto_lock(),
            always_on_top: false,
            deposit_mode: default_deposit_mode(),
            restore_mode: default_restore_mode(),
            decoy_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SettingsPatch {
    pub style: Option<String>,
    pub sound_enabled: Option<bool>,
    pub sound_volume: Option<f32>,
    pub auto_lock_seconds: Option<u32>,
    pub always_on_top: Option<bool>,
    pub deposit_mode: Option<String>,
    pub restore_mode: Option<String>,
    pub decoy_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultConfig {
    version: u32,
    #[serde(default)]
    settings: VaultSettings,
    #[serde(default)]
    initialized: bool,
    #[serde(default)]
    has_custom_combo: bool,
    #[serde(default)]
    sealed_count_hint: usize,
    real_salt: String,
    real_wrapped_dek: String,
    decoy_salt: String,
    decoy_wrapped_dek: String,
    night_drop_pubkey: String,
    real_wrapped_nd_privkey: String,
    #[serde(default)]
    recovery_question: Option<String>,
    #[serde(default)]
    recovery_salt: Option<String>,
    #[serde(default)]
    recovery_wrapped_dek: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultItem {
    pub id: String,
    pub name: String,
    pub ext: String,
    pub size: u64,
    pub stored_at_ms: u64,
    #[serde(default)]
    pub is_dir_archive: bool,
    #[serde(default)]
    pub via_night_drop: bool,
    #[serde(default)]
    pub original_path: Option<String>,
    #[serde(default)]
    pub original_dir: Option<String>,
    #[serde(default)]
    pub original_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PendingDropEnvelope {
    id: String,
    name: String,
    ext: String,
    size: u64,
    stored_at_ms: u64,
    #[serde(default)]
    is_dir_archive: bool,
    #[serde(default)]
    original_path: Option<String>,
    #[serde(default)]
    original_dir: Option<String>,
    #[serde(default)]
    original_name: Option<String>,
    data: Vec<u8>,
}

struct Session {
    dek: [u8; 32],
    is_decoy: bool,
    nd_privkey: Option<[u8; 32]>,
    items: Vec<VaultItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VaultStatusDto {
    pub is_open: bool,
    pub is_decoy: bool,
    pub sealed_count: usize,
    pub pending_count: usize,
    pub initialized: bool,
    pub has_custom_combo: bool,
    pub recovery_question: Option<String>,
    pub vault_dir: String,
    pub settings: VaultSettings,
}

#[derive(Debug, Clone, Serialize)]
pub struct UnlockResultDto {
    pub status: VaultStatusDto,
    pub items: Vec<VaultItem>,
    pub ingested_drops: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DepositResultDto {
    pub status: VaultStatusDto,
    pub added_count: usize,
    pub names: Vec<String>,
    pub items: Option<Vec<VaultItem>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExtractResultDto {
    pub extracted_path: String,
    pub status: VaultStatusDto,
    pub items: Vec<VaultItem>,
}

struct Inner {
    root_dir: PathBuf,
    config: VaultConfig,
    session: Option<Session>,
}

pub struct VaultManager {
    inner: Mutex<Inner>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn b64_enc(bytes: &[u8]) -> String {
    B64.encode(bytes)
}

fn b64_dec_arr<const N: usize>(s: &str) -> Result<[u8; N], VaultError> {
    let v = B64
        .decode(s)
        .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
    if v.len() != N {
        return Err(VaultError::Crypto(CryptoError::InvalidFormat));
    }
    let mut out = [0u8; N];
    out.copy_from_slice(&v);
    Ok(out)
}

fn normalize_style(raw: &str) -> String {
    match raw {
        "industrial" | "bank" | "braun" | "antique" | "cyber" => raw.to_string(),
        // Legacy v0.1.0 theme mapping
        "dark" | "stealth" | "titanium" => "industrial".to_string(),
        "retro" => "braun".to_string(),
        "brass" => "antique".to_string(),
        _ => "bank".to_string(),
    }
}

fn normalize_ext(name: &str, is_dir_archive: bool) -> String {
    if is_dir_archive {
        return "DIR".to_string();
    }
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_uppercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "FILE".to_string())
}

fn write_and_sync(path: &Path, bytes: &[u8]) -> Result<(), VaultError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut f = File::create(path)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    Ok(())
}

fn zip_directory(dir_path: &Path) -> Result<(String, Vec<u8>), VaultError> {
    let base_name = dir_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("folder")
        .to_string();
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        fn walk(
            zip: &mut ZipWriter<&mut Cursor<Vec<u8>>>,
            root: &Path,
            current: &Path,
            options: SimpleFileOptions,
        ) -> Result<(), VaultError> {
            let mut has_entries = false;
            for entry in fs::read_dir(current)? {
                has_entries = true;
                let entry = entry?;
                let path = entry.path();
                let rel = path
                    .strip_prefix(root)
                    .map_err(|e| VaultError::Zip(e.to_string()))?;
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                if path.is_dir() {
                    zip.add_directory(format!("{}/", rel_str), options)
                        .map_err(|e| VaultError::Zip(e.to_string()))?;
                    walk(zip, root, &path, options)?;
                } else {
                    zip.start_file(rel_str, options)
                        .map_err(|e| VaultError::Zip(e.to_string()))?;
                    let mut f = File::open(&path)?;
                    std::io::copy(&mut f, zip)?;
                }
            }
            if !has_entries && current != root {
                if let Ok(rel) = current.strip_prefix(root) {
                    let _ = zip.add_directory(
                        format!("{}/", rel.to_string_lossy().replace('\\', "/")),
                        options,
                    );
                }
            }
            Ok(())
        }

        walk(&mut zip, dir_path, dir_path, options)?;
        zip.finish().map_err(|e| VaultError::Zip(e.to_string()))?;
    }
    Ok((base_name, cursor.into_inner()))
}

fn unique_dest_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }
    let p = Path::new(filename);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = p.extension().and_then(|s| s.to_str());
    for i in 1..1000 {
        let next = match ext {
            Some(e) if !e.is_empty() => format!("{} ({}).{}", stem, i, e),
            _ => format!("{} ({})", stem, i),
        };
        let path = dir.join(next);
        if !path.exists() {
            return path;
        }
    }
    dir.join(format!("{}_{}", Uuid::new_v4(), filename))
}

fn unique_dir_path(parent: &Path, name: &str) -> PathBuf {
    let candidate = parent.join(name);
    if !candidate.exists() {
        return candidate;
    }
    for i in 1..1000 {
        let next = parent.join(format!("{} ({})", name, i));
        if !next.exists() {
            return next;
        }
    }
    parent.join(format!("{}_{}", name, Uuid::new_v4()))
}

fn unzip_directory_safe(bytes: &[u8], dest_folder: &Path) -> Result<(), VaultError> {
    fs::create_dir_all(dest_folder)?;
    let reader = Cursor::new(bytes);
    let mut archive = ZipArchive::new(reader).map_err(|e| VaultError::Zip(e.to_string()))?;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| VaultError::Zip(e.to_string()))?;
        let Some(rel_path) = entry.enclosed_name() else {
            continue;
        };
        let out_path = dest_folder.join(rel_path);
        if entry.is_dir() {
            fs::create_dir_all(&out_path)?;
        } else {
            if let Some(p) = out_path.parent() {
                fs::create_dir_all(p)?;
            }
            let mut out_file = File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_file)?;
            out_file.sync_all()?;
        }
    }
    Ok(())
}

fn secure_remove_file(path: &Path) -> Result<(), VaultError> {
    if !path.exists() {
        return Ok(());
    }
    if let Ok(meta) = fs::metadata(path) {
        let len = meta.len() as usize;
        if len > 0 {
            if let Ok(mut f) = OpenOptions::new().write(true).open(path) {
                let chunk = [0u8; 4096];
                let mut rem = len.min(1024 * 1024 * 8);
                let _ = f.seek(SeekFrom::Start(0));
                while rem > 0 {
                    let n = rem.min(chunk.len());
                    if f.write_all(&chunk[..n]).is_err() {
                        break;
                    }
                    rem -= n;
                }
                let _ = f.sync_all();
            }
        }
    }
    fs::remove_file(path)?;
    Ok(())
}

impl VaultManager {
    pub fn open(root_dir: PathBuf) -> Result<Self, VaultError> {
        fs::create_dir_all(root_dir.join("vaults"))?;
        fs::create_dir_all(root_dir.join("pending"))?;
        let config_path = root_dir.join("config.json");

        let config = if config_path.exists() {
            let text = fs::read_to_string(&config_path)?;
            let mut cfg: VaultConfig = serde_json::from_str(&text)?;
            cfg.settings.style = normalize_style(&cfg.settings.style);
            if cfg.settings.deposit_mode != "copy" && cfg.settings.deposit_mode != "move" {
                cfg.settings.deposit_mode = "move".to_string();
            }
            if cfg.settings.restore_mode != "original" && cfg.settings.restore_mode != "ask" {
                cfg.settings.restore_mode = "original".to_string();
            }
            cfg
        } else {
            let real_salt = random_bytes::<SALT_LEN>();
            let real_dek = random_bytes::<32>();
            let real_kek = derive_kek(DEFAULT_REAL_COMBO, "", &real_salt)?;
            let real_wrapped_dek = encrypt_bytes(&real_kek, &real_dek)?;

            let decoy_salt = random_bytes::<SALT_LEN>();
            let decoy_dek = random_bytes::<32>();
            let decoy_kek = derive_kek(DEFAULT_DECOY_COMBO, "", &decoy_salt)?;
            let decoy_wrapped_dek = encrypt_bytes(&decoy_kek, &decoy_dek)?;

            let (nd_pub, nd_priv) = generate_x25519_keypair();
            let real_wrapped_nd_priv = encrypt_bytes(&real_dek, &nd_priv)?;

            let cfg = VaultConfig {
                version: 2,
                settings: VaultSettings::default(),
                initialized: false,
                has_custom_combo: false,
                sealed_count_hint: 0,
                real_salt: b64_enc(&real_salt),
                real_wrapped_dek: b64_enc(&real_wrapped_dek),
                decoy_salt: b64_enc(&decoy_salt),
                decoy_wrapped_dek: b64_enc(&decoy_wrapped_dek),
                night_drop_pubkey: b64_enc(&nd_pub),
                real_wrapped_nd_privkey: b64_enc(&real_wrapped_nd_priv),
                recovery_question: None,
                recovery_salt: None,
                recovery_wrapped_dek: None,
            };
            write_and_sync(&config_path, serde_json::to_string_pretty(&cfg)?.as_bytes())?;
            cfg
        };

        Ok(Self {
            inner: Mutex::new(Inner {
                root_dir,
                config,
                session: None,
            }),
        })
    }

    fn save_config(inner: &Inner) -> Result<(), VaultError> {
        let json = serde_json::to_string_pretty(&inner.config)?;
        write_and_sync(&inner.root_dir.join("config.json"), json.as_bytes())?;
        Ok(())
    }

    fn count_pending(root_dir: &Path) -> usize {
        fs::read_dir(root_dir.join("pending"))
            .ok()
            .map(|rd| {
                rd.flatten()
                    .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("wdrop"))
                    .count()
            })
            .unwrap_or(0)
    }

    fn build_status(inner: &Inner) -> VaultStatusDto {
        let pending_count = Self::count_pending(&inner.root_dir);
        let (is_open, is_decoy, sealed_count) = match &inner.session {
            Some(s) => (true, s.is_decoy, s.items.len()),
            None => (false, false, inner.config.sealed_count_hint + pending_count),
        };
        VaultStatusDto {
            is_open,
            is_decoy,
            sealed_count,
            pending_count,
            initialized: inner.config.initialized,
            has_custom_combo: inner.config.has_custom_combo,
            recovery_question: inner.config.recovery_question.clone(),
            vault_dir: inner.root_dir.to_string_lossy().to_string(),
            settings: inner.config.settings.clone(),
        }
    }

    fn index_path(root_dir: &Path, is_decoy: bool) -> PathBuf {
        root_dir.join(if is_decoy {
            "decoy_index.wvault"
        } else {
            "index.wvault"
        })
    }

    fn load_index(root_dir: &Path, dek: &[u8; 32], is_decoy: bool) -> Result<Vec<VaultItem>, VaultError> {
        let path = Self::index_path(root_dir, is_decoy);
        if !path.exists() {
            return Ok(Vec::new());
        }
        let blob = fs::read(path)?;
        let plain = decrypt_bytes(dek, &blob)?;
        let items: Vec<VaultItem> = serde_json::from_slice(&plain)?;
        Ok(items)
    }

    fn save_index(root_dir: &Path, dek: &[u8; 32], is_decoy: bool, items: &[VaultItem]) -> Result<(), VaultError> {
        let plain = serde_json::to_vec(items)?;
        let enc = encrypt_bytes(dek, &plain)?;
        write_and_sync(&Self::index_path(root_dir, is_decoy), &enc)?;
        Ok(())
    }

    fn open_real_session_with_dek(
        inner: &mut Inner,
        dek: [u8; 32],
    ) -> Result<UnlockResultDto, VaultError> {
        let wrapped_nd = B64
            .decode(&inner.config.real_wrapped_nd_privkey)
            .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
        let nd_priv_vec = decrypt_bytes(&dek, &wrapped_nd)?;
        let mut nd_priv = [0u8; 32];
        nd_priv.copy_from_slice(&nd_priv_vec);

        let mut items = Self::load_index(&inner.root_dir, &dek, false)?;
        let ingested_drops = Self::ingest_pending_drops(&inner.root_dir, &dek, &nd_priv, &mut items)?;
        if ingested_drops > 0 {
            Self::save_index(&inner.root_dir, &dek, false, &items)?;
        }
        inner.config.sealed_count_hint = items.len();
        Self::save_config(inner)?;

        inner.session = Some(Session {
            dek,
            is_decoy: false,
            nd_privkey: Some(nd_priv),
            items: items.clone(),
        });

        Ok(UnlockResultDto {
            status: Self::build_status(inner),
            items,
            ingested_drops,
        })
    }

    pub fn status(&self) -> Result<VaultStatusDto, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        Ok(Self::build_status(&inner))
    }

    /// First-run onboarding: set initial 3-digit combo + optional passphrase + custom recovery question & answer.
    pub fn complete_initial_setup(
        &self,
        combo: [u8; 3],
        passphrase: &str,
        recovery_question: &str,
        recovery_answer: &str,
    ) -> Result<VaultStatusDto, VaultError> {
        let q = recovery_question.trim();
        let a = recovery_answer.trim();
        if q.is_empty() {
            return Err(VaultError::InvalidInput("请输入自定义恢复问题".to_string()));
        }
        if a.is_empty() {
            return Err(VaultError::InvalidInput("请输入自定义恢复答案".to_string()));
        }

        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;

        // Acquire current real DEK
        let dek = if let Some(s) = &inner.session {
            if s.is_decoy {
                return Err(VaultError::DecoyRestricted);
            }
            s.dek
        } else if !inner.config.initialized {
            let old_salt = b64_dec_arr::<SALT_LEN>(&inner.config.real_salt)?;
            let old_wrapped = B64
                .decode(&inner.config.real_wrapped_dek)
                .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
            let old_kek = derive_kek(DEFAULT_REAL_COMBO, "", &old_salt)?;
            let v = decrypt_bytes(&old_kek, &old_wrapped)?;
            let mut arr = [0u8; 32];
            arr.copy_from_slice(&v);
            arr
        } else {
            return Err(VaultError::Locked);
        };

        let new_real_salt = random_bytes::<SALT_LEN>();
        let new_real_kek = derive_kek(combo, passphrase, &new_real_salt)?;
        let new_real_wrapped = encrypt_bytes(&new_real_kek, &dek)?;

        let rec_salt = random_bytes::<SALT_LEN>();
        let rec_kek = derive_recovery_kek(a, &rec_salt)?;
        let rec_wrapped = encrypt_bytes(&rec_kek, &dek)?;

        inner.config.version = 2;
        inner.config.initialized = true;
        inner.config.has_custom_combo = true;
        inner.config.real_salt = b64_enc(&new_real_salt);
        inner.config.real_wrapped_dek = b64_enc(&new_real_wrapped);
        inner.config.recovery_question = Some(q.to_string());
        inner.config.recovery_salt = Some(b64_enc(&rec_salt));
        inner.config.recovery_wrapped_dek = Some(b64_enc(&rec_wrapped));
        Self::save_config(&inner)?;

        Ok(Self::build_status(&inner))
    }

    pub fn verify_recovery_answer(&self, recovery_answer: &str) -> Result<bool, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let (Some(rec_salt_b64), Some(rec_wrapped_b64)) = (
            inner.config.recovery_salt.as_deref(),
            inner.config.recovery_wrapped_dek.as_deref(),
        ) else {
            return Err(VaultError::RecoveryNotConfigured);
        };
        let salt = b64_dec_arr::<SALT_LEN>(rec_salt_b64)?;
        let wrapped = B64
            .decode(rec_wrapped_b64)
            .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
        let kek = derive_recovery_kek(recovery_answer, &salt)?;
        Ok(decrypt_bytes(&kek, &wrapped).is_ok())
    }

    pub fn recover_and_reset_combo(
        &self,
        recovery_answer: &str,
        new_combo: [u8; 3],
        new_passphrase: &str,
    ) -> Result<UnlockResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let (Some(rec_salt_b64), Some(rec_wrapped_b64)) = (
            inner.config.recovery_salt.as_deref(),
            inner.config.recovery_wrapped_dek.as_deref(),
        ) else {
            return Err(VaultError::RecoveryNotConfigured);
        };

        let salt = b64_dec_arr::<SALT_LEN>(rec_salt_b64)?;
        let wrapped = B64
            .decode(rec_wrapped_b64)
            .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
        let rec_kek = derive_recovery_kek(recovery_answer, &salt)?;
        let dek_vec = decrypt_bytes(&rec_kek, &wrapped).map_err(|_| VaultError::WrongRecoveryAnswer)?;
        if dek_vec.len() != 32 {
            return Err(VaultError::Crypto(CryptoError::InvalidFormat));
        }
        let mut dek = [0u8; 32];
        dek.copy_from_slice(&dek_vec);

        let new_real_salt = random_bytes::<SALT_LEN>();
        let new_real_kek = derive_kek(new_combo, new_passphrase, &new_real_salt)?;
        let new_real_wrapped = encrypt_bytes(&new_real_kek, &dek)?;
        inner.config.real_salt = b64_enc(&new_real_salt);
        inner.config.real_wrapped_dek = b64_enc(&new_real_wrapped);
        inner.config.has_custom_combo = true;
        inner.config.initialized = true;
        Self::save_config(&inner)?;

        Self::open_real_session_with_dek(&mut inner, dek)
    }

    pub fn update_recovery_qa(
        &self,
        recovery_question: &str,
        recovery_answer: Option<&str>,
    ) -> Result<VaultStatusDto, VaultError> {
        let q = recovery_question.trim();
        if q.is_empty() {
            return Err(VaultError::InvalidInput("恢复问题不能为空".to_string()));
        }
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let (dek, is_decoy) = {
            let s = inner.session.as_ref().ok_or(VaultError::Locked)?;
            (s.dek, s.is_decoy)
        };
        if is_decoy {
            return Err(VaultError::DecoyRestricted);
        }

        inner.config.recovery_question = Some(q.to_string());
        if let Some(ans) = recovery_answer {
            let trimmed = ans.trim();
            if !trimmed.is_empty() {
                let rec_salt = random_bytes::<SALT_LEN>();
                let rec_kek = derive_recovery_kek(trimmed, &rec_salt)?;
                let rec_wrapped = encrypt_bytes(&rec_kek, &dek)?;
                inner.config.recovery_salt = Some(b64_enc(&rec_salt));
                inner.config.recovery_wrapped_dek = Some(b64_enc(&rec_wrapped));
            }
        }
        if inner.config.recovery_salt.is_none() {
            return Err(VaultError::InvalidInput("首次设置密保问题时必须填写答案".to_string()));
        }
        Self::save_config(&inner)?;
        Ok(Self::build_status(&inner))
    }

    pub fn unlock(&self, combo: [u8; 3], passphrase: &str) -> Result<UnlockResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;

        let real_salt = b64_dec_arr::<SALT_LEN>(&inner.config.real_salt)?;
        let real_wrapped = B64
            .decode(&inner.config.real_wrapped_dek)
            .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
        let real_kek = derive_kek(combo, passphrase, &real_salt)?;

        if let Ok(dek_vec) = decrypt_bytes(&real_kek, &real_wrapped) {
            if dek_vec.len() != 32 {
                return Err(VaultError::Crypto(CryptoError::InvalidFormat));
            }
            let mut dek = [0u8; 32];
            dek.copy_from_slice(&dek_vec);
            return Self::open_real_session_with_dek(&mut inner, dek);
        }

        // Decoy vault fallback
        if inner.config.settings.decoy_enabled {
            let decoy_salt = b64_dec_arr::<SALT_LEN>(&inner.config.decoy_salt)?;
            let decoy_wrapped = B64
                .decode(&inner.config.decoy_wrapped_dek)
                .map_err(|_| VaultError::Crypto(CryptoError::InvalidFormat))?;
            let decoy_kek = derive_kek(combo, "", &decoy_salt)?;
            if let Ok(dek_vec) = decrypt_bytes(&decoy_kek, &decoy_wrapped) {
                if dek_vec.len() == 32 {
                    let mut dek = [0u8; 32];
                    dek.copy_from_slice(&dek_vec);
                    let items = Self::load_index(&inner.root_dir, &dek, true)?;
                    inner.session = Some(Session {
                        dek,
                        is_decoy: true,
                        nd_privkey: None,
                        items: items.clone(),
                    });
                    return Ok(UnlockResultDto {
                        status: Self::build_status(&inner),
                        items,
                        ingested_drops: 0,
                    });
                }
            }
        }

        Err(VaultError::WrongCombo)
    }

    fn ingest_pending_drops(
        root_dir: &Path,
        dek: &[u8; 32],
        nd_priv: &[u8; 32],
        items: &mut Vec<VaultItem>,
    ) -> Result<usize, VaultError> {
        let pending_dir = root_dir.join("pending");
        let vaults_dir = root_dir.join("vaults");
        let mut count = 0;

        for entry in fs::read_dir(&pending_dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("wdrop") {
                continue;
            }
            let blob = fs::read(&path)?;
            if let Ok(plain) = open_night_drop(nd_priv, &blob) {
                if let Ok(env) = serde_json::from_slice::<PendingDropEnvelope>(&plain) {
                    let enc_file = encrypt_bytes(dek, &env.data)?;
                    write_and_sync(&vaults_dir.join(format!("{}.wvault", env.id)), &enc_file)?;
                    items.insert(
                        0,
                        VaultItem {
                            id: env.id,
                            name: env.name,
                            ext: env.ext,
                            size: env.size,
                            stored_at_ms: env.stored_at_ms,
                            is_dir_archive: env.is_dir_archive,
                            via_night_drop: true,
                            original_path: env.original_path,
                            original_dir: env.original_dir,
                            original_name: env.original_name,
                        },
                    );
                    let _ = secure_remove_file(&path);
                    count += 1;
                }
            }
        }
        Ok(count)
    }

    pub fn lock(&self) -> Result<VaultStatusDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        if let Some(mut session) = inner.session.take() {
            session.dek.fill(0);
            if let Some(ref mut pk) = session.nd_privkey {
                pk.fill(0);
            }
        }
        Ok(Self::build_status(&inner))
    }

    pub fn deposit_paths(&self, paths: Vec<String>) -> Result<DepositResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let nd_pub = b64_dec_arr::<32>(&inner.config.night_drop_pubkey)?;
        let move_mode = inner.config.settings.deposit_mode == "move";
        let vaults_dir = inner.root_dir.join("vaults");
        let pending_dir = inner.root_dir.join("pending");

        let mut added_names = Vec::new();
        let mut added_count = 0usize;

        for raw_path in paths {
            let path = PathBuf::from(&raw_path);
            if !path.exists() {
                continue;
            }
            let original_path = Some(path.to_string_lossy().to_string());
            let original_dir = path.parent().map(|p| p.to_string_lossy().to_string());
            let is_dir = path.is_dir();

            let (file_name, original_name, bytes) = if is_dir {
                let (folder_name, zip_bytes) = zip_directory(&path)?;
                (format!("{}/", folder_name), Some(folder_name), zip_bytes)
            } else {
                let name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("file.bin")
                    .to_string();
                let mut buf = Vec::new();
                File::open(&path)?.read_to_end(&mut buf)?;
                (name.clone(), Some(name), buf)
            };

            let id = Uuid::new_v4().to_string();
            let ext = normalize_ext(&file_name, is_dir);
            let size = bytes.len() as u64;
            let stored_at_ms = now_ms();

            // Write & fsync encrypted payload BEFORE removing source file!
            if let Some(session) = inner.session.as_mut() {
                let enc = encrypt_bytes(&session.dek, &bytes)?;
                write_and_sync(&vaults_dir.join(format!("{}.wvault", id)), &enc)?;
                session.items.insert(
                    0,
                    VaultItem {
                        id,
                        name: file_name.clone(),
                        ext,
                        size,
                        stored_at_ms,
                        is_dir_archive: is_dir,
                        via_night_drop: false,
                        original_path,
                        original_dir,
                        original_name,
                    },
                );
                let is_decoy = session.is_decoy;
                let dek = session.dek;
                let items_snapshot = session.items.clone();
                Self::save_index(&inner.root_dir, &dek, is_decoy, &items_snapshot)?;
                if !is_decoy {
                    inner.config.sealed_count_hint = items_snapshot.len();
                    Self::save_config(&inner)?;
                }
            } else {
                let env = PendingDropEnvelope {
                    id: id.clone(),
                    name: file_name.clone(),
                    ext,
                    size,
                    stored_at_ms,
                    is_dir_archive: is_dir,
                    original_path,
                    original_dir,
                    original_name,
                    data: bytes,
                };
                let env_bytes = serde_json::to_vec(&env)?;
                let sealed = seal_night_drop(&nd_pub, &env_bytes)?;
                write_and_sync(&pending_dir.join(format!("{}.wdrop", id)), &sealed)?;
            }

            if move_mode {
                if is_dir {
                    let _ = fs::remove_dir_all(&path);
                } else {
                    let _ = secure_remove_file(&path);
                }
            }

            added_names.push(file_name);
            added_count += 1;
        }

        let items = inner.session.as_ref().map(|s| s.items.clone());
        Ok(DepositResultDto {
            status: Self::build_status(&inner),
            added_count,
            names: added_names,
            items,
        })
    }

    pub fn extract_file(&self, id: &str, dest_dir: Option<String>) -> Result<ExtractResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let restore_original = inner.config.settings.restore_mode == "original";

        let (item, dek, is_decoy) = {
            let session = inner.session.as_ref().ok_or(VaultError::Locked)?;
            let item = session
                .items
                .iter()
                .find(|i| i.id == id)
                .cloned()
                .ok_or_else(|| VaultError::NotFound(id.to_string()))?;
            (item, session.dek, session.is_decoy)
        };

        let target_dir = if let Some(d) = dest_dir.filter(|s| !s.trim().is_empty()) {
            PathBuf::from(d)
        } else if restore_original {
            if let Some(orig_dir) = &item.original_dir {
                PathBuf::from(orig_dir)
            } else {
                return Err(VaultError::DestRequired);
            }
        } else {
            return Err(VaultError::DestRequired);
        };

        let blob_path = inner.root_dir.join("vaults").join(format!("{}.wvault", id));
        let blob = fs::read(&blob_path)?;
        let plain = decrypt_bytes(&dek, &blob)?;

        fs::create_dir_all(&target_dir)?;

        let out_path = if item.is_dir_archive {
            let folder_name = item
                .original_name
                .clone()
                .unwrap_or_else(|| item.name.trim_end_matches('/').to_string());
            let dest_folder = unique_dir_path(&target_dir, &folder_name);
            unzip_directory_safe(&plain, &dest_folder)?;
            dest_folder
        } else {
            let fname = item.original_name.clone().unwrap_or_else(|| item.name.clone());
            let dest_file = unique_dest_path(&target_dir, &fname);
            write_and_sync(&dest_file, &plain)?;
            dest_file
        };

        // Remove encrypted vault blob & index entry AFTER restored copy is synced on disk
        let _ = secure_remove_file(&blob_path);
        let items_snapshot = {
            let session = inner.session.as_mut().ok_or(VaultError::Locked)?;
            if let Some(pos) = session.items.iter().position(|i| i.id == id) {
                session.items.remove(pos);
            }
            session.items.clone()
        };
        Self::save_index(&inner.root_dir, &dek, is_decoy, &items_snapshot)?;
        if !is_decoy {
            inner.config.sealed_count_hint = items_snapshot.len();
            Self::save_config(&inner)?;
        }

        Ok(ExtractResultDto {
            extracted_path: out_path.to_string_lossy().to_string(),
            status: Self::build_status(&inner),
            items: items_snapshot,
        })
    }

    pub fn export_wvault(&self, id: &str, dest_path: &str) -> Result<String, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let session = inner.session.as_ref().ok_or(VaultError::Locked)?;
        if !session.items.iter().any(|i| i.id == id) {
            return Err(VaultError::NotFound(id.to_string()));
        }
        let src = inner.root_dir.join("vaults").join(format!("{}.wvault", id));
        fs::copy(src, dest_path)?;
        Ok(dest_path.to_string())
    }

    pub fn delete_file(&self, id: &str) -> Result<UnlockResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let (dek, is_decoy, items_snapshot) = {
            let session = inner.session.as_mut().ok_or(VaultError::Locked)?;
            let pos = session
                .items
                .iter()
                .position(|i| i.id == id)
                .ok_or_else(|| VaultError::NotFound(id.to_string()))?;
            session.items.remove(pos);
            (session.dek, session.is_decoy, session.items.clone())
        };

        let blob_path = inner.root_dir.join("vaults").join(format!("{}.wvault", id));
        let _ = secure_remove_file(&blob_path);
        Self::save_index(&inner.root_dir, &dek, is_decoy, &items_snapshot)?;
        if !is_decoy {
            inner.config.sealed_count_hint = items_snapshot.len();
            Self::save_config(&inner)?;
        }

        Ok(UnlockResultDto {
            status: Self::build_status(&inner),
            items: items_snapshot,
            ingested_drops: 0,
        })
    }

    pub fn change_combination(&self, new_combo: [u8; 3], new_passphrase: &str) -> Result<VaultStatusDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let (dek, is_decoy) = {
            let s = inner.session.as_ref().ok_or(VaultError::Locked)?;
            (s.dek, s.is_decoy)
        };
        if is_decoy {
            return Err(VaultError::DecoyRestricted);
        }

        let new_salt = random_bytes::<SALT_LEN>();
        let new_kek = derive_kek(new_combo, new_passphrase, &new_salt)?;
        let new_wrapped = encrypt_bytes(&new_kek, &dek)?;

        inner.config.real_salt = b64_enc(&new_salt);
        inner.config.real_wrapped_dek = b64_enc(&new_wrapped);
        inner.config.has_custom_combo = true;
        Self::save_config(&inner)?;
        Ok(Self::build_status(&inner))
    }

    pub fn update_settings(&self, patch: SettingsPatch) -> Result<VaultStatusDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        if let Some(st) = patch.style {
            inner.config.settings.style = normalize_style(&st);
        }
        if let Some(se) = patch.sound_enabled {
            inner.config.settings.sound_enabled = se;
        }
        if let Some(sv) = patch.sound_volume {
            inner.config.settings.sound_volume = sv.clamp(0.0, 1.0);
        }
        if let Some(al) = patch.auto_lock_seconds {
            inner.config.settings.auto_lock_seconds = al;
        }
        if let Some(aot) = patch.always_on_top {
            inner.config.settings.always_on_top = aot;
        }
        if let Some(dm) = patch.deposit_mode {
            if dm == "copy" || dm == "move" {
                inner.config.settings.deposit_mode = dm;
            }
        }
        if let Some(rm) = patch.restore_mode {
            if rm == "original" || rm == "ask" {
                inner.config.settings.restore_mode = rm;
            }
        }
        if let Some(de) = patch.decoy_enabled {
            inner.config.settings.decoy_enabled = de;
        }
        Self::save_config(&inner)?;
        Ok(Self::build_status(&inner))
    }

    pub fn vault_dir(&self) -> Result<PathBuf, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        Ok(inner.root_dir.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn v02_onboarding_move_restore_original_and_recovery_flow() {
        let tmp = TempDir::new().unwrap();
        let mgr = VaultManager::open(tmp.path().join("vault_data")).unwrap();

        // 1. Default settings: move mode + restore original + bank style + uninitialized
        let st = mgr.status().unwrap();
        assert!(!st.initialized);
        assert_eq!(st.settings.deposit_mode, "move");
        assert_eq!(st.settings.restore_mode, "original");
        assert_eq!(st.settings.style, "bank");

        // 2. Onboarding: set custom initial combo + custom question & answer
        let st2 = mgr
            .complete_initial_setup([28, 66, 90], "", "我大学宿舍门牌号和暗号？", "402-Wukong")
            .unwrap();
        assert!(st2.initialized);
        assert!(st2.has_custom_combo);
        assert_eq!(st2.recovery_question.as_deref(), Some("我大学宿舍门牌号和暗号？"));

        // Old default combo no longer opens
        assert!(matches!(mgr.unlock(DEFAULT_REAL_COMBO, ""), Err(VaultError::WrongCombo)));

        // 3. Deposit a file while LOCKED in default "move" mode -> source file disappears!
        let nested = tmp.path().join("origin_folder");
        fs::create_dir_all(&nested).unwrap();
        let secret_file = nested.join("ledger.txt");
        let secret_content = b"2026 bonus ledger confidential";
        fs::write(&secret_file, secret_content).unwrap();

        let dep = mgr.deposit_paths(vec![secret_file.to_string_lossy().to_string()]).unwrap();
        assert_eq!(dep.added_count, 1);
        assert!(!secret_file.exists(), "original file should disappear in default move mode");

        // Delete original parent directory to prove auto-recreation on restore
        fs::remove_dir_all(&nested).unwrap();
        assert!(!nested.exists());

        // 4. Forgot password -> verify recovery answer -> reset combo without losing files!
        assert!(!mgr.verify_recovery_answer("wrong-answer").unwrap());
        assert!(mgr.verify_recovery_answer("  402-wukong ").unwrap());

        let recovered = mgr.recover_and_reset_combo("402-wukong", [18, 52, 88], "").unwrap();
        assert!(recovered.status.is_open);
        assert_eq!(recovered.ingested_drops, 1);
        assert_eq!(recovered.items.len(), 1);
        assert_eq!(
            recovered.items[0].original_dir.as_deref(),
            Some(nested.to_string_lossy().as_ref())
        );

        // 5. Extract with restore_mode="original" -> recreates folder & restores byte-exact!
        let file_id = recovered.items[0].id.clone();
        let extracted = mgr.extract_file(&file_id, None).unwrap();
        assert_eq!(PathBuf::from(&extracted.extracted_path), secret_file);
        assert_eq!(fs::read(&secret_file).unwrap(), secret_content);
        assert_eq!(extracted.items.len(), 0);

        // 6. Directory deposit (move) & auto-restore unzip
        let folder = tmp.path().join("private_album");
        fs::create_dir_all(folder.join("sub")).unwrap();
        fs::write(folder.join("sub").join("pic.txt"), b"photo-bytes").unwrap();
        mgr.deposit_paths(vec![folder.to_string_lossy().to_string()]).unwrap();
        assert!(!folder.exists(), "original directory removed after move deposit");

        let unlocked = mgr.unlock([18, 52, 88], "").unwrap();
        let dir_id = unlocked.items[0].id.clone();
        let restored_dir = mgr.extract_file(&dir_id, None).unwrap();
        assert_eq!(PathBuf::from(&restored_dir.extracted_path), folder);
        assert_eq!(fs::read(folder.join("sub").join("pic.txt")).unwrap(), b"photo-bytes");

        // 7. Update custom recovery Q&A while unlocked
        let updated_qa = mgr.update_recovery_qa("我的暗号新问题？", Some("new-secret")).unwrap();
        assert_eq!(updated_qa.recovery_question.as_deref(), Some("我的暗号新问题？"));
        assert!(!mgr.verify_recovery_answer("402-wukong").unwrap());
        assert!(mgr.verify_recovery_answer("NEW-SECRET").unwrap());

        // 8. Style persistence
        let st_cyber = mgr
            .update_settings(SettingsPatch {
                style: Some("cyber".to_string()),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(st_cyber.settings.style, "cyber");
    }
}
