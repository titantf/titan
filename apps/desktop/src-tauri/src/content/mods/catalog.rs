//! The HUDs and mods of the Downloads page. Each is downloaded from where its
//! author publishes it and checked against the SHA-256 of the archive and of
//! every file in it (`lists/<key>.txt`: hash, size, path), so nothing changes
//! without a launcher release. mysthud is Titan's own and follows its GitHub
//! releases instead (see [`super::release`]). The payload bar one is made from
//! the player's own TF2 (see [`super::payload_bar`]).

use super::unpack::Format;
use crate::content::manifest::LocalFile;

/// Mods that replace the same part of TF2: only one of them can be on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Group {
    /// A whole HUD.
    Hud,
    /// Only the Mann vs. Machine upgrade station of a HUD.
    UpgradeHud,
}

#[derive(Debug)]
pub struct Mod {
    /// Also its folder: `tf/custom/titan-<key>`. TF2 reads the folders in
    /// alphabetical order, so `mvm-upgrades*` wins over `mysthud`.
    pub key: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub group: Option<Group>,
    pub version: &'static str,
    pub published_at: &'static str,
    pub url: &'static str,
    pub size: u64,
    pub sha256: &'static str,
    pub format: Format,
    pub contents: Contents,
}

/// What the archive must hold.
#[derive(Debug)]
pub enum Contents {
    /// Exactly these files.
    Listed(&'static str),
    Spray,
    /// Newer versions come from a GitHub release; the archive's own digest
    /// is what is checked.
    Release { files: u64 },
    /// Made here from TF2's own files; there is no archive.
    Built,
}

pub const MODS: &[Mod] = &[
    Mod {
        key: "mysthud",
        name: "mysthud",
        description: "A clean, minimal TF2 HUD.",
        group: Some(Group::Hud),
        version: "1.0.7",
        published_at: "2026-12-16T06:54:55Z",
        url: "https://github.com/titantf/mysthud/releases/download/v1.0.7/mysthud.zip",
        size: 12_378_818,
        sha256: "8d242df0e779bd25473ac8aa523da7d1ea368cbfaeebaeac64ddb68248433a49",
        format: Format::Zip { strip: "" },
        contents: Contents::Release { files: 638 },
    },
    Mod {
        key: "mvm-upgrades",
        name: "Enhanced MvM Upgrade HUD",
        description: "The upgrade station for Machine Attacks, in the classic TF2 look. It has room for the long upgrade lists of the newer maps.",
        group: Some(Group::UpgradeHud),
        version: "2023.02.04",
        published_at: "2023-02-04T15:05:45Z",
        url: "https://gamebanana.com/dl/930799",
        size: 46_114,
        sha256: "f2cea6b2783c33c6e97e4fdc6ae5eda60e751adcd55d7c9fe5161481e0886a11",
        format: Format::Zip { strip: "Enhanced MvM Upgrade Hud (Classic Style)/" },
        contents: Contents::Listed(include_str!("lists/mvm-upgrades.txt")),
    },
    Mod {
        key: "mvm-upgrades-ma",
        name: "Enhanced MvM Upgrade HUD (Machine Attacks look)",
        description: "The same upgrade station for Machine Attacks, in the Machine Attacks look.",
        group: Some(Group::UpgradeHud),
        version: "2023.02.04",
        published_at: "2023-02-04T15:05:45Z",
        url: "https://gamebanana.com/dl/930799",
        size: 46_114,
        sha256: "f2cea6b2783c33c6e97e4fdc6ae5eda60e751adcd55d7c9fe5161481e0886a11",
        format: Format::Zip { strip: "Enhanced MvM Upgrade Hud (Machine Attack Style)/" },
        contents: Contents::Listed(include_str!("lists/mvm-upgrades-ma.txt")),
    },
    Mod {
        key: "mvm-upgrades-premium",
        name: "Premium Upgrades HUD",
        description: "The older \"Blue Moon Update\" upgrade station for Machine Attacks. Use it only for older maps.",
        group: Some(Group::UpgradeHud),
        version: "4.1",
        published_at: "2018-03-30T16:40:15Z",
        url: "https://gamebanana.com/dl/377913",
        size: 22_060,
        sha256: "6d5559611dc9d266cbbe2fb2bcc0f1217fdea779eecfe02ea6f712af23514c70",
        format: Format::Rar { strip: "Premium Upgrade Hud for Machine Attacks V4.1/" },
        contents: Contents::Listed(include_str!("lists/mvm-upgrades-premium.txt")),
    },
    Mod {
        key: "particle-reduction",
        name: "Particle Reduction",
        description: "Fewer particle effects from some weapons in Machine Attacks, for better performance.",
        group: None,
        version: "2022.08.13",
        published_at: "2022-08-13T10:55:39Z",
        url: "https://gamebanana.com/dl/847786",
        size: 217_905,
        sha256: "f5c22b2f1e922ed60373e20e0d7ef92f86d034a156904b474691dfe5e961acc9",
        format: Format::ZipVpk { vpk: "Particle Reduction.vpk" },
        contents: Contents::Listed(include_str!("lists/particle-reduction.txt")),
    },
    Mod {
        key: "main-menu",
        name: "Main Menu Backgrounds",
        description: "Swaps TF2's four main menu backgrounds (2Fort, Gravel Pit, Upward and Mann vs. Machine) for Titan scenes made in SFM. Custom HUDs with their own main menu hide them.",
        group: None,
        version: "2021.08.29",
        published_at: "2021-08-29T00:00:00Z",
        url: "https://drive.usercontent.google.com/download?id=1gx81F3pKmX5dtjvTXm2cd3s6N3PFL02e&export=download&confirm=t",
        size: 7_930_764,
        sha256: "f29c38712165123e912685ce5f639653a5cd3ad902857a7366514c72966cb2de",
        format: Format::ZipVpk { vpk: "Titan Main Menu Backgrounds.vpk" },
        contents: Contents::Listed(include_str!("lists/main-menu.txt")),
    },
    Mod {
        key: "qr-spray",
        name: "Titan QR spray",
        description: "A QR code on a Titan blue tile, with the Titan sword in the middle. It opens titan.tf.",
        group: None,
        version: "2026.12.11",
        published_at: "2026-12-11T00:00:00Z",
        url: "https://titan.tf/downloads/sprays/titan-qr.vtf",
        size: 131_280,
        sha256: "5fdfbd4d1ac6e5e468bc8a92eadf8d0b99d1ef1fb71bccb26c0009a5fcb23219",
        format: Format::Spray,
        contents: Contents::Spray,
    },
    Mod {
        key: "payload-bar",
        name: "Clear Payload Bar",
        description: "Moves TF2's empty bomb meter off the payload bar on Attack on Teufort payload maps. For TF2's default HUD only.",
        group: None,
        version: "1.0",
        published_at: "2026-12-23T00:00:00Z",
        url: "",
        size: 5_061,
        sha256: "",
        format: Format::Built,
        contents: Contents::Built,
    },
];

pub fn find(key: &str) -> Option<&'static Mod> {
    MODS.iter().find(|m| m.key == key)
}

impl Mod {
    /// The files it installs, when they are known without its archive.
    pub fn files(&self) -> Option<Vec<LocalFile>> {
        let mut files: Vec<LocalFile> = match self.contents {
            Contents::Listed(list) => list.lines().filter_map(parse_line).collect(),
            Contents::Spray => super::unpack::spray_files(self.size, self.sha256),
            Contents::Release { .. } | Contents::Built => return None,
        };
        files.sort_by(|a, b| a.path.cmp(&b.path));
        Some(files)
    }
}

/// `<sha256> <size> <path>`; the path may hold spaces.
fn parse_line(line: &str) -> Option<LocalFile> {
    let mut parts = line.splitn(3, ' ');
    let (sha256, size, path) = (parts.next()?, parts.next()?, parts.next()?);
    Some(LocalFile {
        path: path.to_owned(),
        size: size.parse().ok()?,
        sha256: sha256.to_owned(),
    })
}
