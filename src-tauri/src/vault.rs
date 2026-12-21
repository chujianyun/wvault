use crate::crypto::{
    decrypt_bytes, derive_kek, encrypt_bytes, generate_x25519_keypair, open_night_drop,
    random_bytes, seal_night_drop, CryptoError, SALT_LEN,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

pub const DEFAULT_REAL_COMBO: [u8; 3] = [15, 40, 75];
pub const DEFAULT_DECOY_COMBO: [u8; 3] = [0, 0, 0];

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("序列化错误: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("{0}")]
    Crypto(#[from] CryptoError),
    #[error("压缩目录失败: {0}")]
    Zip(String),
    #[error("保险柜当前处于锁定状态，请先开锁")]
    Locked,
    #[error("密码错误，门栓已锁死")]
    WrongCombo,
    #[error("诱饵金库不支持修改主密码")]
    DecoyRestricted,
    #[error("文件不存在: {0}")]
    NotFound(String),
    #[error("状态锁异常")]
    Poisoned,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSettings {
    pub theme: String,
    pub sound_enabled: bool,
    pub sound_volume: f32,
    pub auto_lock_seconds: u32,
    pub always_on_top: bool,
    pub deposit_mode: String, // "copy" | "move"
    pub decoy_enabled: bool,
}

impl Default for VaultSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            sound_enabled: true,
            sound_volume: 0.88,
            auto_lock_seconds: 60,
            always_on_top: false,
            deposit_mode: "copy".to_string(),
            decoy_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsPatch {
    pub theme: Option<String>,
    pub sound_enabled: Option<bool>,
    pub sound_volume: Option<f32>,
    pub auto_lock_seconds: Option<u32>,
    pub always_on_top: Option<bool>,
    pub deposit_mode: Option<String>,
    pub decoy_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultConfig {
    version: u32,
    settings: VaultSettings,
    has_custom_combo: bool,
    sealed_count_hint: usize,
    real_salt: String,
    real_wrapped_dek: String,
    decoy_salt: String,
    decoy_wrapped_dek: String,
    night_drop_pubkey: String,
    real_wrapped_nd_privkey: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultItem {
    pub id: String,
    pub name: String,
    pub ext: String,
    pub size: u64,
    pub stored_at_ms: u64,
    pub is_dir_archive: bool,
    pub via_night_drop: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PendingDropEnvelope {
    id: String,
    name: String,
    ext: String,
    size: u64,
    stored_at_ms: u64,
    is_dir_archive: bool,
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
    pub has_custom_combo: bool,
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

fn normalize_ext(name: &str, is_dir_archive: bool) -> String {
    if is_dir_archive {
        return "ZIP".to_string();
    }
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_uppercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "FILE".to_string())
}

fn is_valid_theme(theme: &str) -> bool {
    matches!(theme, "dark" | "retro" | "brass" | "titanium" | "stealth")
}

fn zip_directory(dir_path: &Path) -> Result<Vec<u8>, VaultError> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut cursor);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let base_name = dir_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("folder");

        fn walk(
            zip: &mut ZipWriter<&mut std::io::Cursor<Vec<u8>>>,
            root: &Path,
            current: &Path,
            prefix: &str,
            options: SimpleFileOptions,
        ) -> Result<(), VaultError> {
            for entry in fs::read_dir(current)? {
                let entry = entry?;
                let path = entry.path();
                let rel = path
                    .strip_prefix(root)
                    .map_err(|e| VaultError::Zip(e.to_string()))?;
                let rel_str = format!(
                    "{}/{}",
                    prefix,
                    rel.to_string_lossy().replace('\\', "/")
                );
                if path.is_dir() {
                    zip.add_directory(format!("{}/", rel_str), options)
                        .map_err(|e| VaultError::Zip(e.to_string()))?;
                    walk(zip, root, &path, prefix, options)?;
                } else {
                    zip.start_file(rel_str, options)
                        .map_err(|e| VaultError::Zip(e.to_string()))?;
                    let mut f = File::open(&path)?;
                    std::io::copy(&mut f, zip)?;
                }
            }
            Ok(())
        }

        walk(&mut zip, dir_path, dir_path, base_name, options)?;
        zip.finish().map_err(|e| VaultError::Zip(e.to_string()))?;
    }
    Ok(cursor.into_inner())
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
                let mut rem = len.min(1024 * 1024 * 8); // overwrite up to 8MB directly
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

impl VaultManager {
    pub fn open(root_dir: PathBuf) -> Result<Self, VaultError> {
        fs::create_dir_all(root_dir.join("vaults"))?;
        fs::create_dir_all(root_dir.join("pending"))?;
        let config_path = root_dir.join("config.json");

        let config = if config_path.exists() {
            let text = fs::read_to_string(&config_path)?;
            serde_json::from_str(&text)?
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
                version: 1,
                settings: VaultSettings::default(),
                has_custom_combo: false,
                sealed_count_hint: 0,
                real_salt: b64_enc(&real_salt),
                real_wrapped_dek: b64_enc(&real_wrapped_dek),
                decoy_salt: b64_enc(&decoy_salt),
                decoy_wrapped_dek: b64_enc(&decoy_wrapped_dek),
                night_drop_pubkey: b64_enc(&nd_pub),
                real_wrapped_nd_privkey: b64_enc(&real_wrapped_nd_priv),
            };
            let json = serde_json::to_string_pretty(&cfg)?;
            fs::write(&config_path, json)?;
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
        fs::write(inner.root_dir.join("config.json"), json)?;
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
            has_custom_combo: inner.config.has_custom_combo,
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
        fs::write(Self::index_path(root_dir, is_decoy), enc)?;
        Ok(())
    }

    pub fn status(&self) -> Result<VaultStatusDto, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        Ok(Self::build_status(&inner))
    }

    pub fn unlock(&self, combo: [u8; 3], passphrase: &str) -> Result<UnlockResultDto, VaultError> {
        let mut inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;

        // Try REAL vault first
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
            Self::save_config(&inner)?;

            inner.session = Some(Session {
                dek,
                is_decoy: false,
                nd_privkey: Some(nd_priv),
                items: items.clone(),
            });

            return Ok(UnlockResultDto {
                status: Self::build_status(&inner),
                items,
                ingested_drops,
            });
        }

        // Fallback: try DECOY vault if enabled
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
                    fs::write(vaults_dir.join(format!("{}.wvault", env.id)), enc_file)?;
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
            let is_dir = path.is_dir();
            let (file_name, bytes) = if is_dir {
                let base = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("folder");
                (format!("{}.zip", base), zip_directory(&path)?)
            } else {
                let name = path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("file.bin")
                    .to_string();
                let mut buf = Vec::new();
                File::open(&path)?.read_to_end(&mut buf)?;
                (name, buf)
            };

            let id = Uuid::new_v4().to_string();
            let ext = normalize_ext(&file_name, is_dir);
            let size = bytes.len() as u64;
            let stored_at_ms = now_ms();

            if let Some(session) = inner.session.as_mut() {
                // Directly encrypt into currently open vault (real or decoy)
                let enc = encrypt_bytes(&session.dek, &bytes)?;
                fs::write(vaults_dir.join(format!("{}.wvault", id)), enc)?;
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
                // Locked Night Drop: zero-knowledge X25519 sealed envelope
                let env = PendingDropEnvelope {
                    id: id.clone(),
                    name: file_name.clone(),
                    ext,
                    size,
                    stored_at_ms,
                    is_dir_archive: is_dir,
                    data: bytes,
                };
                let env_bytes = serde_json::to_vec(&env)?;
                let sealed = seal_night_drop(&nd_pub, &env_bytes)?;
                fs::write(pending_dir.join(format!("{}.wdrop", id)), sealed)?;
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

    pub fn extract_file(&self, id: &str, dest_dir: &str) -> Result<String, VaultError> {
        let inner = self.inner.lock().map_err(|_| VaultError::Poisoned)?;
        let session = inner.session.as_ref().ok_or(VaultError::Locked)?;
        let item = session
            .items
            .iter()
            .find(|i| i.id == id)
            .ok_or_else(|| VaultError::NotFound(id.to_string()))?;

        let blob_path = inner.root_dir.join("vaults").join(format!("{}.wvault", id));
        let blob = fs::read(blob_path)?;
        let plain = decrypt_bytes(&session.dek, &blob)?;

        let dest_root = PathBuf::from(dest_dir);
        fs::create_dir_all(&dest_root)?;
        let out_path = unique_dest_path(&dest_root, &item.name);
        fs::write(&out_path, plain)?;
        Ok(out_path.to_string_lossy().to_string())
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
        if let Some(t) = patch.theme {
            if is_valid_theme(&t) {
                inner.config.settings.theme = t;
            }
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
    fn full_vault_lifecycle_night_drop_decoy_and_combo_change() {
        let tmp = TempDir::new().unwrap();
        let mgr = VaultManager::open(tmp.path().join("vault_data")).unwrap();

        // 1. Initial locked status
        let st = mgr.status().unwrap();
        assert!(!st.is_open);
        assert_eq!(st.pending_count, 0);

        // 2. Deposit a file while LOCKED (X25519 zero-knowledge Night Drop)
        let secret_file = tmp.path().join("ledger.txt");
        let secret_content = b"2026 confidential bonus ledger";
        fs::write(&secret_file, secret_content).unwrap();

        let dep = mgr.deposit_paths(vec![secret_file.to_string_lossy().to_string()]).unwrap();
        assert_eq!(dep.added_count, 1);
        assert_eq!(dep.status.pending_count, 1);
        assert!(!dep.status.is_open);

        // 3. Wrong combo rejected
        assert!(matches!(mgr.unlock([99, 88, 77], ""), Err(VaultError::WrongCombo)));

        // 4. Decoy combo opens isolated empty vault (does NOT ingest pending real drops)
        let decoy = mgr.unlock(DEFAULT_DECOY_COMBO, "").unwrap();
        assert!(decoy.status.is_open);
        assert!(decoy.status.is_decoy);
        assert_eq!(decoy.items.len(), 0);
        assert_eq!(decoy.ingested_drops, 0);
        assert!(matches!(mgr.change_combination([1, 2, 3], ""), Err(VaultError::DecoyRestricted)));
        mgr.lock().unwrap();

        // 5. Real combo unlocks AND auto-ingests Night Drop file
        let real = mgr.unlock(DEFAULT_REAL_COMBO, "").unwrap();
        assert!(real.status.is_open);
        assert!(!real.status.is_decoy);
        assert_eq!(real.ingested_drops, 1);
        assert_eq!(real.items.len(), 1);
        assert!(real.items[0].via_night_drop);
        assert_eq!(real.status.pending_count, 0);

        // 6. Directory deposit auto-zips
        let folder = tmp.path().join("private_photos");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("a.txt"), b"photo-meta-a").unwrap();
        let dep_dir = mgr.deposit_paths(vec![folder.to_string_lossy().to_string()]).unwrap();
        assert_eq!(dep_dir.added_count, 1);
        assert_eq!(dep_dir.names[0], "private_photos.zip");

        // 7. Extract original file byte-exact
        let out_dir = tmp.path().join("extracted");
        let ledger_id = real.items[0].id.clone();
        let out_path = mgr.extract_file(&ledger_id, &out_dir.to_string_lossy()).unwrap();
        assert_eq!(fs::read(out_path).unwrap(), secret_content);

        // 8. Change combo preserves existing files
        mgr.change_combination([42, 7, 88], "my-pass").unwrap();
        mgr.lock().unwrap();
        assert!(mgr.unlock(DEFAULT_REAL_COMBO, "").is_err());
        let reopened = mgr.unlock([42, 7, 88], "my-pass").unwrap();
        assert_eq!(reopened.items.len(), 2);

        // 9. Secure delete removes file
        let after_del = mgr.delete_file(&ledger_id).unwrap();
        assert_eq!(after_del.items.len(), 1);

        // 10. Settings update persists
        let updated = mgr
            .update_settings(SettingsPatch {
                theme: Some("brass".to_string()),
                sound_enabled: Some(false),
                sound_volume: Some(0.5),
                auto_lock_seconds: Some(300),
                always_on_top: Some(true),
                deposit_mode: Some("copy".to_string()),
                decoy_enabled: Some(true),
            })
            .unwrap();
        assert_eq!(updated.settings.theme, "brass");
        assert!(!updated.settings.sound_enabled);
        assert_eq!(updated.settings.auto_lock_seconds, 300);
        assert!(updated.settings.always_on_top);
    }
}
