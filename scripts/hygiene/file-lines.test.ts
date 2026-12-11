// File-length rule (`bun run check:hygiene`; CONTRIBUTING.md "File length").
// The Husky pre-commit hook checks staged files; this suite checks the whole
// tree, so a commit made without the hook still cannot land a long file.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { BASELINE_PATH, EXEMPT, LIMIT } from "../file-lines/config";
import { ROOT, readBaseline, trackedFiles } from "../file-lines/git";
import {
	countLines,
	formatBaseline,
	isExempt,
	judge,
	report,
	sortBaseline,
	staleEntries,
} from "../file-lines/rule";

const bytes = (text: string) => new TextEncoder().encode(text);
const OVER = LIMIT + 100;

describe("countLines", () => {
	test("counts newlines and a last line without one", () => {
		expect(countLines(bytes(""))).toBe(0);
		expect(countLines(bytes("a"))).toBe(1);
		expect(countLines(bytes("a\n"))).toBe(1);
		expect(countLines(bytes("a\nb"))).toBe(2);
		expect(countLines(bytes("a\r\nb\r\n"))).toBe(2);
	});

	test("skips binary files", () => {
		expect(countLines(new Uint8Array([137, 80, 0, 10]))).toBeNull();
	});
});

describe("judge", () => {
	const legacy = "apps/server/src/legacy.ts";

	test("a new file must stay under the limit", () => {
		const ok = judge([{ lines: LIMIT - 1, path: "a.ts" }], [], {});
		expect(ok.offenders).toEqual([]);
		const { next, offenders } = judge([{ lines: LIMIT, path: "a.ts" }], [], {});
		expect(offenders).toEqual([
			{ allowed: LIMIT - 1, lines: LIMIT, path: "a.ts", pinned: false },
		]);
		expect(next).toEqual({});
	});

	test("a baseline file may not grow", () => {
		const { next, offenders } = judge([{ lines: OVER + 1, path: legacy }], [], {
			[legacy]: OVER,
		});
		expect(offenders).toEqual([
			{ allowed: OVER, lines: OVER + 1, path: legacy, pinned: true },
		]);
		expect(next).toEqual({ [legacy]: OVER });
	});

	test("a baseline file that shrinks lowers its entry, then leaves", () => {
		const base = { [legacy]: OVER };
		expect(judge([{ lines: OVER - 10, path: legacy }], [], base)).toEqual({
			next: { [legacy]: OVER - 10 },
			offenders: [],
		});
		expect(judge([{ lines: LIMIT - 1, path: legacy }], [], base)).toEqual({
			next: {},
			offenders: [],
		});
	});

	test("an entry follows a rename and leaves on delete", () => {
		const moved = "apps/server/src/moved.ts";
		const base = { [legacy]: OVER };
		expect(
			judge([{ from: legacy, lines: OVER, path: moved }], [], base).next
		).toEqual({ [moved]: OVER });
		expect(judge([], [legacy], base).next).toEqual({});
	});

	test("exempt files are not counted", () => {
		expect(isExempt("bun.lock")).toBe(true);
		expect(isExempt("tools/mcp/bun.lock")).toBe(true);
		expect(isExempt("docs/game/api/casino.md")).toBe(true);
		expect(isExempt("apps/server/src/app.ts")).toBe(false);
		expect(
			judge([{ lines: 10 * LIMIT, path: "bun.lock" }], [], {}).offenders
		).toEqual([]);
	});

	test("the report names each file and the fix", () => {
		const text = report([
			{ allowed: LIMIT - 1, lines: 600, path: "a.ts", pinned: false },
		]);
		expect(text).toContain("a.ts: 600 lines");
		expect(text).toContain("CONTRIBUTING.md");
	});
});

describe("the repository", () => {
	const files = trackedFiles();
	const baseline = readBaseline("disk");

	test("files are found", () => {
		expect(files.length).toBeGreaterThan(1000);
	});

	test(`no file is over its allowance (limit ${LIMIT})`, () => {
		const over = judge(files, [], baseline).offenders.map(
			({ allowed, lines, path }) => `${path}: ${lines} > ${allowed}`
		);
		expect(over).toEqual([]);
	});

	test(`${BASELINE_PATH} has no stale entries and stays sorted`, () => {
		expect(staleEntries(files, baseline)).toEqual([]);
		expect(Object.keys(baseline)).toEqual(Object.keys(sortBaseline(baseline)));
	});

	test(`${BASELINE_PATH} is in the format the hook writes (Biome's)`, () => {
		const text = readFileSync(join(ROOT, BASELINE_PATH), "utf8");
		expect(text.replaceAll("\r\n", "\n")).toBe(formatBaseline(baseline));
	});

	test("every exempt glob still matches a tracked file", () => {
		const unused = EXEMPT.filter(
			({ glob }) => !files.some((file) => new Glob(glob).match(file.path))
		).map(({ glob }) => glob);
		expect(unused).toEqual([]);
	});
});
