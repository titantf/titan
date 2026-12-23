//! Unpacks a mod's archive into an empty folder. Only game files come out:
//! programs, links, hidden files and paths that leave the folder never do.

use std::collections::HashSet;
use std::fs::File;
use std::io::{BufReader, BufWriter, Cursor, Read, Seek, Write};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use tokio_util::sync::CancellationToken;

use crate::content::manifest::{is_safe_path, LocalFile};
use crate::custom::detect::{vpk_entries, VpkEntry};
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy)]
pub enum Format {
    /// Files under `strip` go to the mod's folder; others are left out.
    Zip { strip: &'static str },
    /// A zip holding one VPK. It is unpacked to loose files: TF2 does not
    /// load a VPK from inside a folder of `tf/custom`.
    ZipVpk { vpk: &'static str },
    Rar { strip: &'static str },
    /// The spray's texture itself; its two small material files are ours.
    Spray,
    /// No archive: the launcher makes the files ([`super::payload_bar`]).
    Built,
}

const GAME_FILES: [&str; 15] = [
    "res", "txt", "vtf", "vmt", "wav", "mp3", "vdf", "png", "ttf", "otf", "dat", "rc", "cfg", "md",
    "pcf",
];
const MAX_FILES: usize = 5_000;
const MAX_UNPACKED: u64 = 512 * 1024 * 1024;
const MAX_VPK: u64 = 64 * 1024 * 1024;

const SPRAY_VTF: &str = "materials/vgui/logos/titan-qr.vtf";
/// The spray on a wall, and its picture in TF2's options.
const SPRAY_MATERIALS: [(&str, &str); 2] = [
    (
        "materials/vgui/logos/titan-qr.vmt",
        "\"LightmappedGeneric\"\n{\n\t\"$basetexture\" \"VGUI/logos/titan-qr\"\n\t\"$nolod\" 1\n\t\"$translucent\" 1\n\t\"$vertexalpha\" 1\n\t\"$vertexcolor\" 1\n}\n",
    ),
    (
        "materials/vgui/logos/ui/titan-qr.vmt",
        "\"UnlitGeneric\"\n{\n\t\"$translucent\" 1\n\t\"$basetexture\" \"VGUI/logos/titan-qr\"\n\t\"$vertexcolor\" 1\n\t\"$vertexalpha\" 1\n\t\"$no_fullbright\" 1\n\t\"$ignorez\" 1\n}\n",
    ),
];

pub fn spray_files(size: u64, sha256: &str) -> Vec<LocalFile> {
    let mut files = vec![LocalFile {
        path: SPRAY_VTF.to_owned(),
        size,
        sha256: sha256.to_owned(),
    }];
    files.extend(SPRAY_MATERIALS.iter().map(|(path, text)| LocalFile {
        path: (*path).to_owned(),
        size: text.len() as u64,
        sha256: hex::encode(Sha256::digest(text.as_bytes())),
    }));
    files
}

/// Like [`is_safe_path`], with the few more characters HUDs use in names
/// (mysthud keeps its options in `#customizations/`).
pub fn is_safe_mod_path(path: &str) -> bool {
    is_safe_path(&path.replace(['#', '\'', ',', '&', '!'], "_"))
}

pub fn join(base: &Path, path: &str) -> AppResult<PathBuf> {
    if !is_safe_mod_path(path) {
        return Err(AppError::UnsafePath(path.to_owned()));
    }
    Ok(path
        .split('/')
        .fold(base.to_path_buf(), |acc, part| acc.join(part)))
}

pub fn is_game_file(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, ext)| {
        GAME_FILES
            .iter()
            .any(|known| ext.eq_ignore_ascii_case(known))
    })
}

fn damaged(e: impl std::fmt::Display) -> AppError {
    log::warn!("a download could not be unpacked: {e}");
    AppError::invalid("The download is damaged and couldn't be unpacked. Try again.")
}

struct Unpacker<'a, P: Fn(u64, u64)> {
    dest: &'a Path,
    cancel: &'a CancellationToken,
    progress: P,
    files: Vec<LocalFile>,
    seen: HashSet<String>,
    unpacked: u64,
}

