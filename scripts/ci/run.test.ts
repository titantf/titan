// scripts/ci/check.ts: running the steps, the summary and the exit code, the
// JUnit reading, the quarantine list and the slowest tests. No real gate runs
// here: every executor is a fake.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { QuarantineEntry, Step, StepResult, TestCase } from "./check";
import {
	allSteps,
	checkQuarantine,
	exitCodeOf,
	judgeTestStep,
	parseJunit,
	QUARANTINE_FILE,
	quarantineEntries,
	readQuarantine,
	runSteps,
	selectSteps,
	slowest,
	statusOf,
	summary,
} from "./check";

const ROOT = join(import.meta.dir, "..", "..");
const STEPS = allSteps({}, [
	{ dir: "apps/server", name: "server" },
	{ dir: "apps/web", name: "web" },
]);
const quiet = () => undefined;
const LINT_ROW = /lint\s+pass\s+1\.2s\s+0/u;
const TYPES_ROW = /types\s+fail\s+1m01s\s+1/u;
const HYGIENE_ROW = /hygiene\s+skipped\s+-\s+-/u;

describe("runSteps, summary and exit code", () => {
	const fake = (codes: Record<string, number>) => (step: Step) =>
		codes[step.name] ?? 0;
	const three = selectSteps(STEPS, "server", ["lint", "types", "hygiene"], []);
	let clock = 0;
	const now = () => {
		clock += 1500;
		return clock;
	};

	test("keeps going after a failure and exits non-zero", async () => {
		const ran: string[] = [];
		const results = await runSteps(
			three,
			(step) => {
				ran.push(step.name);
				return step.name === "types" ? 2 : 0;
			},
			{ bail: false, log: quiet, now }
		);
		expect(ran).toEqual(["lint", "types", "hygiene"]);
		expect(results.map((r) => [r.name, r.status, r.exitCode])).toEqual([
			["lint", "pass", 0],
			["types", "fail", 2],
			["hygiene", "pass", 0],
		]);
		expect(exitCodeOf(results)).toBe(1);
	});

	test("--bail skips the rest after the first failure", async () => {
		const results = await runSteps(three, fake({ lint: 1 }), {
			bail: true,
			log: quiet,
			now,
		});
		expect(results.map((r) => r.status)).toEqual([
			"fail",
			"skipped",
			"skipped",
		]);
		expect(results[1]?.exitCode).toBeNull();
		expect(exitCodeOf(results)).toBe(1);
	});

	test("an executor that throws is a failed step, not a crash", async () => {
		const results = await runSteps(
			three.slice(0, 1),
			() => {
				throw new Error("spawn ENOENT");
			},
			{ bail: false, log: quiet, now }
		);
		expect(results[0]?.status).toBe("fail");
		expect(results[0]?.exitCode).toBe(1);
	});

	test("all green exits 0", async () => {
		const results = await runSteps(three, fake({}), {
			bail: false,
			log: quiet,
			now,
		});
		expect(exitCodeOf(results)).toBe(0);
		expect(statusOf(results)).toEqual({
			description: "3/3 steps passed in 4.5s",
			state: "success",
		});
	});

	test("a step that failed only on quarantined tests warns and exits 0", async () => {
		const flaky: TestCase = {
			failed: true,
			file: "apps/web/src/a.test.ts",
			fullName: "a > b",
			name: "b",
			seconds: 1,
		};
		const results = await runSteps(
			three,
			(step) =>
				step.name === "hygiene"
					? { exitCode: 1, quarantined: [flaky], status: "warn" }
					: 0,
			{ bail: true, log: quiet, now }
		);
		expect(results.map((r) => r.status)).toEqual(["pass", "pass", "warn"]);
		expect(exitCodeOf(results)).toBe(0);
		const text = summary(results, "light");
		expect(text).toContain("1 QUARANTINED TEST(S) FAILED");
		expect(text).toContain("hygiene: apps/web/src/a.test.ts > a > b");
		expect(text).toContain("all 3 steps passed");
		expect(statusOf(results).description).toContain(
			"(1 with quarantined failures)"
		);
	});

	test("the summary has one line per step with result, time and exit code", () => {
		const results: StepResult[] = [
			{ exitCode: 0, ms: 1200, name: "lint", status: "pass" },
			{ exitCode: 1, ms: 61_000, name: "types", status: "fail" },
			{ exitCode: null, ms: 0, name: "hygiene", status: "skipped" },
		];
		const text = summary(results, "server");
		expect(text).toContain("Summary (profile server)");
		expect(text).toMatch(LINT_ROW);
		expect(text).toMatch(TYPES_ROW);
		expect(text).toMatch(HYGIENE_ROW);
		expect(text).toContain("1 of 3 steps failed: types");
		expect(text).not.toContain("QUARANTINED");
		expect(statusOf(results)).toEqual({
			description: "failed: types",
			state: "failure",
		});
	});
});

