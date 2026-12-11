/**
 * Puts the Valve Team Fortress 2 files listed in manifest.json into the
 * working tree. They are not kept in git: the repository is AGPL-3.0, and
 * Valve's game files (models, materials, fonts) are not ours to relicense.
 *
 *   bun scripts/valve-assets/fetch.ts [--only <path prefix>] [--check]
 *
 *   --only game/        only entries under this path (repeatable, comma list)
 *   --check             download nothing; exit 1 when a file is missing or
 *                       differs from its sha256
 *
 * Every file comes from the titan.tf FastDL (https://zeus.titan.tf/tf/), the
 * same copy players download. `.bz2` sources are unpacked with the `bzip2`
 * program. A file already on disk with the right sha256 is left alone; a
 * download with the wrong sha256 is never written.
 *
 * Who needs it: game servers (the seal pet model, docs/ops/game-servers.md)
 * and a local `next dev` of the /update page (the TF2 fonts). The web image
 * fetches the fonts itself (apps/web/Dockerfile), and no test needs any of
 * these files.
 *
 * Exit 0: done; 1: a file failed or (--check) is missing; 2: usage.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { spawn, which } from "bun";

export interface ValveAsset {
	bytes: number;
	path: string;
	sha256: string;
	url: string;
}

const ROOT = resolve(import.meta.dir, "../..");

export async function loadManifest(): Promise<ValveAsset[]> {
	const raw = JSON.parse(
		await readFile(join(import.meta.dir, "manifest.json"), "utf8")
	);
	return raw.files as ValveAsset[];
}

export function sha256(data: Uint8Array): string {
	return createHash("sha256").update(data).digest("hex");
}

async function onDisk(path: string): Promise<Uint8Array | null> {
	try {
		return new Uint8Array(await readFile(join(ROOT, path)));
	} catch {
		return null;
	}
}

async function bunzip(data: Uint8Array): Promise<Uint8Array> {
	const proc = spawn(["bzip2", "-dc"], {
		stderr: "pipe",
		stdin: data,
		stdout: "pipe",
	});
	const out = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
	if ((await proc.exited) !== 0) {
		throw new Error("bzip2 could not unpack it");
	}
	return out;
}

async function download(asset: ValveAsset): Promise<Uint8Array> {
	const res = await fetch(asset.url, { signal: AbortSignal.timeout(60_000) });
	if (!res.ok) {
		throw new Error(`HTTP ${res.status}`);
	}
	const body = new Uint8Array(await res.arrayBuffer());
	return asset.url.endsWith(".bz2") ? bunzip(body) : body;
}

function parseArgs(argv: string[]): { check: boolean; only: string[] } | null {
	const only: string[] = [];
	let check = false;
	const rest = [...argv];
	while (rest.length > 0) {
		const arg = rest.shift();
		const [value] = rest;
		if (arg === "--check") {
			check = true;
		} else if (arg === "--only" && value) {
			rest.shift();
			only.push(...value.split(",").filter(Boolean));
		} else {
			return null;
		}
	}
	return { check, only };
}

async function main(): Promise<number> {
	const args = parseArgs(process.argv.slice(2));
	if (!args) {
		console.error(
			"usage: bun scripts/valve-assets/fetch.ts [--only <path prefix>] [--check]"
		);
		return 2;
	}
	const assets = (await loadManifest()).filter(
		(a) => args.only.length === 0 || args.only.some((p) => a.path.startsWith(p))
	);
	const needsBzip2 = assets.some((a) => a.url.endsWith(".bz2"));
	if (!args.check && needsBzip2 && !which("bzip2")) {
		console.error("needs the bzip2 program");
		return 2;
	}
	let failed = 0;
	for (const asset of assets) {
		const have = await onDisk(asset.path);
		if (have && sha256(have) === asset.sha256) {
			console.log(`ok       ${asset.path}`);
			continue;
		}
		if (args.check) {
			console.log(`${have ? "differs" : "missing"}  ${asset.path}`);
			failed += 1;
			continue;
		}
		try {
			const data = await download(asset);
			const got = sha256(data);
			if (got !== asset.sha256) {
				throw new Error(`sha256 ${got}, want ${asset.sha256}`);
			}
			const target = join(ROOT, asset.path);
			await mkdir(dirname(target), { recursive: true });
			await writeFile(`${target}.part`, data);
			await rename(`${target}.part`, target);
			console.log(`fetched  ${asset.path} (${data.length} bytes)`);
		} catch (error) {
			console.error(`FAILED   ${asset.path}: ${(error as Error).message}`);
			failed += 1;
		}
	}
	return failed === 0 ? 0 : 1;
}

if (import.meta.main) {
	process.exit(await main());
}
