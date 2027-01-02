import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { YAML } from "bun";
import {
	changeLines,
	failedAgain,
	failedFiles,
	failure,
	type Issue,
	issuesByWorkflow,
	newIssue,
	nextStep,
	type Run,
	results,
	runsPath,
	workflowOf,
} from "./failed-workflows";
import { inLines } from "./server-lines";
import { matches, pushPaths } from "./server-tests";

const NOW = Date.parse("2026-12-29T18:00:00Z");

const run = (over: Partial<Run> = {}): Run => ({
	conclusion: "failure",
	created_at: "2026-12-29T13:55:00Z",
	event: "schedule",
	head_branch: "main",
	head_sha: "0123456789abcdef0123456789abcdef01234567",
	html_url: "https://github.com/titantf/titan/actions/runs/7",
	id: 7,
	name: "Launcher packs",
	path: ".github/workflows/launcher-packs.yml",
	updated_at: "2026-12-29T13:57:00Z",
	...over,
});

const issue = (over: Partial<Issue> = {}): Issue => ({
	body: "<!-- failed-workflow:launcher-packs.yml -->\ntext",
	closed_at: null,
	number: 1,
	state: "open",
	...over,
});

describe("which workflows failed", () => {
	test("each once, without ci.yml, other branches and GitHub's own runs", () => {
		const files = failedFiles([
			run(),
			run({ path: ".github/workflows/launcher-packs.yml@main" }),
			run({ path: ".github/workflows/ci.yml" }),
			run({ head_branch: "try", path: ".github/workflows/saysounds.yml" }),
			run({ path: "dynamic/github-code-scanning/codeql" }),
		]);
		expect(files).toEqual(["launcher-packs.yml"]);
	});

	test("a run for a release counts, its branch is the tag", () => {
		const files = failedFiles([run({ event: "release", head_branch: "v1" })]);
		expect(files).toEqual(["launcher-packs.yml"]);
	});

	test("a launcher release counts, it runs on the push of its tag", () => {
		const release = run({
			event: "push",
			head_branch: "desktop-v0.2.29",
			path: ".github/workflows/desktop.yml",
		});
		expect(failedFiles([release])).toEqual(["desktop.yml"]);
		expect(nextStep(results([release]), undefined, NOW)).toBe("open");
		const phone = { ...release, head_branch: "android-v1.0.2" };
		expect(results([phone])).toHaveLength(1);
		// By hand on a tag: whoever started it sees the result.
		expect(results([{ ...release, event: "workflow_dispatch" }])).toEqual([]);
		expect(failedFiles([{ ...release, head_branch: "desktop-fix" }])).toEqual(
			[]
		);
	});
});

describe("the newest result", () => {
	const older = run({ created_at: "2026-12-29T10:00:00Z", id: 1 });

	test("cancelled runs and failures of runs by hand say nothing", () => {
		const cancelled = run({ conclusion: "cancelled", id: 2 });
		const byHand = run({
			actor: { login: "someone" },
			event: "workflow_dispatch",
			id: 3,
		});
		expect(results([cancelled, byHand, older]).map(({ id }) => id)).toEqual([
			1,
		]);
	});

	test("a run that another workflow started counts", () => {
		const release = run({
			actor: { login: "github-actions[bot]" },
			event: "workflow_dispatch",
			id: 5,
			path: ".github/workflows/plugin-release.yml",
		});
		const images = run({ event: "workflow_run", id: 6 });
		expect(results([release]).map(({ id }) => id)).toEqual([5]);
		expect(results([images]).map(({ id }) => id)).toEqual([6]);
		expect(results([{ ...release, head_branch: "try" }])).toEqual([]);
	});

	test("a run by hand that passes on main counts, on a branch not", () => {
		const passed = run({
			conclusion: "success",
			event: "workflow_dispatch",
			id: 4,
		});
		expect(results([older, passed])[0]?.id).toBe(4);
		expect(results([older, { ...passed, head_branch: "x" }])[0]?.id).toBe(1);
	});
});

describe("what to do", () => {
	const passed = run({ conclusion: "success" });
	const closed = (closed_at: string) => issue({ closed_at, state: "closed" });

	test("opens one issue, only after three hours", () => {
		expect(nextStep([run()], undefined, NOW)).toBe("open");
		expect(nextStep([run()], issue(), NOW)).toBe("none");
		const fresh = run({ updated_at: "2026-12-29T15:30:00Z" });
		expect(nextStep([fresh], undefined, NOW)).toBe("none");
	});

	test("a check that fails every hour is red since its first failure", () => {
		const hours = (hour: number, conclusion = "failure") =>
			run({
				conclusion,
				created_at: `2026-12-29T${hour}:00:00Z`,
				updated_at: `2026-12-29T${hour}:05:00Z`,
			});
		const row = [hours(17), hours(16), hours(15), hours(14)];
		expect(nextStep(row, undefined, NOW)).toBe("open");
		const mended = [hours(17), hours(16), hours(15, "success"), hours(14)];
		expect(nextStep(mended, undefined, NOW)).toBe("none");
	});

	test("closes it when the workflow passes", () => {
		expect(nextStep([passed], issue(), NOW)).toBe("close");
		expect(nextStep([passed], undefined, NOW)).toBe("none");
		expect(nextStep([], issue(), NOW)).toBe("none");
	});

	test("opens it again only for a failure after it was closed", () => {
		expect(nextStep([run()], closed("2026-12-29T12:00:00Z"), NOW)).toBe(
			"reopen"
		);
		expect(nextStep([run()], closed("2026-12-29T14:30:00Z"), NOW)).toBe("none");
	});
});

