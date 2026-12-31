//! Resumable, verified downloads with retry + exponential backoff.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use reqwest::header::{HeaderMap, CACHE_CONTROL, PRAGMA, RANGE};
use reqwest::StatusCode;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use super::manifest::{join_safe, ManifestFile};
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;

/// Tries while the server answers, but wrongly. A lost connection has
/// [`LOST_LIMIT`] instead.
const MAX_ATTEMPTS: u32 = 5;
/// How long a download waits for a lost connection to come back (#2478).
const LOST_LIMIT: Duration = Duration::from_secs(if cfg!(test) { 2 } else { 180 });
/// A checksum mismatch is retried once, bypassing caches; a second mismatch
/// means the server (or a CDN in front of it) serves different bytes.
pub const MAX_CHECKSUM_ATTEMPTS: u32 = 2;
const BASE_BACKOFF_MS: u64 = 500;
const MAX_BACKOFF_MS: u64 = 15_000;
const HASH_BUFFER: usize = 1 << 20;

/// Shared counters read by the progress ticker.
#[derive(Default)]
pub struct Counters {
    /// Bytes of the pending files that are on disk (resumed + fetched).
    pub bytes: AtomicU64,
    /// Every byte this run downloaded, for the speed. Unlike `bytes` it never
    /// falls, and `.part` files of an earlier run don't count.
    fetched: AtomicU64,
    pub files: AtomicU64,
    /// A download lost its connection since the ticker last looked.
    lost: AtomicBool,
    /// The data centre that sent the latest file.
    served_from: Mutex<Option<String>>,
}

/// The airport code of the Cloudflare data centre that answered: the end of
/// `cf-ray: 8f2a1c0d3e4b5a69-SIN` (#1928).
fn data_centre(headers: &HeaderMap) -> Option<String> {
    let (_, code) = headers.get("cf-ray")?.to_str().ok()?.rsplit_once('-')?;
    let known = code.len() == 3 && code.bytes().all(|b| b.is_ascii_uppercase());
    known.then(|| code.to_owned())
}

fn saturating_sub(counter: &AtomicU64, n: u64) {
    // CAS loop (not `fetch_update`, deprecated in newer toolchains for
    // `try_update`, which is above the MSRV).
    let mut current = counter.load(Ordering::Relaxed);
    while let Err(actual) =
        counter.compare_exchange_weak(current, current.saturating_sub(n), Ordering::Relaxed, Ordering::Relaxed)
    {
        current = actual;
    }
}

impl Counters {
    fn add(&self, n: u64) {
        self.bytes.fetch_add(n, Ordering::Relaxed);
        self.fetched.fetch_add(n, Ordering::Relaxed);
    }

    /// Bytes of a `.part` file that were already here.
    fn add_resumed(&self, n: u64) {
        self.bytes.fetch_add(n, Ordering::Relaxed);
    }

    /// Takes back the bytes of a file that starts over.
    fn sub(&self, n: u64) {
        saturating_sub(&self.bytes, n);
    }

    /// Bytes downloaded by this run.
    pub fn fetched(&self) -> u64 {
        self.fetched.load(Ordering::Relaxed)
    }

    /// Whether a download lost its connection since the last call.
    pub fn take_lost(&self) -> bool {
        self.lost.swap(false, Ordering::Relaxed)
    }

    /// Notes where an answer came from. One that doesn't say changes nothing.
    fn note_served(&self, headers: &HeaderMap) {
        let Some(code) = data_centre(headers) else { return };
        if let Ok(mut served_from) = self.served_from.lock() {
            *served_from = Some(code);
        }
    }

    /// The data centre the files come from, as its airport code.
    pub fn served_from(&self) -> Option<String> {
        self.served_from.lock().ok()?.clone()
    }
}

