//! Where the session is kept: the OS keyring, or for a portable launcher
//! (#961) a file in its data folder, sealed with Windows DPAPI for the
//! Windows user who signed in. On another PC or account the file can't be
//! opened, and the launcher just asks to sign in again there.

use std::path::{Path, PathBuf};

use crate::error::AppResult;
use crate::portable::{self, Folder};

const KEYRING_SERVICE: &str = "tf.titan.desktop";
const KEYRING_ACCOUNT: &str = "session";
/// The sealed session in `data\data` of a portable launcher.
const SESSION_FILE: &str = "session.bin";

fn session_file() -> Option<PathBuf> {
    portable::folder(Folder::Data).map(|dir| dir.join(SESSION_FILE))
}

pub(super) async fn get() -> AppResult<Option<String>> {
    match session_file() {
        Some(path) => tokio::task::spawn_blocking(move || read_sealed(&path)).await?,
        None => keyring_get().await,
    }
}

pub(super) async fn set(secret: String) -> AppResult<()> {
    match session_file() {
        Some(path) => tokio::task::spawn_blocking(move || write_sealed(&path, &secret)).await?,
        None => keyring_set(secret).await,
    }
}

pub(super) async fn delete() -> AppResult<()> {
    match session_file() {
        Some(path) => match tokio::fs::remove_file(&path).await {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        },
        None => keyring_delete().await,
    }
}

fn read_sealed(path: &Path) -> AppResult<Option<String>> {
    let sealed = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    match dpapi::unseal(&sealed).map(String::from_utf8) {
        Ok(Ok(secret)) => Ok(Some(secret)),
        _ => {
            log::info!("the saved session belongs to another PC or Windows user; sign in again");
            Ok(None)
        }
    }
}

/// Temp file + rename, like `settings.json`.
fn write_sealed(path: &Path, secret: &str) -> AppResult<()> {
    let sealed = dpapi::seal(secret.as_bytes())?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let tmp = path.with_extension("bin.tmp");
    std::fs::write(&tmp, sealed)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

fn keyring_entry() -> AppResult<keyring::Entry> {
    Ok(keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)?)
}

async fn keyring_get() -> AppResult<Option<String>> {
    tokio::task::spawn_blocking(|| match keyring_entry()?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    })
    .await?
}

async fn keyring_set(secret: String) -> AppResult<()> {
    tokio::task::spawn_blocking(move || Ok(keyring_entry()?.set_password(&secret)?)).await?
}

async fn keyring_delete() -> AppResult<()> {
    tokio::task::spawn_blocking(|| match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    })
    .await?
}

#[cfg(windows)]
mod dpapi {
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    use crate::error::{AppError, AppResult};

    /// Ties the sealed bytes to this app as well as to the Windows user.
    const ENTROPY: &[u8] = b"tf.titan.desktop portable session";

    fn blob(bytes: &mut [u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB { cbData: bytes.len() as u32, pbData: bytes.as_mut_ptr() }
    }

    fn run(input: &[u8], seal: bool) -> AppResult<Vec<u8>> {
        let mut data = input.to_vec();
        let mut entropy = ENTROPY.to_vec();
        let data_in = blob(&mut data);
        let entropy_in = blob(&mut entropy);
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: null_mut() };
        // SAFETY: the in-blobs point at vectors that outlive the call; `out`
        // is filled by Windows, and freed below with LocalFree as documented.
        let ok = unsafe {
            if seal {
                CryptProtectData(&data_in, null(), &entropy_in, null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            } else {
                CryptUnprotectData(&data_in, null_mut(), &entropy_in, null(), null(), CRYPTPROTECT_UI_FORBIDDEN, &mut out)
            }
        };
        if ok == 0 || out.pbData.is_null() {
            return Err(AppError::invalid(format!("Windows data protection failed: {}", std::io::Error::last_os_error())));
        }
        // SAFETY: Windows returned `cbData` bytes at `pbData`; copied before the free.
        let bytes = unsafe { std::slice::from_raw_parts(out.pbData, out.cbData as usize) }.to_vec();
        // SAFETY: `pbData` was allocated by CryptProtectData/CryptUnprotectData.
        unsafe { LocalFree(out.pbData.cast()) };
        Ok(bytes)
    }

    pub fn seal(plain: &[u8]) -> AppResult<Vec<u8>> {
        run(plain, true)
    }

    pub fn unseal(sealed: &[u8]) -> AppResult<Vec<u8>> {
        run(sealed, false)
    }
}

/// Portable mode exists only on Windows.
#[cfg(not(windows))]
mod dpapi {
    use crate::error::{AppError, AppResult};

    pub fn seal(_plain: &[u8]) -> AppResult<Vec<u8>> {
        Err(AppError::invalid("the portable launcher is Windows-only"))
    }

    pub fn unseal(_sealed: &[u8]) -> AppResult<Vec<u8>> {
        Err(AppError::invalid("the portable launcher is Windows-only"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_session_file_is_no_session() {
        let dir = tempfile::tempdir().expect("tempdir");
        assert_eq!(read_sealed(&dir.path().join(SESSION_FILE)).expect("read"), None);
    }

    #[test]
    fn a_file_that_cannot_be_opened_is_no_session() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join(SESSION_FILE);
        std::fs::write(&path, b"not sealed for this user").expect("write");
        assert_eq!(read_sealed(&path).expect("read"), None);
    }

    #[cfg(windows)]
    #[test]
    fn the_session_round_trips_sealed() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join(SESSION_FILE);
        let secret = r#"{"origin":"https://titan.tf","cookie":"a.session_token=x"}"#;
        write_sealed(&path, secret).expect("write");
        let raw = std::fs::read(&path).expect("raw");
        assert!(!String::from_utf8_lossy(&raw).contains("session_token"), "sealed, not plain");
        assert_eq!(read_sealed(&path).expect("read").as_deref(), Some(secret));
    }

    /// Older launchers saved the session with keyring 3. This writes one as
    /// that did, so a keyring that looks elsewhere or reads it another way
    /// fails here instead of signing every player out (#3445).
    #[cfg(windows)]
    #[test]
    fn a_session_saved_by_an_older_launcher_opens() {
        use windows_sys::Win32::Security::Credentials::{
            CredWriteW, CREDENTIALW, CRED_PERSIST_ENTERPRISE, CRED_TYPE_GENERIC,
        };

        // Never the real entry of the person who runs the tests.
        const SERVICE: &str = "tf.titan.desktop.test";
        let wide = |text: &str| text.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let secret = r#"{"origin":"https://titan.tf","cookie":"a.session_token=x"}"#;
        let mut target = wide(&format!("{KEYRING_ACCOUNT}.{SERVICE}"));
        let mut user = wide(KEYRING_ACCOUNT);
        let mut comment = wide("keyring v3.6.3");
        let mut blob: Vec<u8> = secret.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let saved = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            Comment: comment.as_mut_ptr(),
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_ENTERPRISE,
            UserName: user.as_mut_ptr(),
            ..Default::default()
        };
        // SAFETY: every pointer is to a vector above that outlives the call,
        // the texts end with a zero, and the blob has the length given.
        let written = unsafe { CredWriteW(&saved, 0) };
        assert_ne!(written, 0, "{}", std::io::Error::last_os_error());

        let entry = keyring::Entry::new(SERVICE, KEYRING_ACCOUNT).expect("entry");
        let read = entry.get_password();
        entry.delete_credential().expect("delete");
        assert_eq!(read.expect("read"), secret);
    }

    #[test]
    fn installed_launchers_use_the_keyring() {
        assert_eq!(session_file(), None);
    }
}