describe("its issues", () => {
	test("the open one goes first, then the one closed last", () => {
		const a = issue({ closed_at: "2026-12-20T00:00:00Z", state: "closed" });
		const b = issue({
			closed_at: "2026-12-25T00:00:00Z",
			number: 2,
			state: "closed",
		});
		const c = issue({ number: 3 });
		const one = (list: Issue[]) =>
			issuesByWorkflow(list).get("launcher-packs.yml")?.number;
		expect(one([b, a])).toBe(2);
		expect(one([a, b])).toBe(2);
		expect(one([c, b, a])).toBe(3);
		expect(one([a, c])).toBe(3);
	});

	test("an issue somebody else wrote is left alone", () => {
		expect(issuesByWorkflow([issue({ body: null })]).size).toBe(0);
	});

	test("a new one names the run and the failed jobs, and is found again", () => {
		const made = newIssue("launcher-packs.yml", run(), ["files"]);
		expect(made.title).toBe("Failing on main: Launcher packs");
		expect(made.body).toContain("Failed: `files`.");
		expect(made.body).toContain("2026-12-29 13:55 UTC");
		expect(workflowOf(issue({ body: made.body }))).toBe("launcher-packs.yml");
	});

	test("that of a game server test names the changes and no hours", () => {
		const changes = ["- abc1234 `fix(hud): x` by Someone, for #12"];
		const made = newIssue("law.yml", run(), [], { atOnce: true, changes });
		expect(made.body).toContain("on main is a failure.");
		expect(made.body).toContain("for #12\n\n**Done when.**");
		expect(newIssue("law.yml", run(), []).body).not.toContain("Changes since");
	});

	test("a long list of jobs is cut", () => {
		const jobs = Array.from({ length: 12 }, (_, i) => `job ${i}`);
		const text = failure(run(), jobs);
		expect(text).toContain("`job 9` and 2 more.");
		expect(text).not.toContain("`job 10`");
	});
});

describe("the changes since the last run that passed", () => {
	const commit = (title: string, body: string) =>
		`abc1234\x1fSome@one\x1f${title}\x1f${body}\x1e\n`;

	test("one line each, with the issues of the change", () => {
		const log = [
			commit("fix(hud): `a` (#5)", "See #6.\n\nRefs #7, #8\n"),
			commit("docs: b", ""),
		].join("");
		expect(changeLines(log)).toEqual([
			"- abc1234 `fix(hud): 'a' (#5)` by Someone, for #7, #8",
			"- abc1234 `docs: b` by Someone",
		]);
		expect(changeLines("")).toEqual([]);
	});

	test("a long list is cut", () => {
		const lines = changeLines(commit("x", "").repeat(13));
		expect(lines).toHaveLength(11);
		expect(lines.at(-1)).toBe("- and 3 older ones");
	});
});

describe("a test on a game server", () => {
	const folder = ".github/workflows";
	const textOf = (file: string) => readFileSync(`${folder}/${file}`, "utf8");

	test("is told at once", () => {
		const fresh = run({ updated_at: "2026-12-29T17:59:00Z" });
		expect(nextStep([fresh], undefined, NOW, 0)).toBe("open");
		expect(nextStep([fresh], undefined, NOW)).toBe("none");
	});

	test("is told again when it fails while its issue is open", () => {
		const row = [
			run({ event: "push", id: 9 }),
			run({ event: "push", id: 8 }),
			run({ conclusion: "success", event: "push", id: 6 }),
		];
		expect(failedAgain(row, issue(), 9)?.before?.id).toBe(8);
		expect(failedAgain(row, issue(), 8)?.before?.id).toBe(6);
		expect(failedAgain(row, issue(), 6)).toBeUndefined();
		// A timed run, and an issue that names this run itself.
		expect(failedAgain(row, issue(), 0)).toBeUndefined();
		const { body } = newIssue("law.yml", run(), []);
		expect(failedAgain([run()], issue({ body }), 7)).toBeUndefined();
		expect(failedAgain(row, issue({ state: "closed" }), 9)).toBeUndefined();
	});

	test("a run by hand does not count where it can test a change that is not on main", () => {
		const path = runsPath("plugin-tests.yml", textOf("plugin-tests.yml"));
		expect(path).toContain("&event=push&");
		expect(runsPath("law.yml", textOf("law.yml"))).not.toContain("event=");
		expect(runsPath("gone.yml", "")).not.toContain("event=");
	});

	test("starts failed-workflows.yml when it ends after a push", () => {
		const { on } = YAML.parse(textOf("failed-workflows.yml")) as {
			on: { workflow_run: { workflows: string[] } };
		};
		const names = readdirSync(folder)
			.filter((file) => file.endsWith(".yml"))
			.map(textOf)
			.filter((text) => inLines(text) && pushPaths(text).length > 0)
			.map((text) => (YAML.parse(text) as { name: string }).name);
		expect(names.length).toBeGreaterThan(30);
		const missed = names.filter(
			(name) =>
				!on.workflow_run.workflows.some((pattern) => matches(pattern, name))
		);
		expect(missed).toEqual([]);
	});
});
