// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Valve game files stay out of git (`bun run check:hygiene`). The repository
// is AGPL-3.0 and Valve's Team Fortress 2 files are not ours to relicense:
// the ones the project needs are listed in scripts/valve-assets/manifest.json
// and fetched at build or deploy time (README "License").
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "bun";
import { loadManifest } from "../valve-assets/fetch";

const ROOT = join(import.meta.dir, "..", "..");
const TRACKED = (() => {
	const out = spawnSync(["git", "ls-files", "-z"], { cwd: ROOT });
	if (out.exitCode !== 0) {
		throw new Error(out.stderr.toString());
	}
	return out.stdout.toString().split("\0").filter(Boolean);
})();
const MANIFEST = await loadManifest();

/** Source engine formats: models, textures and materials, packs, maps, particles, sounds. */
const GAME_FORMAT = /\.(mdl|vvd|vtx|phy|ani|vtf|vmt|vpk|bsp|pcf|wav|mp3|ogg)$/i;
/** Our own spray (a QR code), the one Source texture we made ourselves. */
const OWN_GAME_FILES = new Set([
	"apps/web/public/downloads/sprays/titan-qr.vtf",
	"apps/web/public/downloads/sprays/titan-qr.vmt",
]);
const TF2_FONT =
	/(^|\/)tf2[-_]?(build|secondary|professor)[^/]*\.(ttf|otf|woff2?)$/i;

describe("Valve game files are not committed", () => {
	test("no model, texture, material, map, pack, particle or sound file", () => {
		const offenders = TRACKED.filter(
			(path) => GAME_FORMAT.test(path) && !OWN_GAME_FILES.has(path)
		);
		expect(offenders).toEqual([]);
	});

	test("no TF2 font", () => {
		expect(TRACKED.filter((path) => TF2_FONT.test(path))).toEqual([]);
	});
});

describe("scripts/valve-assets/manifest.json", () => {
	test("lists each path once, with a FastDL https URL and a sha256", () => {
		const paths = MANIFEST.map((a) => a.path);
		expect(new Set(paths).size).toBe(paths.length);
		for (const asset of MANIFEST) {
			expect(asset.url.startsWith("https://zeus.titan.tf/tf/")).toBe(true);
			expect(asset.sha256).toMatch(/^[0-9a-f]{64}$/);
			expect(asset.bytes).toBeGreaterThan(0);
		}
	});

	test("no listed file is tracked, and git ignores every one", () => {
		expect(MANIFEST.filter((a) => TRACKED.includes(a.path))).toEqual([]);
		const out = spawnSync(
			["git", "check-ignore", "--no-index", ...MANIFEST.map((a) => a.path)],
			{ cwd: ROOT }
		);
		const ignored = out.stdout.toString().split("\n").filter(Boolean);
		expect(
			MANIFEST.map((a) => a.path).filter((p) => !ignored.includes(p))
		).toEqual([]);
	});

	test("the web image fetches each web file with the manifest's checksum", () => {
		const dockerfile = readFileSync(join(ROOT, "apps/web/Dockerfile"), "utf8");
		const web = MANIFEST.filter((a) => a.path.startsWith("apps/web/public/"));
		expect(web.length).toBeGreaterThan(0);
		for (const asset of web) {
			const target = `/app/${asset.path}`;
			const line = dockerfile
				.split("\n")
				.find((l) => l.startsWith("ADD ") && l.includes(` ${asset.url} `));
			expect(line).toBeDefined();
			expect(line).toContain(`--checksum=sha256:${asset.sha256}`);
			expect(line?.trimEnd().endsWith(` ${target}`)).toBe(true);
		}
	});

	test("the web image leaves each fetched folder readable", () => {
		const dockerfile = readFileSync(join(ROOT, "apps/web/Dockerfile"), "utf8");
		const lines = dockerfile.split("\n");
		const web = MANIFEST.filter((a) => a.path.startsWith("apps/web/public/"));
		const dirs = new Set(
			web.map((a) => `/app/${a.path.slice(0, a.path.lastIndexOf("/"))}`)
		);
		for (const dir of dirs) {
			const lastAdd = lines.findLastIndex(
				(l) => l.startsWith("ADD ") && l.includes(` ${dir}/`)
			);
			const chmod = lines.findIndex(
				(l) => l.startsWith("RUN chmod 755 ") && l.includes(` ${dir}`)
			);
			expect(chmod).toBeGreaterThan(lastAdd);
		}
	});

	test("the game files the configs name are in the manifest", () => {
		const pets = readFileSync(
			join(ROOT, "game/tf/addons/sourcemod/configs/pets.cfg"),
			"utf8"
		);
		const models = [
			...pets.matchAll(/"(models\/props_selbyen\/[^"]+\.mdl)"/g),
		].map((m) => `game/tf/${m[1]}`);
		expect(models.length).toBeGreaterThan(0);
		for (const model of new Set(models)) {
			expect(MANIFEST.some((a) => a.path === model)).toBe(true);
		}
		expect(existsSync(join(ROOT, "scripts/valve-assets/fetch.ts"))).toBe(true);
	});
});