/// Exponential backoff with deterministic jitter: 0.5s, 1s, 2s, 4s… (≤ 15s).
pub fn backoff(attempt: u32, salt: u64) -> Duration {
    let exp = BASE_BACKOFF_MS
        .saturating_mul(1u64 << attempt.clamp(1, 10).saturating_sub(1))
        .min(MAX_BACKOFF_MS);
    let jitter = (salt.wrapping_mul(2_654_435_761) >> 7) % (exp / 4 + 1);
    Duration::from_millis(exp + jitter)
}

/// No answer, or one that was cut off halfway.
fn is_lost(error: &AppError) -> bool {
    match error {
        AppError::Io(e) => e.kind() == std::io::ErrorKind::UnexpectedEof,
        _ => error.is_unreachable(),
    }
}

/// Whether and when a failed download goes on. A connection that drops for a
/// minute doesn't end an install of an hour, and neither do many short drops:
/// every byte that still arrives starts the count again.
#[derive(Default)]
pub struct Patience {
    /// Tries since the last new byte, for the wait between them.
    tries: u32,
    /// Wrong answers since the last new byte.
    faults: u32,
    /// The most bytes there were after a try.
    best: u64,
    lost_since: Option<Instant>,
}

impl Patience {
    /// How long to wait before the next try, `None` to give up. `have`: the
    /// bytes on disk after the one that failed.
    pub fn again(&mut self, error: &AppError, have: u64, salt: u64) -> Option<Duration> {
        if !error.is_retryable() {
            return None;
        }
        if have > self.best {
            *self = Self { best: have, ..Self::default() };
        }
        self.tries += 1;
        if is_lost(error) {
            if self.lost_since.get_or_insert_with(Instant::now).elapsed() >= LOST_LIMIT {
                return None;
            }
        } else {
            self.lost_since = None;
            self.faults += 1;
            if self.faults >= MAX_ATTEMPTS {
                return None;
            }
        }
        Some(backoff(self.tries, salt ^ u64::from(self.tries)))
    }
}

/// Bytes of an unfinished download.
pub async fn size_of(part: &Path) -> u64 {
    tokio::fs::metadata(part).await.map(|meta| meta.len()).unwrap_or(0)
}

/// sha256 + size of a file (blocking).
pub fn hash_file_blocking(path: &Path) -> std::io::Result<(String, u64)> {
    let (hasher, size) = hash_reader(std::fs::File::open(path)?, None)?;
    Ok((hex::encode(hasher.finalize()), size))
}

/// Feeds `reader` into a sha256 in `HASH_BUFFER` chunks. With `cancel`, it
/// stops between chunks once cancelled (`ErrorKind::Interrupted`), so a
/// multi-GB file doesn't hold up Cancel all until its last byte (titan#1100).
fn hash_reader(mut reader: impl Read, cancel: Option<&CancellationToken>) -> std::io::Result<(Sha256, u64)> {
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; HASH_BUFFER];
    let mut size = 0u64;
    loop {
        if cancel.is_some_and(CancellationToken::is_cancelled) {
            return Err(std::io::Error::new(std::io::ErrorKind::Interrupted, "cancelled"));
        }
        let n = reader.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        size += n as u64;
    }
    Ok((hasher, size))
}

/// `hash_reader` result, with a stop for `cancel` mapped to `Cancelled`.
fn hash_cancellable(reader: impl Read, cancel: &CancellationToken) -> AppResult<(Sha256, u64)> {
    hash_reader(reader, Some(cancel)).map_err(|e| {
        if cancel.is_cancelled() {
            AppError::Cancelled
        } else {
            e.into()
        }
    })
}

/// sha256 + size of a file (blocking), checking `cancel` between 1 MiB chunks.
pub fn hash_file_blocking_cancellable(path: &Path, cancel: &CancellationToken) -> AppResult<(String, u64)> {
    let (hasher, size) = hash_cancellable(std::fs::File::open(path)?, cancel)?;
    Ok((hex::encode(hasher.finalize()), size))
}

