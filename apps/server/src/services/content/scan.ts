// Filesystem scanner used by `scripts/build-content-manifest.ts`: walks a
// content root (the game's `tf/` folder) and hashes every file.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { ContentFileInput } from "./manifest";
import {
	contentUrl,
	isSafeContentPath,
	sortFiles,
	toManifestPath,
} from "./manifest";

/** Junk that never ships to players. */
const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
const IGNORED_SUFFIXES = [".bak", ".tmp", ".swp", ".bz2"];

export async function sha256File(path: string): Promise<string> {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path)) {
		hash.update(chunk as Buffer);
	}
	return hash.digest("hex");
}

const isIgnored = (name: string) =>
	name.startsWith(".") ||
	IGNORED_NAMES.has(name) ||
	IGNORED_SUFFIXES.some((suffix) => name.toLowerCase().endsWith(suffix));

interface WalkEntry {
	kind: "file" | "symlink";
	path: string;
}

async function* walk(dir: string): AsyncGenerator<WalkEntry> {
	let entries: import("node:fs").Dirent[];
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") {
			return;
		}
		throw error;
	}
	for (const entry of entries) {
		if (isIgnored(entry.name)) {
			continue;
		}
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			yield* walk(full);
		} else if (entry.isFile()) {
			yield { kind: "file", path: full };
		} else if (entry.isSymbolicLink()) {
			// Not followed (could point outside the root); reported instead.
			yield { kind: "symlink", path: full };
		}
	}
}

export interface ScanOptions {
	/** CDN / FastDL base URL; file URLs are `${baseUrl}/${path}`. */
	baseUrl: string;
	/** Hashing parallelism. */
	concurrency?: number;
	/** Sub-directories of `root` to include (e.g. `materials`, `models`). */
	dirs: readonly string[];
	/** Skip manifest paths matching this pattern. */
	exclude?: RegExp;
	/** Include only manifest paths matching this pattern. */
	include?: RegExp;
	root: string;
}

export interface ScanResult {
	files: ContentFileInput[];
	/** Paths skipped because they are not portable / safe. */
	skipped: string[];
	/** Symbolic links skipped (not followed). */
	symlinks: string[];
}

const DEFAULT_CONCURRENCY = 8;
const MAX_CONCURRENCY = 32;

const CONCURRENCY_RE = /^\d+$/u;

/** CLI `--concurrency`: an integer in 1..32, else an error (never NaN). */
export function parseConcurrency(raw: string | undefined): number {
	if (raw === undefined) {
		return DEFAULT_CONCURRENCY;
	}
	const value = Number(raw);
	if (!(CONCURRENCY_RE.test(raw) && value >= 1 && value <= MAX_CONCURRENCY)) {
		throw new Error(
			`Invalid --concurrency "${raw}" (expected 1-${MAX_CONCURRENCY})`
		);
	}
	return value;
}

/** CLI `--include` / `--exclude`: compile a regex pattern, or undefined when omitted. */
export function parseFilterPattern(
	raw: string | undefined,
	flag: string
): RegExp | undefined {
	if (raw === undefined) {
		return undefined;
	}
	try {
		return new RegExp(raw, "iu");
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Invalid ${flag} pattern "${raw}": ${detail}`, {
			cause: error,
		});
	}
}

/** Hashing parallelism: an integer in 1..32 (anything else → default). */
export function normalizeConcurrency(value: number | undefined): number {
	if (value === undefined || !Number.isInteger(value)) {
		return DEFAULT_CONCURRENCY;
	}
	return Math.max(1, Math.min(value, MAX_CONCURRENCY));
}

/** Hashes every file under `root/<dir>` for each dir; paths are relative to `root`. */
export async function scanContent(options: ScanOptions): Promise<ScanResult> {
	const paths: string[] = [];
	const skipped: string[] = [];
	const symlinks: string[] = [];
	for (const dir of options.dirs) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		for await (const entry of walk(join(options.root, dir))) {
			const path = toManifestPath(
				relative(options.root, entry.path).split(sep).join("/")
			);
			if (options.include && !options.include.test(path)) {
				continue;
			}
			if (options.exclude?.test(path)) {
				continue;
			}
			if (entry.kind === "symlink") {
				symlinks.push(path);
			} else if (isSafeContentPath(path)) {
				paths.push(path);
			} else {
				skipped.push(path);
			}
		}
	}

	const files: ContentFileInput[] = [];
	const queue = [...paths];
	const worker = async () => {
		for (let path = queue.shift(); path; path = queue.shift()) {
			const full = join(options.root, ...path.split("/"));
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			const [info, sha256] = await Promise.all([stat(full), sha256File(full)]);
			files.push({
				path,
				sha256,
				size: info.size,
				url: contentUrl(options.baseUrl, path, sha256),
			});
		}
	};
	const workers = normalizeConcurrency(options.concurrency);
	await Promise.all(Array.from({ length: workers }, worker));
	return { files: sortFiles(files), skipped, symlinks };
}
