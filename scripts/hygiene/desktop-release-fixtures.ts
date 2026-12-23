// Fixtures for desktop-release*.test.ts: fake Tauri builds staged the way
// desktop.yml's build matrix stages them, and the publish step's manifest.
import { afterAll } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LatestJson, UpdaterKey } from "../release/desktop-assets";
import { manifest, stage } from "../release/desktop-assets";

/** Scratch space shared by every test file that imports this module. */
export const tmp = mkdtempSync(join(tmpdir(), "desktop-release-"));

let scratchUsers = 0;

/**
 * Call once at the top of each test file: the scratch space is removed
 * after the last file using it (bun test fires no process exit event).
 * The fixtures recreate folders as needed, so the file order does not matter.
 */
export function claimScratch() {
	scratchUsers += 1;
	afterAll(() => {
		scratchUsers -= 1;
		if (scratchUsers === 0) {
			rmSync(tmp, { recursive: true, force: true });
		}
	});
}

export const hex = (data: string | Uint8Array) =>
	createHash("sha256").update(data).digest("hex");

/** The release file a latest.json url points at. */
export const fileOf = (url: string) =>
	decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? "");

export function fakeBuild(
	dir: string,
	files: Record<string, string>
): string[] {
	mkdirSync(dir, { recursive: true });
	return Object.entries(files).map(([name, body]) => {
		writeFileSync(join(dir, name), body);
		return join(dir, name);
	});
}

/** Stages fake builds (one artifact per key) and returns the assets dir. */
export function stageAll(
	name: string,
	builds: Partial<Record<UpdaterKey, Record<string, string>>>
): string {
	const assets = join(tmp, name, "assets");
	for (const [key, files] of Object.entries(builds)) {
		const paths = fakeBuild(join(tmp, name, "build", key), files);
		stage(paths, key as UpdaterKey, join(assets, `desktop-${key}`));
	}
	return assets;
}

/** The publish step's manifest for desktop-v0.1.0, with a fixed clock. */
export const manifestOf = (
	dir: string,
	extra: { baseUrl?: string; liveFeed?: unknown; version?: string } = {}
) =>
	manifest({
		dir,
		repo: "titantf/hype",
		tag: "desktop-v0.1.0",
		version: "0.1.0",
		notes: "n",
		now: new Date("2026-10-25T00:00:00Z"),
		...extra,
	});

export const latestOf = (dir: string): LatestJson =>
	JSON.parse(readFileSync(join(dir, "release", "latest.json"), "utf8"));

/** A fresh `bun` process can take seconds to start on a busy Windows PC. */
export const CLI_TIMEOUT_MS = 30_000;

/** Runs `desktop-assets.ts manifest` as the workflow does, plus `extra` flags. */
export function runManifestCli(dir: string, ...extra: string[]) {
	const run = spawnSync(process.execPath, [
		join(import.meta.dir, "../release/desktop-assets.ts"),
		"manifest",
		"--dir",
		dir,
		"--repo",
		"titantf/hype",
		"--tag",
		"desktop-v0.1.0",
		"--version",
		"0.1.0",
		...extra,
	]);
	return {
		status: run.status,
		stderr: String(run.stderr),
		stdout: String(run.stdout),
	};
}
