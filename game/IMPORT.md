# Game server (imported from titantf/server)

Imported from `titantf/server` @ fa03bb4 (TF2 server tree: `tf/`, `custom/`, `scripts/`).
The original GitHub workflows (`.github-legacy/`) and the legacy build/package scripts
(`scripts/{install,build,package,content,version}.sh`) were deleted after the import; git
history keeps them.

Hard-coded credentials from upstream were replaced with empty values / `${{ secrets.* }}` on import
(database passwords and host, Steam Web API key, rcon_password literals, Discord webhook URLs/tokens).
`configs/RemoteTargets.cfg` (FTP targets for tEasyFTP / tAutoDemoUpload) is gitignored; both
plugins and the example config were removed on 2026-12-04.

Also removed from the tree after the import (docs/game/VENDOR.md): the SourceMod 1.11 /
Metamod 2.0 / REST in Pawn binaries (now fetched from `game/vendor/lock.json`, checksummed), the
2019 GeoLite2-City database (fetched by geoipupdate at deploy), the Windows `spcomp.exe` /
`compile.exe` and the legacy build outputs `core.smx` / `base.smx`. CI's gitleaks scan
(docs/ops/secret-scanning.md) has a KeyValues password rule so this kind of miss fails CI.
