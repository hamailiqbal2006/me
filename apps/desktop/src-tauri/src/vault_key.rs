use std::fs;
use std::path::{Path, PathBuf};

#[derive(Clone)]
pub struct SealedHexKey(String);

impl SealedHexKey {
    pub fn as_sqlcipher_pragma_hex(&self) -> String {
        format!("x'{}'", self.0)
    }
}

impl Drop for SealedHexKey {
    fn drop(&mut self) {
        // Zero out in-memory key material on drop.
        unsafe {
            let bytes = self.0.as_bytes_mut();
            for b in bytes.iter_mut() {
                std::ptr::write_volatile(b, 0);
            }
        }
    }
}

#[cfg(windows)]
mod win_crypto {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    #[allow(non_snake_case)]
    pub struct DATA_BLOB {
        pub cbData: u32,
        pub pbData: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x01;
    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;

    extern "system" {
        fn CryptProtectData(
            pDataIn: *const DATA_BLOB,
            szDataDescr: *const u16,
            pOptionalEntropy: *const DATA_BLOB,
            pvReserved: *mut c_void,
            pPromptStruct: *mut c_void,
            dwFlags: u32,
            pDataOut: *mut DATA_BLOB,
        ) -> i32;

        fn CryptUnprotectData(
            pDataIn: *const DATA_BLOB,
            ppszDataDescr: *mut *mut u16,
            pOptionalEntropy: *const DATA_BLOB,
            pvReserved: *mut c_void,
            pPromptStruct: *mut c_void,
            dwFlags: u32,
            pDataOut: *mut DATA_BLOB,
        ) -> i32;

        fn BCryptGenRandom(
            hAlgorithm: *mut c_void,
            pbBuffer: *mut u8,
            cbBuffer: u32,
            dwFlags: u32,
        ) -> i32;

        fn LocalFree(hMem: *mut c_void) -> *mut c_void;
    }

    pub fn random_bytes_32() -> Result<[u8; 32], String> {
        let mut buf = [0u8; 32];
        let status = unsafe {
            BCryptGenRandom(
                ptr::null_mut(),
                buf.as_mut_ptr(),
                buf.len() as u32,
                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            )
        };
        if status < 0 {
            return Err(format!("CSPRNG BCryptGenRandom failed with NTSTATUS 0x{status:08x}"));
        }
        Ok(buf)
    }

    pub fn dpapi_protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = DATA_BLOB {
            cbData: u32::try_from(plaintext.len()).map_err(|_| "Input too large for DPAPI")?,
            pbData: plaintext.as_ptr() as *mut u8,
        };
        let mut output = DATA_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &mut input,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err("Windows DPAPI CryptProtectData failed".to_string());
        }
        let sealed = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
        unsafe {
            LocalFree(output.pbData as *mut c_void);
        }
        Ok(sealed)
    }

    pub fn dpapi_unprotect(sealed: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = DATA_BLOB {
            cbData: u32::try_from(sealed.len()).map_err(|_| "Sealed blob too large")?,
            pbData: sealed.as_ptr() as *mut u8,
        };
        let mut output = DATA_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &mut input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 || output.pbData.is_null() {
            return Err("Windows DPAPI CryptUnprotectData failed — user key could not be unsealed".to_string());
        }
        let slice = unsafe { std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize) };
        let plain = slice.to_vec();
        for b in slice.iter_mut() {
            unsafe {
                std::ptr::write_volatile(b, 0);
            }
        }
        unsafe {
            LocalFree(output.pbData as *mut c_void);
        }
        Ok(plain)
    }
}

#[cfg(not(windows))]
mod win_crypto {
    pub fn random_bytes_32() -> Result<[u8; 32], String> {
        Err("OS keychain sealing requires Windows DPAPI on this target.".to_string())
    }
    pub fn dpapi_protect(_plaintext: &[u8]) -> Result<Vec<u8>, String> {
        Err("Windows DPAPI not supported on this OS target.".to_string())
    }
    pub fn dpapi_unprotect(_sealed: &[u8]) -> Result<Vec<u8>, String> {
        Err("Windows DPAPI not supported on this OS target.".to_string())
    }
}

fn encode_hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn atomic_write_bytes(path: &Path, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create vault directory: {e}"))?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, data).map_err(|e| format!("Failed writing sealed key temp file: {e}"))?;
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Failed replacing existing sealed key file: {e}"))?;
    }
    fs::rename(&tmp, path).map_err(|e| format!("Failed finalizing sealed key file: {e}"))?;
    Ok(())
}

pub fn db_key_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join("db.key.dpapi")
}

pub fn youtube_api_key_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join("youtube_api.key.dpapi")
}

