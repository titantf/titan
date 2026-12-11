// The file-length rule itself, free of git and disk access so it can be
// tested on plain data (scripts/hygiene/file-lines.test.ts). config.ts says
// what the rule is; git.ts feeds it the staged or tracked files.
import { Glob } from "bun";
import { EXEMPT, LIMIT } from "./config";

/** Allowed line count per path, for files that were over LIMIT already. */
export type Baseline = Record<string, number>;

/** One file to judge. `from` is the old path of a staged rename. */
export interface FileLines {
	from?: string;
	lines: number;
	path: string;
}

/** A file over its allowance. `allowed` is LIMIT - 1 for a file not in the baseline. */
export interface Offender {
	allowed: number;
	lines: number;
	path: string;
	pinned: boolean;
}

const EXEMPT_GLOBS = EXEMPT.map(({ glob }) => new Glob(glob));

export const isExempt = (path: string): boolean =>
	EXEMPT_GLOBS.some((glob) => glob.match(path));

/**
 * Lines in a text file: newlines, plus one for a last line without one.
 * Null for a binary file (any NUL byte), which the rule skips.
 */
export function countLines(bytes: Uint8Array): number | null {
	let lines = 0;
	for (const byte of bytes) {
		if (byte === 0) {
			return null;
		}
		if (byte === 10) {
			lines += 1;
		}
	}
	return bytes.length > 0 && bytes.at(-1) !== 10 ? lines + 1 : lines;
}

/** Baseline with sorted keys, so rewrites give small, stable diffs. */
export const sortBaseline = (baseline: Baseline): Baseline =>
	Object.fromEntries(
		Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : 1))
	);

/** Two-space JSON, as Biome formats .json files, so a rewrite passes `bun run check`. */
export const formatBaseline = (baseline: Baseline): string =>
	`${JSON.stringify(baseline, null, 2)}\n`;

/**
 * Judges changed files against the baseline. Returns the files over their
 * allowance and the tightened baseline: an entry follows a rename, drops to
 * the file's new count when it shrinks, and goes once the file is under
 * LIMIT or deleted. The baseline never gains an entry here.
 */
export function judge(
	files: readonly FileLines[],
	deleted: readonly string[],
	baseline: Baseline
): { next: Baseline; offenders: Offender[] } {
	const next: Baseline = { ...baseline };
	const offenders: Offender[] = [];
	for (const path of deleted) {
		delete next[path];
	}
	for (const file of files) {
		const pinned =
			baseline[file.path] ??
			(file.from === undefined ? undefined : baseline[file.from]);
		if (file.from !== undefined) {
			delete next[file.from];
		}
		if (isExempt(file.path) || file.lines < LIMIT) {
			delete next[file.path];
			continue;
		}
		if (pinned !== undefined && file.lines <= pinned) {
			next[file.path] = file.lines;
			continue;
		}
		if (pinned !== undefined) {
			next[file.path] = pinned;
		}
		offenders.push({
			allowed: pinned ?? LIMIT - 1,
			lines: file.lines,
			path: file.path,
			pinned: pinned !== undefined,
		});
	}
	return { next: sortBaseline(next), offenders };
}

/**
 * Baseline entries that no longer match a tracked file over the limit:
 * the file is gone, exempt, or under LIMIT. A full scan must find none.
 */
export function staleEntries(
	files: readonly FileLines[],
	baseline: Baseline
): string[] {
	const lines = new Map(files.map((file) => [file.path, file.lines]));
	return Object.keys(baseline).filter((path) => {
		const count = lines.get(path);
		return count === undefined || isExempt(path) || count < LIMIT;
	});
}

/** The failure message, one line per offender, plus how to fix it. */
export function report(offenders: readonly Offender[]): string {
	const rows = offenders.map(({ allowed, lines, path, pinned }) =>
		pinned
			? `  ${path}: ${lines} lines, was ${allowed}. A file over the limit may only shrink.`
			: `  ${path}: ${lines} lines, limit ${LIMIT - 1}.`
	);
	return [
		`Files must stay under ${LIMIT} lines:`,
		...rows,
		"Split each one by responsibility (one concern per file, shared logic in one helper).",
		'See CONTRIBUTING.md "File length".',
	].join("\n");
}