impl<P: Fn(u64, u64)> Unpacker<'_, P> {
    /// Checks a file's name; false when it is not one that TF2 loads.
    fn wants(&mut self, path: &str) -> AppResult<bool> {
        if self.cancel.is_cancelled() {
            return Err(AppError::Cancelled);
        }
        if !is_safe_mod_path(path) {
            return Err(AppError::UnsafePath(path.to_owned()));
        }
        if !is_game_file(path) {
            log::debug!("left out {path}: not a game file");
            return Ok(false);
        }
        if self.files.len() >= MAX_FILES || !self.seen.insert(path.to_lowercase()) {
            return Err(damaged("too many files, or one of them twice"));
        }
        Ok(true)
    }

    fn write(&mut self, path: &str, from: &mut dyn Read) -> AppResult<()> {
        let to = join(self.dest, path)?;
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut out = BufWriter::new(File::create(&to)?);
        let mut hash = Sha256::new();
        let mut buf = vec![0u8; 64 * 1024];
        let mut size = 0u64;
        loop {
            let n = from.read(&mut buf).map_err(damaged)?;
            if n == 0 {
                break;
            }
            size += n as u64;
            if self.unpacked + size > MAX_UNPACKED {
                return Err(damaged("it is too large"));
            }
            hash.update(&buf[..n]);
            out.write_all(&buf[..n])?;
        }
        out.flush()?;
        self.unpacked += size;
        self.files.push(LocalFile {
            path: path.to_owned(),
            size,
            sha256: hex::encode(hash.finalize()),
        });
        Ok(())
    }

    fn zip(&mut self, archive: impl Read + Seek, strip: &str) -> AppResult<()> {
        let mut zip = zip::ZipArchive::new(archive)?;
        let total = zip.len() as u64;
        for i in 0..zip.len() {
            let mut file = zip.by_index(i)?;
            let name = file
                .name()
                .map(std::borrow::Cow::into_owned)
                .map_err(damaged)?;
            let Some(path) = name
                .strip_prefix(strip)
                .filter(|_| file.is_file() && !file.is_symlink())
            else {
                continue;
            };
            if self.wants(path)? {
                self.write(path, &mut file)?;
            }
            (self.progress)(i as u64 + 1, total);
        }
        Ok(())
    }

    fn vpk(&mut self, archive: impl Read + Seek, vpk: &str) -> AppResult<()> {
        let mut zip = zip::ZipArchive::new(archive)?;
        let mut bytes = Vec::new();
        zip.by_name(vpk)?
            .take(MAX_VPK + 1)
            .read_to_end(&mut bytes)
            .map_err(damaged)?;
        if bytes.len() as u64 > MAX_VPK {
            return Err(damaged("it is too large"));
        }
        let entries = vpk_entries(&bytes).map_err(|e| damaged(format!("{e:?}")))?;
        let total = entries.len() as u64;
        for (i, entry) in entries.iter().enumerate() {
            if self.wants(&entry.path)? {
                let (preload, data) =
                    entry_bytes(&bytes, entry).ok_or_else(|| damaged("a file is cut off"))?;
                self.write(&entry.path, &mut preload.chain(data))?;
            }
            (self.progress)(i as u64 + 1, total);
        }
        Ok(())
    }

    fn rar(&mut self, archive: impl Read + Seek, strip: &str) -> AppResult<()> {
        let mut rar = rar_reader::Archive::new(archive).map_err(damaged)?;
        let files: Vec<Option<(String, u64)>> = rar
            .entries()
            .iter()
            .map(|e| {
                let name = e.name.replace('\\', "/");
                let path = name.strip_prefix(strip).filter(|_| e.is_file())?;
                Some((path.to_owned(), e.size))
            })
            .collect();
        let total = files.len() as u64;
        for (i, file) in files.into_iter().enumerate() {
            let Some((path, size)) = file else { continue };
            if size > MAX_VPK {
                return Err(damaged("it is too large"));
            }
            if self.wants(&path)? {
                let bytes = rar.extract_to_vec(i).map_err(damaged)?;
                self.write(&path, &mut Cursor::new(bytes))?;
            }
            (self.progress)(i as u64 + 1, total);
        }
        Ok(())
    }
}

fn entry_bytes<'a>(vpk: &'a [u8], entry: &VpkEntry) -> Option<(&'a [u8], &'a [u8])> {
    Some((
        vpk.get(entry.preload.clone())?,
        vpk.get(entry.data.clone()?)?,
    ))
}

/// Unpacks `archive` into `dest`; returns what it wrote, sorted by path.
pub fn unpack(
    archive: &Path,
    format: Format,
    dest: &Path,
    cancel: &CancellationToken,
    progress: impl Fn(u64, u64),
) -> AppResult<Vec<LocalFile>> {
    let mut out = Unpacker {
        dest,
        cancel,
        progress,
        files: Vec::new(),
        seen: HashSet::new(),
        unpacked: 0,
    };
    let mut file = BufReader::new(File::open(archive)?);
    match format {
        Format::Zip { strip } => out.zip(file, strip)?,
        Format::ZipVpk { vpk } => out.vpk(file, vpk)?,
        Format::Rar { strip } => out.rar(file, strip)?,
        Format::Spray => {
            out.write(SPRAY_VTF, &mut file)?;
            for (path, text) in SPRAY_MATERIALS {
                out.write(path, &mut Cursor::new(text))?;
            }
        }
        Format::Built => return Err(damaged("this one has no archive")),
    }
    let mut files = out.files;
    if files.is_empty() {
        return Err(damaged("it has no game files"));
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}
