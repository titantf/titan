// Which files of a run in one process run again on their own (test-shared.ts, #966).
import { describe, expect, test } from "bun:test";

import { liveEnv } from "../testing/live-env";
import { restoreEnv } from "../testing/shared-process";
import { failedFiles, lostFiles, secondRun, shardFiles } from "./test-shared";

const suite = (path: string, failures: number, inner = "") =>
	`<testsuite name="${path}" file="${path}" tests="3" assertions="9" failures="${failures}" skipped="0" time="0.1">${inner}</testsuite>`;
const report = `<?xml version="1.0"?><testsuites name="bun test" tests="9" failures="2">
${suite("src/b.test.ts", 1, suite("src/b.test.ts", 1))}
${suite("src/fine.test.ts", 0)}
${suite("src/a.routes.test.ts", 12)}
</testsuites>`;
const args = ["--shard=5/24", "src"];

test("every file with a failure once, no clean file", () => {
	expect(failedFiles(report)).toEqual([
		"src/a.routes.test.ts",
		"src/b.test.ts",
	]);
});

test("a clean run needs no second one", () => {
	expect(secondRun(0, report, args)).toBeNull();
});

test("only the failed files run again", () => {
	expect(secondRun(1, report, args)).toEqual([
		"./src/a.routes.test.ts",
		"./src/b.test.ts",
	]);
});

test("everything runs again when the run does not say what failed", () => {
	expect(secondRun(1, suite("src/fine.test.ts", 0), args)).toEqual(args);
	expect(secondRun(1, "", args)).toEqual(args);
	expect(secondRun(137, report, args)).toEqual(args);
	expect(secondRun(null, report, args)).toEqual(args);
});

test("a file that stopped while it loaded runs again too", () => {
	const named = [
		"--bail=0",
		"./src/a.routes.test.ts",
		"./src/b.test.ts",
		"./src/fine.test.ts",
		"./src/stopped.test.tsx",
	];
	expect(lostFiles(report, named)).toEqual(["src/stopped.test.tsx"]);
	const again = [
		"./src/a.routes.test.ts",
		"./src/b.test.ts",
		"./src/stopped.test.tsx",
	];
	expect(secondRun(1, report, named)).toEqual(again);
	expect(
		secondRun(1, report, named, "# Unhandled error between tests")
	).toEqual(again);
});

test("everything runs again when an error outside a test has no file", () => {
	const error = "# Unhandled error between tests\nerror: load";
	expect(secondRun(1, report, args, error)).toEqual(args);
});

test("an error outside a test runs its own file again, not the whole shard", () => {
	const error = [
		"##[group]src/fine.test.ts:",
		"# Unhandled error between tests",
		"##[endgroup]",
		"##[group]src/other.test.ts:",
	].join("\n");
	expect(secondRun(1, report, args, error)).toEqual([
		"./src/a.routes.test.ts",
		"./src/b.test.ts",
		"./src/fine.test.ts",
	]);
});

test("without a report the output says which files run again", () => {
	const named = ["./src/a.test.ts", "./src/slow.test.ts", "./src/gone.test.ts"];
	const output = [
		"##[group]src/a.test.ts:",
		"(pass) a [1.00ms]",
		"##[endgroup]",
		"##[group]src/slow.test.ts:",
		"(fail) slow [30000.10ms]",
		"  ^ this test timed out after 30000ms.",
		"# Unhandled error between tests",
		"##[endgroup]",
		"1 tests failed:",
		"(fail) slow [30000.10ms]",
	];
	const end = "Ran 2 tests across 3 files. [31.00s]";
	expect(secondRun(1, "", named, [...output, end].join("\n"))).toEqual([
		"./src/gone.test.ts",
		"./src/slow.test.ts",
	]);
	// Cut off before its end: any file may be the one.
	expect(secondRun(1, "", named, output.join("\n"))).toEqual([
		"./src/a.test.ts",
		"./src/gone.test.ts",
		"./src/slow.test.ts",
	]);
});

describe("the shards", () => {
	const files = Array.from({ length: 600 }, (_, i) => `src/${i}.test.ts`);
	const slow = {
		"src/3.test.ts": 20,
		"src/4.test.ts": 20,
		"src/gone.test.ts": 9,
	};
	const split = (list: string[]) =>
		[1, 2, 3].map((i) => shardFiles(list, i, 3, slow));
	const shards = split(files);

	test("every file is in exactly one, and the slow files are apart", () => {
		expect(shards.flat().sort()).toEqual([...files].sort());
		const home = (path: string) => shards.findIndex((s) => s.includes(path));
		expect(home("src/3.test.ts")).not.toBe(home("src/4.test.ts"));
		for (const shard of shards) {
			expect(shard.length).toBeGreaterThan(150);
		}
		expect(() => shardFiles(files, 4, 3)).toThrow("no shard 4 of 3");
		expect(() => shardFiles(files, 0, 3)).toThrow("no shard 0 of 3");
	});

	test("files that come or go never move another file", () => {
		const more = ["src/a.test.ts", "src/gone.test.ts", "src/zz/new.test.ts"];
		const grown = split([...more, ...files].reverse());
		const before = grown.map((s) => s.filter((path) => !more.includes(path)));
		expect(before).toEqual(shards);
		const gone = new Set(files.slice(0, 200));
		expect(split(files.slice(200))).toEqual(
			shards.map((s) => s.filter((path) => !gone.has(path)))
		);
	});
});

test("the environment is put back between files", () => {
	const env: Record<string, string | undefined> = {
		ADDED: "1",
		KEPT: "changed",
	};
	restoreEnv({ GONE: "back", KEPT: "yes" }, env);
	expect(env).toEqual({ GONE: "back", KEPT: "yes" });
});

test("the app sees the settings a test file makes, in the type of the default", () => {
	const env: Record<string, string | undefined> = {
		KEPT: "a",
		LIVE_STREAM: "true",
		MAX: "30",
	};
	const loaded = {
		KEPT: "a",
		LIVE_STREAM: true,
		MAX: 30,
		URL: undefined as string | undefined,
	};
	const live = liveEnv(loaded, new Set(["KEPT"]), env);
	expect({ ...live }).toEqual(loaded);
	Object.assign(env, { KEPT: "b", LIVE_STREAM: "false", MAX: "5", URL: "x" });
	expect({ ...live }).toEqual({
		KEPT: "a",
		LIVE_STREAM: false,
		MAX: 5,
		URL: "x",
	});
	// What restoreEnv puts back before the next file.
	Object.assign(env, { LIVE_STREAM: "true", MAX: undefined, URL: "" });
	expect({ ...live }).toEqual(loaded);
});