/// Loads or initializes the 256-bit SQLCipher DEK sealed via Windows DPAPI.
/// Fails closed if `db_path` already exists without its corresponding DPAPI-sealed key file.
pub fn ensure_database_key(vault_dir: &Path, db_path: &Path) -> Result<SealedHexKey, String> {
    let key_file = db_key_path(vault_dir);
    if key_file.exists() {
        let sealed = fs::read(&key_file).map_err(|e| format!("Cannot read sealed database key: {e}"))?;
        let mut raw = win_crypto::dpapi_unprotect(&sealed)?;
        if raw.len() != 32 {
            return Err("Unsealed database key has invalid byte length (expected 32 bytes)".to_string());
        }
        let hex = encode_hex_lower(&raw);
        for b in raw.iter_mut() {
            unsafe {
                std::ptr::write_volatile(b, 0);
            }
        }
        return Ok(SealedHexKey(hex));
    }

    if db_path.exists() {
        return Err(
            "Encrypted learning database exists, but its DPAPI key file is missing. Refusing to overwrite or open plaintext."
                .to_string(),
        );
    }

    let mut random_key = win_crypto::random_bytes_32()?;
    let sealed = win_crypto::dpapi_protect(&random_key)?;
    atomic_write_bytes(&key_file, &sealed)?;
    let hex = encode_hex_lower(&random_key);
    for b in random_key.iter_mut() {
        unsafe {
            std::ptr::write_volatile(b, 0);
        }
    }
    Ok(SealedHexKey(hex))
}

pub fn has_youtube_api_key(vault_dir: &Path) -> bool {
    let path = youtube_api_key_path(vault_dir);
    fs::metadata(&path).map(|m| m.len() > 0).unwrap_or(false)
}

pub fn save_youtube_api_key(vault_dir: &Path, api_key: &str) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("YouTube Data API key cannot be empty.".to_string());
    }
    if trimmed.len() < 20 || trimmed.len() > 256 {
        return Err("YouTube Data API key length is outside valid bounds.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("YouTube Data API key contains disallowed characters.".to_string());
    }

    let sealed = win_crypto::dpapi_protect(trimmed.as_bytes())?;
    atomic_write_bytes(&youtube_api_key_path(vault_dir), &sealed)
}

pub fn load_youtube_api_key(vault_dir: &Path) -> Result<Option<String>, String> {
    let path = youtube_api_key_path(vault_dir);
    if !path.exists() {
        return Ok(None);
    }
    let sealed = fs::read(&path).map_err(|e| format!("Failed reading sealed YouTube API key: {e}"))?;
    let mut raw = win_crypto::dpapi_unprotect(&sealed)?;
    let key = String::from_utf8(raw.clone())
        .map_err(|_| "Unsealed YouTube API key is not valid UTF-8".to_string())?;
    for b in raw.iter_mut() {
        unsafe {
            std::ptr::write_volatile(b, 0);
        }
    }
    Ok(Some(key))
}

pub fn clear_youtube_api_key(vault_dir: &Path) -> Result<(), String> {
    let path = youtube_api_key_path(vault_dir);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed removing YouTube API key: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_test_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("clock")
            .as_nanos();
        std::env::temp_dir().join(format!("me_vault_test_{tag}_{}_{}", std::process::id(), nanos))
    }

    #[test]
    fn dpapi_seals_and_fails_closed_on_missing_key_for_existing_db() {
        let root = temp_test_dir("fail_closed");
        let vault = root.join("vault");
        let db = root.join("me_learning.db");
        fs::create_dir_all(&root).unwrap();

        let key1 = ensure_database_key(&vault, &db).expect("initial DPAPI key creation");
        assert_eq!(key1.as_sqlcipher_pragma_hex().len(), 67); // x'<64hex>'

        let key2 = ensure_database_key(&vault, &db).expect("reload DPAPI key");
        assert_eq!(key1.as_sqlcipher_pragma_hex(), key2.as_sqlcipher_pragma_hex());

        // Simulate existing encrypted DB whose DPAPI key vanished -> must fail closed!
        fs::write(&db, b"encrypted_placeholder").unwrap();
        fs::remove_file(db_key_path(&vault)).unwrap();
        let err = ensure_database_key(&vault, &db).err().expect("must fail closed");
        assert!(err.contains("Refusing to overwrite"));

        // API key sealing & clearing
        assert!(!has_youtube_api_key(&vault));
        save_youtube_api_key(&vault, "AIzaSyTestKeyValue1234567890_Valid").unwrap();
        assert!(has_youtube_api_key(&vault));
        assert_eq!(
            load_youtube_api_key(&vault).unwrap().as_deref(),
            Some("AIzaSyTestKeyValue1234567890_Valid")
        );
        clear_youtube_api_key(&vault).unwrap();
        assert!(!has_youtube_api_key(&vault));

        let _ = fs::remove_dir_all(&root);
    }
}

pub(crate) fn seal_companion_bytes(data: &[u8]) -> Result<Vec<u8>, String> { win_crypto::dpapi_protect(data) }
pub(crate) fn unseal_companion_bytes(data: &[u8]) -> Result<Vec<u8>, String> { win_crypto::dpapi_unprotect(data) }
