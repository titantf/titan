// What the FastDL publisher may upload, replace or delete, and the local
// files it reads (scripts/game/fastdl-sync.ts, docs/ops/fastdl.md).
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { file as bunFile, spawn } from "bun";

export const FOLDERS = ["maps", "materials", "models", "sound", "particles"];

const SKIP_NAME_RE = /^\.|\.bz2$|\.ztmp$|\.filepart$|\.sync-conflict-|~$/iu;
const UNSAFE_PATH_RE = /\\|(?:^|\/)\.\.?(?:\/|$)|\/\/|^\/|\/$/u;
const FIRST_PRINTABLE = 0x20;
const DELETE_CHAR = 0x7f;
export const MD5_ETAG_RE = /^[0-9a-f]{32}$/u;

export interface LocalFile {
	/** Absolute path on disk. */
	abs: string;
	/** Path below the tf dir, with forward slashes: `maps/x.bsp`. */
	rel: string;
	size: number;
}

export interface RemoteObject {
	etag: string;
	size: number;
}

export type State = "new" | "same" | "changed" | "unverified";

export interface PlanItem {
	file: LocalFile;
	key: string;
	state: State;
}

/** True when a file name is one this tool never uploads. */
export function isSkipped(name: string): boolean {
	return SKIP_NAME_RE.test(name);
}

/** True when the text holds an ASCII control character (0x00 to 0x1f, 0x7f). */
function hasControlChar(text: string): boolean {
	for (let i = 0; i < text.length; i += 1) {
		const code = text.charCodeAt(i);
		if (code < FIRST_PRINTABLE || code === DELETE_CHAR) {
			return true;
		}
	}
	return false;
}

/** True when a relative path is safe to turn into an object key. */
export function isSafeRel(rel: string): boolean {
	return (
		rel.length > 0 &&
		rel.length < 900 &&
		!(UNSAFE_PATH_RE.test(rel) || hasControlChar(rel))
	);
}

/** Object key of a local file: `<prefix><rel>.bz2` (or without `.bz2`). */
export function keyFor(prefix: string, rel: string, compressed = true): string {
	return `${prefix}${rel}${compressed ? ".bz2" : ""}`;
}

/**
 * What to do with one local file, from what is cheap to know: the object's
 * listing entry and, when present, the SHA-256 this tool stored with it.
 */
export function classify(
	remote: RemoteObject | undefined,
	local: { md5Bz2?: string; sha256: string },
	remoteSha256?: string
): State {
	if (!remote) {
		return "new";
	}
	if (remoteSha256) {
		return remoteSha256 === local.sha256 ? "same" : "changed";
	}
	if (
		MD5_ETAG_RE.test(remote.etag) &&
		local.md5Bz2 !== undefined &&
		remote.etag === local.md5Bz2
	) {
		return "same";
	}
	return "unverified";
}

/** Bucket files under the synced folders that have no local file. */
export function orphans(
	remoteKeys: Iterable<string>,
	wanted: Set<string>
): string[] {
	const out: string[] = [];
	for (const key of remoteKeys) {
		if (!(key.endsWith("/") || wanted.has(key))) {
			out.push(key);
		}
	}
	return out.sort();
}

/** No run deletes more files than this, whatever --delete-max says. */
export const DELETE_CEILING = 100;

/**
 * Why a delete of `count` files is refused, or undefined when it may run.
 * The bucket is the only copy of most of its files, so a run that would
 * remove many of them is a wrong source folder, not a cleanup: `listed` is
 * the number of bucket files in the folders of this run.
 */
export function deleteRefusal(
	count: number,
	localCount: number,
	max: number,
	listed: number
): string | undefined {
	if (count === 0) {
		return;
	}
	if (localCount === 0) {
		return "no local file was found, so every bucket file would count as removed";
	}
	if (count > DELETE_CEILING) {
		return `${count} files would be deleted, more than the fixed limit of ${DELETE_CEILING} a run`;
	}
	if (count > max) {
		return `${count} files would be deleted, more than --delete-max ${max}`;
	}
	if (count * 2 > listed) {
		return `${count} of the ${listed} bucket files in these folders would be deleted, more than half`;
	}
}

async function walk(
	root: string,
	rel: string,
	out: LocalFile[]
): Promise<void> {
	const entries = await readdir(join(root, rel), { withFileTypes: true });
	for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
		const childRel = `${rel}/${entry.name}`;
		if (entry.isDirectory()) {
			await walk(root, childRel, out);
		} else if (entry.isFile() && !isSkipped(entry.name)) {
			const info = await stat(join(root, childRel));
			if (info.size > 0 && isSafeRel(childRel)) {
				out.push({ abs: join(root, childRel), rel: childRel, size: info.size });
			} else if (info.size > 0) {
				console.warn(`skipped, unsafe path: ${childRel}`);
			}
		}
	}
}

/** Every uploadable file below `<tfDir>/<folder>` for the given folders. */
export async function collectLocal(
	tfDir: string,
	folders: string[]
): Promise<LocalFile[]> {
	const out: LocalFile[] = [];
	for (const folder of folders) {
		const present = await stat(join(tfDir, folder)).then(
			(s) => s.isDirectory(),
			() => false
		);
		if (present) {
			await walk(tfDir, folder, out);
		}
	}
	return out;
}

/** Hex digest of a file, read as a stream. */
export function hashFile(path: string, algorithm: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const hash = createHash(algorithm);
		createReadStream(path)
			.on("data", (chunk) => hash.update(chunk))
			.on("error", reject)
			.on("end", () => resolve(hash.digest("hex")));
	});
}

/** Runs a program with its output in a file; throws when it fails. */
export async function run(cmd: string[], stdoutPath: string): Promise<void> {
	const proc = spawn(cmd, { stdout: bunFile(stdoutPath), stderr: "pipe" });
	const code = await proc.exited;
	if (code !== 0) {
		const err = await new Response(proc.stderr).text();
		throw new Error(`${cmd[0]} exited ${code}: ${err.trim().slice(0, 200)}`);
	}
}