/// sha256 + size of a file on the blocking pool. Ends with `Cancelled` within
/// one chunk of `cancel` firing.
pub async fn hash_file(path: PathBuf, cancel: &CancellationToken) -> AppResult<(String, u64)> {
    let cancel = cancel.clone();
    crate::low_priority::spawn(move || hash_file_blocking_cancellable(&path, &cancel)).await?
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().map(|n| n.to_os_string()).unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

/// Whether an antivirus took a file away: it is gone, or Windows says why
/// (ERROR_VIRUS_INFECTED, ERROR_VIRUS_DELETED).
fn is_taken(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::NotFound || matches!(e.raw_os_error(), Some(225 | 226))
}

fn removed(part: &Path) -> AppError {
    AppError::Removed { path: part.with_extension("").display().to_string() }
}

/// What went wrong with the unfinished file `part` (#3288).
fn part_fault(part: &Path, e: std::io::Error) -> AppError {
    if is_taken(&e) {
        removed(part)
    } else {
        fsutil::wrap("cannot write", part, e)
    }
}

/// Opens `part` to go on with it or to start over.
async fn open_part(part: &Path, resumed: bool) -> AppResult<tokio::fs::File> {
    let mut options = tokio::fs::OpenOptions::new();
    options.create(true).write(true).append(resumed).truncate(!resumed);
    let opened = match options.open(part).await {
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied && fsutil::clear_readonly(part) => {
            options.open(part).await
        }
        opened => opened,
    };
    opened.map_err(|e| part_fault(part, e))
}

async fn drop_part(part: &Path) -> AppResult<()> {
    let part = part.to_path_buf();
    tokio::task::spawn_blocking(move || fsutil::clear(&part)).await?
}

/// The sha256 so far and the size of what an earlier try left.
async fn hash_part(part: &Path, cancel: &CancellationToken) -> AppResult<(Sha256, u64)> {
    let (part, cancel) = (part.to_path_buf(), cancel.clone());
    crate::low_priority::spawn(move || {
        let file = std::fs::File::open(&part).map_err(|e| part_fault(&part, e))?;
        hash_cancellable(file, &cancel).map_err(|e| match e {
            AppError::Io(e) => part_fault(&part, e),
            other => other,
        })
    })
    .await?
}

/// Bytes of `files` that `staging` doesn't hold yet: a file that was stopped
/// halfway goes on where it was.
pub async fn bytes_left(files: &[ManifestFile], staging: &Path) -> AppResult<u64> {
    let mut left = 0u64;
    for file in files {
        let have = size_of(&part_path(&join_safe(staging, &file.path)?)).await;
        // A longer one starts over.
        left = left.saturating_add(if have <= file.size { file.size - have } else { file.size });
    }
    Ok(left)
}

/// Downloads `file` to `dest` (via `dest.part`), resuming partial data,
/// retrying transient failures and verifying size + sha256.
pub async fn download_file(
    client: &reqwest::Client,
    file: &ManifestFile,
    dest: &Path,
    counters: &Counters,
    cancel: &CancellationToken,
) -> AppResult<()> {
    let mut patience = Patience::default();
    let mut checksum_failures = 0;
    loop {
        // After a checksum mismatch, ask caches for a fresh copy.
        let fresh = checksum_failures > 0;
        let error = match try_download(client, file, dest, counters, cancel, fresh).await {
            Ok(()) => {
                counters.files.fetch_add(1, Ordering::Relaxed);
                return Ok(());
            }
            Err(e) => e,
        };
        if cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        if matches!(error, AppError::Checksum { .. }) {
            checksum_failures += 1;
            if checksum_failures >= MAX_CHECKSUM_ATTEMPTS {
                return Err(error);
            }
        }
        if is_lost(&error) {
            counters.lost.store(true, Ordering::Relaxed);
        }
        let Some(delay) = patience.again(&error, size_of(&part_path(dest)).await, file.size) else {
            return Err(error);
        };
        log::warn!("{}: {error}; again in {delay:?}", file.path);
        tokio::select! {
            () = tokio::time::sleep(delay) => {}
            () = cancel.cancelled() => return Err(AppError::Cancelled),
        }
    }
}

async fn try_download(
    client: &reqwest::Client,
    file: &ManifestFile,
    dest: &Path,
    counters: &Counters,
    cancel: &CancellationToken,
    fresh: bool,
) -> AppResult<()> {
    if let Some(parent) = dest.parent() {
        fsutil::create_dir_all(parent).await?;
    }
    let part = part_path(dest);
    let fault = |e: std::io::Error| part_fault(&part, e);

    // Resume: hash what we already have.
    let mut hasher = Sha256::new();
    let mut offset = match tokio::fs::metadata(&part).await {
        Ok(meta) if meta.len() <= file.size => meta.len(),
        Ok(_) => {
            drop_part(&part).await?;
            0
        }
        Err(_) => 0,
    };
    if offset > 0 {
        (hasher, offset) = hash_part(&part, cancel).await?;
    }
    // Bytes of this file currently counted in the progress total.
    let mut counted = offset;
    counters.add_resumed(offset);

    let result = async {
        if offset < file.size || file.size == 0 {
            let mut request = client.get(&file.url);
            if offset > 0 {
                request = request.header(RANGE, format!("bytes={offset}-"));
            }
            if fresh {
                request = request.header(CACHE_CONTROL, "no-cache").header(PRAGMA, "no-cache");
            }
            let response = tokio::select! {
                r = request.send() => r?,
                () = cancel.cancelled() => return Err(AppError::Cancelled),
            };
            if response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
                drop_part(&part).await?;
                return Err(AppError::Checksum { path: file.path.clone() });
            }
            let response = api::check(response).await?;
            counters.note_served(response.headers());
            let resumed = offset > 0 && response.status() == StatusCode::PARTIAL_CONTENT;
            if offset > 0 && !resumed {
                // Server ignored the range: start over.
                hasher = Sha256::new();
                counters.sub(counted);
                counted = 0;
                offset = 0;
            }
            let mut out = open_part(&part, resumed).await?;
            let mut stream = response.bytes_stream();
            let mut written = offset;
            loop {
                let chunk = tokio::select! {
                    c = stream.next() => c,
                    () = cancel.cancelled() => {
                        out.flush().await.map_err(fault)?;
                        return Err(AppError::Cancelled);
                    }
                };
                let Some(chunk) = chunk else { break };
                let chunk = match chunk {
                    Ok(chunk) => chunk,
                    Err(e) => {
                        // What arrived is kept for the next try.
                        out.flush().await.map_err(fault)?;
                        return Err(e.into());
                    }
                };
                written += chunk.len() as u64;
                if written > file.size {
                    drop(out);
                    drop_part(&part).await?;
                    return Err(AppError::Checksum { path: file.path.clone() });
                }
                out.write_all(&chunk).await.map_err(fault)?;
                hasher.update(&chunk);
                counters.add(chunk.len() as u64);
                counted += chunk.len() as u64;
            }
            out.flush().await.map_err(fault)?;
            super::lanes::sync_if_large(&out, file.size).await.map_err(fault)?;
        }
        let digest = hex::encode(hasher.finalize());
        let size = tokio::fs::metadata(&part).await.map_err(fault)?.len();
        if size != file.size || digest != file.sha256 {
            drop_part(&part).await?;
            return Err(AppError::Checksum { path: file.path.clone() });
        }
        // Antivirus scanners briefly lock freshly written files on Windows.
        fsutil::replace_async(&part, dest).await.map_err(|e| match e {
            AppError::Fs { source, .. } if is_taken(&source) => removed(&part),
            other => other,
        })
    }
    .await;

    if let Err(e) = &result {
        // Keep partial bytes counted only when we stopped for cancellation
        // (they will be resumed); otherwise roll back this file's progress.
        if !matches!(e, AppError::Cancelled) {
            counters.sub(counted);
        }
    }
    result
}

#[cfg(test)]
mod tests;
