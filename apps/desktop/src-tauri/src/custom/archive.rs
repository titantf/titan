//! Writes the zips of the custom folder: a backup, or one HUD as a file.

use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::CompressionMethod;

use crate::error::{AppError, AppResult};

/// Already-compressed formats are stored, everything else deflated.
const STORED_EXTENSIONS: [&str; 7] = ["vpk", "vtf", "mp3", "ogg", "bsp", "zip", "bz2"];

/// The player picked this path in a save dialog; only a zip is written there.
pub fn check_dest(dest: &Path) -> AppResult<()> {
    if dest.extension().is_some_and(|e| e.eq_ignore_ascii_case("zip")) {
        Ok(())
    } else {
        Err(AppError::invalid("The file name must end with .zip."))
    }
}

/// Writes `files` (path, name in the zip) to `dest`, with an optional first
/// file made here. `dest` only appears, or is replaced, once it is complete.
pub fn write(
    dest: &Path,
    files: &[(PathBuf, String)],
    first: Option<(&str, Vec<u8>)>,
    progress: impl Fn(u64, u64),
) -> AppResult<()> {
    let tmp = dest.with_extension("zip.tmp");
    let written = write_to(&tmp, files, first, &progress)
        .and_then(|()| Ok(std::fs::rename(&tmp, dest)?))
        .map_err(from_drive);
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written?;
    let total = files.len() as u64;
    progress(total, total);
    Ok(())
}

/// The zip writer wraps what the drive says, such as that it is full. Told as
/// the drive's own error, the player doesn't read that a zip is damaged.
fn from_drive(error: AppError) -> AppError {
    match error {
        AppError::Zip(zip::result::ZipError::Io(e)) => AppError::Io(e),
        other => other,
    }
}

fn write_to(
    tmp: &Path,
    files: &[(PathBuf, String)],
    first: Option<(&str, Vec<u8>)>,
    progress: &impl Fn(u64, u64),
) -> AppResult<()> {
    let total = files.len() as u64;
    let mut zip = zip::ZipWriter::new(BufWriter::new(File::create(tmp)?));
    if let Some((name, data)) = first {
        zip.start_file(name, SimpleFileOptions::default())?;
        zip.write_all(&data)?;
    }
    for (i, (path, name)) in files.iter().enumerate() {
        let ext = Path::new(name)
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default();
        let method = if STORED_EXTENSIONS.contains(&ext.as_str()) {
            CompressionMethod::Stored
        } else {
            CompressionMethod::Deflated
        };
        let options = SimpleFileOptions::default()
            .compression_method(method)
            .large_file(std::fs::metadata(path).map(|m| m.len() >= u64::from(u32::MAX)).unwrap_or(false));
        zip.start_file(name.as_str(), options)?;
        std::io::copy(&mut BufReader::new(File::open(path)?), &mut zip)?;
        if i % 25 == 0 {
            progress(i as u64, total);
        }
    }
    zip.finish()?.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::io::{Error, ErrorKind};

    use zip::result::ZipError;

    use super::*;

    #[test]
    fn a_full_drive_is_not_a_damaged_zip() {
        let full = AppError::Zip(ZipError::Io(Error::from(ErrorKind::StorageFull)));
        assert!(from_drive(full).is_drive_full());
        let damaged = from_drive(AppError::Zip(ZipError::FileNotFound));
        assert!(matches!(damaged, AppError::Zip(_)), "{damaged}");
    }
}