describe("JUnit reports", () => {
	// The shape `bun test --reporter=junit` writes: one <testsuite> per file,
	// nested ones per describe block.
	const XML = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="4" failures="1" time="3.2">
  <testsuite name="src/lib/a.test.ts" file="src/lib/a.test.ts" tests="3" failures="1" time="3.1">
    <testsuite name="parser &amp; friends" file="src/lib/a.test.ts" line="3">
      <testcase name="reads &quot;x&quot;" classname="parser &amp; friends" time="2.5" file="src/lib/a.test.ts" line="4" assertions="1" />
      <testcase name="fails" classname="parser &amp; friends" time="0.5" file="src/lib/a.test.ts" line="8" assertions="1">
        <failure type="AssertionError" />
      </testcase>
    </testsuite>
    <testcase name="top level" classname="" time="0.1" file="src/lib/a.test.ts" line="12" />
  </testsuite>
  <testsuite name="src/b.test.ts" file="src/b.test.ts" tests="1" time="0.1">
    <testcase name="skipped one" time="0" file="src/b.test.ts" line="1">
      <skipped />
    </testcase>
  </testsuite>
</testsuites>`;

	test("reads every case with its repo-relative file, describe path, time and result", () => {
		const cases = parseJunit(XML, "apps/web");
		expect(cases).toEqual([
			{
				failed: false,
				file: "apps/web/src/lib/a.test.ts",
				fullName: 'parser & friends > reads "x"',
				name: 'reads "x"',
				seconds: 2.5,
			},
			{
				failed: true,
				file: "apps/web/src/lib/a.test.ts",
				fullName: "parser & friends > fails",
				name: "fails",
				seconds: 0.5,
			},
			{
				failed: false,
				file: "apps/web/src/lib/a.test.ts",
				fullName: "top level",
				name: "top level",
				seconds: 0.1,
			},
			{
				failed: false,
				file: "apps/web/src/b.test.ts",
				fullName: "skipped one",
				name: "skipped one",
				seconds: 0,
			},
		]);
	});

	test("prints the slowest tests first, at most the count asked", () => {
		const text = slowest(parseJunit(XML, "apps/web"), 2);
		const lines = text.trim().split("\n");
		expect(lines[0]).toBe("Slowest 2 tests");
		expect(lines[1]).toContain("2.50s  apps/web/src/lib/a.test.ts > parser");
		expect(lines[2]).toContain("0.50s");
		expect(lines).toHaveLength(3);
		expect(slowest([])).toContain("no JUnit report");
	});
});

describe("quarantine", () => {
	const entry = (over: Partial<QuarantineEntry> = {}): QuarantineEntry => ({
		expires: "2026-12-31",
		file: "apps/web/src/lib/a.test.ts",
		owner: "web",
		reason: "flaky on Windows",
		test: "parser & friends > fails",
		...over,
	});
	const failing: TestCase = {
		failed: true,
		file: "apps/web/src/lib/a.test.ts",
		fullName: "parser & friends > fails",
		name: "fails",
		seconds: 0.5,
	};
	const other: TestCase = { ...failing, fullName: "other", name: "other" };

	test("the committed list is valid and starts empty", () => {
		expect(readQuarantine(ROOT)).toEqual([]);
		expect(checkQuarantine(readQuarantine(ROOT), "2026-11-29")).toEqual([]);
	});

	test("an entry is valid up to and including its expiry day", () => {
		expect(checkQuarantine([entry()], "2026-12-31")).toEqual([]);
		const [problem] = checkQuarantine([entry()], "2027-01-01");
		expect(problem).toContain("expired on 2026-12-31");
	});

	test("more than 10 entries fail the run", () => {
		const eleven = Array.from({ length: 11 }, (_, i) =>
			entry({ test: `t${i}` })
		);
		expect(checkQuarantine(eleven.slice(0, 10), "2026-11-29")).toEqual([]);
		expect(checkQuarantine(eleven, "2026-11-29")[0]).toContain(
			"11 entries, at most 10"
		);
	});

	test("a malformed list or entry fails the run", () => {
		expect(checkQuarantine({}, "2026-11-29")[0]).toContain("JSON array");
		expect(
			checkQuarantine({ error: `${QUARANTINE_FILE}: ENOENT` }, "2026-11-29")
		).toEqual([`${QUARANTINE_FILE}: ENOENT`]);
		expect(
			checkQuarantine([{ test: "x", file: "y" }], "2026-11-29")[0]
		).toContain("missing owner, reason, expires");
		expect(
			checkQuarantine([entry({ expires: "31/12/2026" })], "2026-11-29")[0]
		).toContain("not YYYY-MM-DD");
		expect(quarantineEntries([entry(), { test: "x" }])).toEqual([entry()]);
	});

	test("a step that failed only on quarantined tests warns", () => {
		expect(judgeTestStep(1, [failing], [entry()])).toEqual({
			quarantined: [failing],
			status: "warn",
		});
		// The bare test name and a file given from the workspace match too.
		expect(
			judgeTestStep(
				1,
				[failing],
				[entry({ file: "src/lib/a.test.ts", test: "fails" })]
			).status
		).toBe("warn");
	});

	test("any other failure, or a crash with no failed case, still fails", () => {
		expect(judgeTestStep(1, [failing, { ...other }], [entry()]).status).toBe(
			"fail"
		);
		expect(judgeTestStep(1, [], [entry()]).status).toBe("fail");
		expect(judgeTestStep(1, [failing], []).status).toBe("fail");
		expect(judgeTestStep(0, [], []).status).toBe("pass");
	});
});
