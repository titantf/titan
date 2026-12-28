//! Download lanes for a pack install (titan#581).
//!
//! Packs hold thousands of tiny files (Titan Core: 6,351 of its 7,275 files
//! are under 100 KB). Their time is round trips and per-file disk work, not
//! bandwidth, so they get their own wide lane next to the big files.

use std::path::Path;

use futures_util::{stream, TryStreamExt};
use tokio_util::sync::CancellationToken;

use super::download::{self, Counters};
use super::manifest::{join_safe, ManifestFile};
use crate::error::{AppError, AppResult};

/// Files below this size go on the small-file lane. We Are Titan's pictures are
/// about 360 KB each: 4 at a time, their install was mostly waiting for answers.
pub const SMALL_FILE: u64 = 1 << 20;
/// Parallel requests on the small-file lane. It runs at the same time as the
/// big files (which use the user's concurrency setting), so the speed no
/// longer swings between a burst of big files and a crawl of tiny ones.
pub const SMALL_CONCURRENCY: usize = 24;
/// Files from this size up are fsynced before the rename. Smaller ones skip it:
/// on Windows each fsync is a disk round trip (plus an antivirus scan). A file
/// cut short by a power loss fails its sha256 on the next run and is fetched again.
const SYNC_MIN_SIZE: u64 = 1 << 20;

/// Splits files into (small, large) by `SMALL_FILE`, keeping their order.
pub fn split_by_size(files: &[ManifestFile]) -> (Vec<&ManifestFile>, Vec<&ManifestFile>) {
    files.iter().partition(|f| f.size < SMALL_FILE)
}

/// Downloads `files` into `staging`, `limit` at a time.
pub async fn fetch_files(
    client: &reqwest::Client,
    files: Vec<&ManifestFile>,
    limit: usize,
    staging: &Path,
    counters: &Counters,
    cancel: &CancellationToken,
) -> AppResult<()> {
    stream::iter(files.into_iter().map(Ok::<_, AppError>))
        .try_for_each_concurrent(limit.max(1), |file| async move {
            let dest = join_safe(staging, &file.path)?;
            download::download_file(client, file, &dest, counters, cancel).await
        })
        .await
}

/// Flushes a finished download to disk when it is `SYNC_MIN_SIZE` or bigger.
pub async fn sync_if_large(out: &tokio::fs::File, size: u64) -> std::io::Result<()> {
    if size >= SYNC_MIN_SIZE {
        out.sync_all().await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str, size: u64) -> ManifestFile {
        ManifestFile { path: path.into(), size, sha256: String::new(), url: String::new() }
    }

    #[test]
    fn splits_small_and_large_files_in_order() {
        let files = vec![
            file("a.vmt", 400),
            file("b.mdl", SMALL_FILE),
            file("c.vtf", SMALL_FILE - 1),
            file("d.vpk", 50 * 1024 * 1024),
        ];
        let (small, large) = split_by_size(&files);
        let names = |v: Vec<&ManifestFile>| v.into_iter().map(|f| f.path.clone()).collect::<Vec<_>>();
        assert_eq!(names(small), ["a.vmt", "c.vtf"]);
        assert_eq!(names(large), ["b.mdl", "d.vpk"]);
    }

    #[test]
    fn pictures_go_on_the_wide_lane() {
        let files = vec![file("2021/2021-10-23 a.jpg", 360 * 1024), file("maps/a.bsp", 8 * 1024 * 1024)];
        let (small, large) = split_by_size(&files);
        assert_eq!((small.len(), large.len()), (1, 1));
        assert_eq!(small[0].path, "2021/2021-10-23 a.jpg");
    }
}
