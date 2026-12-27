// A launcher tag goes only on a commit whose checks passed (#3076).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	launcherChecks,
	newestTested,
	refusal,
	type SuiteJob,
	type SuiteRun,
	UI_TESTS,
} from "../release/tag-launcher";

const job = (name: string, conclusion: string | null): SuiteJob => ({
	conclusion,
	name,
});
const GREEN = [
	job("Changed areas", "success"),
	job("Desktop / test (linux)", "success"),
	job("Desktop / cargo-deny", "success"),
	job("Desktop / ui-e2e (1)", "success"),
];
const CLIPPY_RED = [
	job("Desktop / test (linux)", "failure"),
	job("Desktop / ui-e2e (1)", "success"),
];
/** The UI job ends so, with this step failed. */
const uiJob = (conclusion: string, failed?: string): SuiteJob[] => [
	job("Desktop / test (linux)", "success"),
	{
		...job("Desktop / ui-e2e (1)", conclusion),
		steps: [
			{ conclusion: "success", name: "Set up job" },
			...(failed ? [{ conclusion: "failure", name: failed }] : []),
		],
	},
];
const SKIPPED = [job("Changed areas", "success"), job("Desktop", "skipped")];

let id = 0;
const run = (head_sha: string, more: Partial<SuiteRun> = {}): SuiteRun => {
	id += 1;
	return {
		conclusion: "success",
		event: "push",
		head_sha,
		html_url: "",
		id,
		run_attempt: 1,
		...more,
	};
};

describe("what a run says about the launcher", () => {
	test("every check green", () => {
		expect(launcherChecks(GREEN)).toEqual({ uiRed: false });
	});
	test("a red build or test is no pass", () => {
		expect(launcherChecks(CLIPPY_RED)).toBeNull();
	});
	test("a check that was cancelled or never ended is no pass", () => {
		expect(
			launcherChecks([job("Desktop / test (linux)", "cancelled")])
		).toBeNull();
		expect(launcherChecks([job("Desktop / test (linux)", null)])).toBeNull();
	});
	test("failed UI tests pass with a warning, as in the release run", () => {
		expect(
			launcherChecks(uiJob("failure", `Run ${UI_TESTS} --shard=1/2`))
		).toEqual({ uiRed: true });
		const workflow = readFileSync(
			join(import.meta.dir, "../../.github/workflows/desktop-check.yml"),
			"utf8"
		);
		expect(workflow).toContain(`run: ${UI_TESTS} `);
	});
	test("a UI job that was cut off or never set up is no pass", () => {
		expect(launcherChecks(uiJob("cancelled"))).toBeNull();
		expect(launcherChecks(uiJob("timed_out"))).toBeNull();
		expect(launcherChecks(uiJob("failure"))).toBeNull();
		expect(
			launcherChecks(uiJob("failure", "Install Chromium for Playwright"))
		).toBeNull();
	});
	test("a run without the launcher says nothing", () => {
		expect(launcherChecks(SKIPPED)).toBeNull();
	});
});

describe("the commit to tag", () => {
	const byCommit: Record<string, SuiteJob[]> = {
		fork: GREEN,
		green: GREEN,
		older: GREEN,
		red: CLIPPY_RED,
		skipped: SKIPPED,
	};
	const jobsOf = ({ head_sha }: SuiteRun) =>
		Promise.resolve(byCommit[head_sha] ?? []);

	test("is the newest one of main where the launcher passed", async () => {
		const tested = await newestTested(
			[
				run("fork", { event: "pull_request" }),
				run("skipped"),
				run("red", { conclusion: "failure" }),
				run("green"),
				run("older"),
			],
			jobsOf
		);
		expect(tested?.run.head_sha).toBe("green");
	});
	test("is not one whose red run was tried again only in part", async () => {
		const again = run("green", { conclusion: "failure", run_attempt: 2 });
		const tested = await newestTested([again, run("older")], jobsOf);
		expect(tested?.run.head_sha).toBe("older");
	});
	test("may be one where another suite was red", async () => {
		const other = run("green", { conclusion: "failure" });
		const tested = await newestTested([other, run("older")], jobsOf);
		expect(tested?.run.head_sha).toBe("green");
	});
	test("is none when nothing passed", async () => {
		expect(await newestTested([run("red")], jobsOf)).toBeNull();
	});
});

describe("the version to tag", () => {
	const tags = ["desktop-v0.2.9", "desktop-v0.2.48", "v3.0.0"];
	test("a new version with notes is fine", () => {
		expect(refusal({ notes: "# Notes", tags, version: "0.2.49" })).toBeNull();
	});
	test("a tag is used once, and versions only go up", () => {
		for (const version of ["0.2.48", "0.2.10"]) {
			expect(refusal({ notes: "# Notes", tags, version })).toContain(
				"desktop-v0.2.48"
			);
		}
	});
	test("a release needs its notes", () => {
		expect(refusal({ notes: " \n", tags, version: "0.2.49" })).toContain(
			"release-notes/0.2.49.md"
		);
	});
});
