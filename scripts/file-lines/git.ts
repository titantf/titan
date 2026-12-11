// Git side of the file-length rule: the staged changes of a commit (read
// from the index, so unstaged edits never sneak past the hook) and every
// tracked file of the working tree (the full check).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "bun";
import { BASELINE_PATH } from "./config";
import type { Baseline, FileLines } from "./rule";
import { countLines } from "./rule";

export const ROOT = join(import.meta.dir, "..", "..");

function git(args: string[], stdin?: string): Buffer {
	const out = spawnSync(["git", ...args], {
		cwd: ROOT,
		stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
	});
	if (out.exitCode !== 0) {
		throw new Error(`git ${args[0]} failed: ${out.stderr.toString()}`);
	}
	return out.stdout;
}

/** Regular files only: no submodules (160000) or symlinks (120000). */
const REGULAR_FILE = /^100[0-7]{3}$/u;

interface StagedBlob {
	from?: string;
	path: string;
	sha: string;
}

/** Parses `git diff --cached --raw -z -M`: ":old new oldSha newSha STATUS\0path\0[newPath\0]". */
function parseRaw(raw: string): { blobs: StagedBlob[]; deleted: string[] } {
	const parts = raw.split("\0");
	const blobs: StagedBlob[] = [];
	const deleted: string[] = [];
	let i = 0;
	while (i < parts.length - 1) {
		const [, mode = "", , sha = "", status = ""] = (parts[i] ?? "").split(" ");
		const first = parts[i + 1] ?? "";
		const renamed = status.startsWith("R") || status.startsWith("C");
		const path = renamed ? (parts[i + 2] ?? "") : first;
		i += renamed ? 3 : 2;
		if (status === "D") {
			deleted.push(first);
		} else if (REGULAR_FILE.test(mode)) {
			blobs.push({
				from: status.startsWith("R") ? first : undefined,
				path,
				sha,
			});
		} else if (status.startsWith("R")) {
			deleted.push(first);
		}
	}
	return { blobs, deleted };
}

/** Line counts of blobs, read in one `git cat-file --batch` call. */
function blobLines(shas: readonly string[]): Map<string, number | null> {
	const counts = new Map<string, number | null>();
	if (shas.length === 0) {
		return counts;
	}
	const out = git(["cat-file", "--batch"], `${shas.join("\n")}\n`);
	let at = 0;
	for (const sha of shas) {
		const headerEnd = out.indexOf(10, at);
		const size = Number(out.subarray(at, headerEnd).toString().split(" ")[2]);
		const start = headerEnd + 1;
		counts.set(sha, countLines(out.subarray(start, start + size)));
		at = start + size + 1;
	}
	return counts;
}

/** The staged text files of the commit being made, and staged deletions. */
export function stagedFiles(): { deleted: string[]; files: FileLines[] } {
	const raw = git([
		"diff",
		"--cached",
		"--raw",
		"-z",
		"-M",
		"--no-abbrev",
		"--no-ext-diff",
	]).toString();
	const { blobs, deleted } = parseRaw(raw);
	const counts = blobLines(blobs.map(({ sha }) => sha));
	const files = blobs.flatMap(({ from, path, sha }) => {
		const lines = counts.get(sha);
		return typeof lines === "number" ? [{ from, lines, path }] : [];
	});
	return { deleted, files };
}

/** Every tracked text file of the working tree with its line count. */
export function trackedFiles(): FileLines[] {
	const paths = git(["ls-files", "-z"]).toString().split("\0").filter(Boolean);
	return paths.flatMap((path) => {
		const full = join(ROOT, path);
		try {
			if (!statSync(full).isFile()) {
				return [];
			}
			const lines = countLines(readFileSync(full));
			return lines === null ? [] : [{ lines, path }];
		} catch {
			return [];
		}
	});
}

/** The baseline in the index (what the commit will hold) or on disk. */
export function readBaseline(source: "index" | "disk"): Baseline {
	const text =
		source === "index"
			? git(["show", `:${BASELINE_PATH}`]).toString()
			: readFileSync(join(ROOT, BASELINE_PATH), "utf8");
	return JSON.parse(text) as Baseline;
}

export const stage = (path: string): void => {
	git(["add", "--", path]);
};
