// Extracts TF2's own default HUD files (resource/ and the HUD scripts) from the
// local game's VPKs into a folder outside the repo, the base the HUD compiler
// builds on. Valve's files never go into git.
//
// Usage: bun run hud-base [--game <tf2 root>] [--out <dir>] in packages/tf-hud,
// or bun packages/tf-hud/tools/hud-base.ts [--game <tf2 root>] [--out <dir>]
// Defaults: E:\SteamLibrary\steamapps\common\Team Fortress 2 and E:\party-tf\hud-base

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import type { HudBaseManifest } from "../src/base/base-dir";
import { DEFAULT_HUD_BASE_DIR, HUD_BASE_MANIFEST } from "../src/base/base-dir";
import type { VpkArchive } from "../src/vpk/vpk";
import { openVpk } from "../src/vpk/vpk";

const DEFAULT_GAME = "E:/SteamLibrary/steamapps/common/Team Fortress 2";

/** What a HUD can override: every scheme and panel file, and the HUD scripts. */
function isHudFile(path: string): boolean {
	if (path.startsWith("resource/")) {
		return path.endsWith(".res");
	}
	return (
		path === "scripts/hudlayout.res" ||
		path === "scripts/chapterbackgrounds.txt" ||
		(path.startsWith("scripts/hudanimations") && path.endsWith(".txt"))
	);
}

const PATCH_VERSION = /^PatchVersion=(?<version>\S+)/mu;

function patchVersion(game: string): string {
	const inf = readFileSync(join(game, "tf", "steam.inf"), "utf8");
	return PATCH_VERSION.exec(inf)?.[1] ?? "unknown";
}

function main(): void {
	const { values } = parseArgs({
		options: {
			game: { default: DEFAULT_GAME, type: "string" },
			out: { default: DEFAULT_HUD_BASE_DIR, type: "string" },
		},
	});
	const { game, out } = values;
	// The game's own search order: tf before hl2, the first copy wins.
	const archives: [string, VpkArchive][] = [
		["tf/tf2_misc_dir.vpk", openVpk(join(game, "tf", "tf2_misc_dir.vpk"))],
		["hl2/hl2_misc_dir.vpk", openVpk(join(game, "hl2", "hl2_misc_dir.vpk"))],
	];
	const files: Record<string, string> = {};
	for (const [label, archive] of archives) {
		for (const path of archive.paths()) {
			if (!isHudFile(path) || files[path]) {
				continue;
			}
			const bytes = archive.read(path);
			if (!bytes) {
				continue;
			}
			const dest = join(out, path);
			mkdirSync(dirname(dest), { recursive: true });
			writeFileSync(dest, bytes);
			files[path] = label;
		}
	}
	const manifest: HudBaseManifest = {
		extractedAt: new Date().toISOString(),
		files,
		patchVersion: patchVersion(game),
	};
	writeFileSync(
		join(out, HUD_BASE_MANIFEST),
		`${JSON.stringify(manifest, null, "\t")}\n`
	);
	process.stdout.write(
		`hud-base: ${Object.keys(files).length} files, patch ${manifest.patchVersion}, in ${out}\n`
	);
}

main();
