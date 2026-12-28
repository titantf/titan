#!/usr/bin/env bun
// Did a server test shard fail on paperwork only (docs pages and openapi.json
// that lag behind the code)? Then it does not hold a release: test-group.sh
// lets the shard pass, and CI OK names the tests (#966).
//
//   bun scripts/ci/paperwork.ts <shard log>
//   exit 0: every failed test is on paperwork-tests.txt; prints one per line
//   exit 1: something else failed, or the log does not say what
import { readFileSync } from "node:fs";
import { join } from "node:path";

const COMMENT = /^\s*(?:#|$)/;
const FILE = /^(?:::group::|##\[group\])(\S+\.test\.tsx?):$/;
const END = /^(?:::endgroup::|##\[endgroup\])/;
const FAILED = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/;
const COUNT = /^ *(\d+) fail$/;
const ERRORS = /^ *\d+ errors?$/;
/** test-shared.ts: the first run was not clean, the run after this line decides. */
const AGAIN = /^One process: exit \S+\. Again with --isolate: /;
const RAN = /^Ran \d+ tests? across \d+ files?\./;
// biome-ignore lint/suspicious/noControlCharactersInRegex: strips terminal colours
const ANSI = /\u001b\[[0-9;]*m/g;

export interface Entry {
	file: string;
	not: boolean;
	test: string | null;
}

export function parseList(text: string): Entry[] {
	return text
		.split("\n")
		.filter((line) => !COMMENT.test(line))
		.map((line) => {
			const not = line.startsWith("! ");
			const [file = "", ...rest] = line.slice(not ? 2 : 0).split(" | ");
			const test = rest.join(" | ").trim();
			return { file: file.trim(), not, test: test === "" ? null : test };
		});
}

const matches = (entry: Entry, file: string, test: string) =>
	entry.file === file && (entry.test === null || entry.test === test);

export function isPaperwork(list: Entry[], file: string, test: string) {
	const found = list.filter((entry) => matches(entry, file, test));
	return found.length > 0 && !found.some((entry) => entry.not);
}

/** The lines of the run that decides: after the last AGAIN line, else all. */
function decidingRun(log: string): string[] {
	const lines = log.replace(ANSI, "").split("\n");
	return lines.slice(lines.findLastIndex((line) => AGAIN.test(line)) + 1);
}

/**
 * The failed tests of a `bun test` log as "<file> | <test>" when all of them
 * are paperwork, else null. Null too when the run did not finish, had an error
 * outside a test, or counted another number of failures than the log names.
 */
export function onlyPaperwork(log: string, list: Entry[]): string[] | null {
	const failed: string[] = [];
	let file: string | null = null;
	let count = -1;
	let finished = false;
	for (const raw of decidingRun(log)) {
		const line = raw.trimEnd();
		const opened = FILE.exec(line)?.[1];
		if (opened !== undefined) {
			file = opened;
			continue;
		}
		if (END.test(line)) {
			file = null;
			continue;
		}
		const test = FAILED.exec(line)?.[1];
		if (test !== undefined && file !== null) {
			if (!isPaperwork(list, file, test)) {
				return null;
			}
			failed.push(`${file} | ${test}`);
		}
		if (ERRORS.test(line)) {
			return null;
		}
		count = Number(COUNT.exec(line)?.[1] ?? count);
		finished ||= RAN.test(line);
	}
	return finished && failed.length > 0 && failed.length === count
		? failed
		: null;
}

if (import.meta.main) {
	const list = readFileSync(join(import.meta.dir, "paperwork-tests.txt"));
	const log = readFileSync(process.argv[2] ?? "", "utf8");
	const failed = onlyPaperwork(log, parseList(list.toString()));
	if (failed === null) {
		process.exit(1);
	}
	console.log(failed.join("\n"));
}
