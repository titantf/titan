/**
 * The Windows runtime of the local live tests (game/vendor/local-windows.json):
 * SourceMod 1.12 (runtime and compiler), Metamod 2.0 and REST in Pawn,
 * the same versions as game/vendor/lock.json. Each archive is downloaded once
 * into the cache, checked against its pinned sha256 and extracted.
 */
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CryptoHasher } from "bun";

import { GAME } from "./config";

const ZIP_EXT = /\.zip$/u;

export interface Artifact {
	file: string;
	lock: string;
	sha256: string;
	urls: string[];
	version: string;
}

export type ArtifactName = "compiler" | "metamod" | "ripext" | "sourcemod";

export function loadArtifacts(): Record<ArtifactName, Artifact> {
	const local = JSON.parse(
		readFileSync(join(GAME, "vendor/local-windows.json"), "utf8")
	) as { artifacts: Record<ArtifactName, Artifact> };
	const lock = JSON.parse(
		readFileSync(join(GAME, "vendor/lock.json"), "utf8")
	) as {
		artifacts: Record<string, { version: string }>;
	};
	for (const [name, a] of Object.entries(local.artifacts)) {
		const pinned = lock.artifacts[a.lock]?.version;
		if (pinned !== a.version) {
			throw new Error(
				`local-windows.json ${name} is ${a.version}, lock.json ${a.lock} is ${pinned}: bump both`
			);
		}
	}
	return local.artifacts;
}

export function sha256(path: string): string {
	const hasher = new CryptoHasher("sha256");
	hasher.update(readFileSync(path));
	return hasher.digest("hex");
}

async function download(a: Artifact, path: string) {
	const errors: string[] = [];
	for (const url of a.urls) {
		const res = await fetch(url).catch((e: unknown) => {
			errors.push(`${url}: ${String(e)}`);
			return null;
		});
		if (!res?.ok) {
			if (res) {
				errors.push(`${url}: HTTP ${res.status}`);
			}
			continue;
		}
		writeFileSync(path, new Uint8Array(await res.arrayBuffer()));
		return;
	}
	throw new Error(`download of ${a.file} failed:\n  ${errors.join("\n  ")}`);
}

/** Downloads (once), verifies and extracts one artifact; returns its directory. */
export async function fetchArtifact(
	a: Artifact,
	cacheDir: string
): Promise<string> {
	mkdirSync(cacheDir, { recursive: true });
	const archive = join(cacheDir, a.file);
	if (!existsSync(archive)) {
		console.log(`live: downloading ${a.file}`);
		await download(a, archive);
	}
	const actual = sha256(archive);
	if (actual !== a.sha256) {
		rmSync(archive, { force: true });
		throw new Error(
			`${a.file}: sha256 ${actual}, pinned ${a.sha256} (file removed)`
		);
	}
	const dir = join(cacheDir, a.file.replace(ZIP_EXT, ""));
	const sentinel = join(dir, ".extracted");
	if (!existsSync(sentinel)) {
		rmSync(dir, { force: true, recursive: true });
		mkdirSync(dir, { recursive: true });
		// Windows' own bsdtar reads zip archives; -m: some archives carry invalid file times.
		const tar = join(
			process.env.SystemRoot ?? "C:\\Windows",
			"System32",
			"tar.exe"
		);
		const r = spawnSync(tar, ["-x", "-m", "-f", archive, "-C", dir], {
			stdio: "inherit",
		});
		if (r.status !== 0) {
			throw new Error(`extracting ${a.file} failed`);
		}
		writeFileSync(sentinel, `${a.sha256}\n`);
	}
	return dir;
}

export async function fetchRuntime(
	cacheDir: string
): Promise<Record<ArtifactName, string>> {
	const artifacts = loadArtifacts();
	const out = {} as Record<ArtifactName, string>;
	for (const name of Object.keys(artifacts) as ArtifactName[]) {
		out[name] = await fetchArtifact(artifacts[name], cacheDir);
	}
	return out;
}
