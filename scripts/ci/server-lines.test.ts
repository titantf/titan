import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import {
	type Ask,
	asksFor,
	chooseServerLines,
	inLines,
	isOlder,
	type OpenRun,
} from "./server-lines";

const WAITS = /^ {4}needs: line$/m;
// The end of the name is how the next run finds the line.
const SHOWS =
	/^ {4}name: .+, line \$\{\{ fromJSON\(needs\.line\.outputs\.lines\)\[/m;
const FIXED = /game-server-tests-[1-4]\b/;
const CHOOSES = "    uses: ./.github/workflows/server-lines.yml\n";
const WORKFLOWS = new Map([
	["ci.yml", "#   game-server-tests-1 to -4   the tests on a server"],
	["fixed-1.yml", "concurrency: { group: game-server-tests-1, queue: max }"],
	["fixed-2.yml", "concurrency: { group: game-server-tests-2, queue: max }"],
	["long.yml", "concurrency: { group: game-server-tests-long-2, queue: max }"],
	["cost.yml", `${CHOOSES}    with: { long: true }\n`],
	["one.yml", CHOOSES],
	["five.yml", `${CHOOSES}    with: { jobs: 5 }\n`],
]);
const run = (id: number, file: string, ...jobs: string[]): OpenRun => ({
	file,
	id,
	jobs: jobs.map((job) => {
		const [name = "", status = "pending"] = job.split(": ");
		return { name, status };
	}),
});
const choose = (
	runs: OpenRun[],
	own = 100,
	count = 1,
	kind: Ask["kind"] = "short"
) => chooseServerLines({ count, kind, own }, runs, WORKFLOWS);

describe("the line of a game server test", () => {
	test("is one without a job, whether its jobs have a fixed line or chose one", () => {
		expect(
			choose([
				run(1, "fixed-1.yml", "arena: in_progress"),
				run(2, "fixed-2.yml", "law"),
				run(3, "one.yml", "Choose: completed", "Items, line 4: in_progress"),
			])
		).toEqual(["3"]);
	});

	test("is that of a running job before that of one that still waits", () => {
		expect(
			choose([
				run(1, "fixed-1.yml", "arena"),
				run(2, "fixed-2.yml", "law: in_progress"),
				run(3, "one.yml", "maps 1/5, line 3", "bots (two, 4)"),
			])
		).toEqual(["2"]);
	});

	test("does not count ended jobs, the long lines or the run itself", () => {
		expect(
			choose([
				run(1, "fixed-1.yml", "arena: completed"),
				run(2, "long.yml", "waves"),
				run(100, "one.yml", "Items, line 1"),
			])
		).toEqual(["1"]);
	});

	test("does not count a workflow that only names the lines in a comment", () => {
		expect(choose([run(1, "ci.yml", "Build: in_progress")])).toEqual(["1"]);
		expect(inLines(WORKFLOWS.get("ci.yml") ?? "")).toBe(false);
		expect(inLines(WORKFLOWS.get("long.yml") ?? "")).toBe(true);
	});

	test("differs for the tests that one push starts together", () => {
		const together = [
			run(100, "one.yml", "Choose: in_progress"),
			run(101, "five.yml", "Choose: queued"),
			run(102, "one.yml", "Choose: queued"),
		];
		expect(choose(together, 100)).toEqual(["1"]);
		expect(choose(together, 101, 5)).toEqual(["2", "3", "4", "1", "2"]);
		expect(choose(together, 102)).toEqual(["3"]);
	});

	test("is one of the long lines for a long measurement", () => {
		const waves = run(1, "long.yml", "waves: in_progress");
		expect(choose([waves], 100, 1, "long")).toEqual(["long"]);
		const cost = run(2, "cost.yml", "ma-scenes, line long: in_progress");
		expect(choose([cost], 100, 1, "long")).toEqual(["long-2"]);
		// One without a line yet will take the other: both have a job, the first is next.
		const next = run(3, "cost.yml", "Choose: in_progress");
		expect(choose([cost, next], 100, 1, "long")).toEqual(["long"]);
		expect(choose([cost, next])).toEqual(["1"]);
	});

	test("counts a run from before its workflow chose a line in its old line", () => {
		const old = {
			...run(1, "cost.yml", "ma-scenes: in_progress"),
			workflow: "concurrency: { group: game-server-tests-long, queue: max }",
		};
		expect(choose([old], 100, 1, "long")).toEqual(["long-2"]);
		const cost = WORKFLOWS.get("cost.yml") ?? "";
		expect(isOlder(cost, old.jobs)).toBe(true);
		for (const jobs of [
			run(2, "cost.yml", "line / Choose: queued").jobs,
			run(3, "cost.yml", "line / Choose: completed", "aot, line long").jobs,
			run(4, "cost.yml", "ma-scenes: completed").jobs,
			run(5, "cost.yml").jobs,
		]) {
			expect(isOlder(cost, jobs)).toBe(false);
		}
		expect(isOlder(WORKFLOWS.get("fixed-1.yml") ?? "", old.jobs)).toBe(false);
	});

	test("a run that waits for an older one of its workflow has no line yet", () => {
		expect(choose([run(1, "five.yml")])).toEqual(["1"]);
	});
});

describe("the workflows that choose", () => {
	const folder = ".github/workflows";
	const files = readdirSync(folder)
		.filter((file) => file.endsWith(".yml") && file !== "server-lines.yml")
		.map((file) => [file, readFileSync(`${folder}/${file}`, "utf8")] as const)
		.filter(([, text]) => asksFor(text));

	test("are found", () => {
		expect(files.length).toBeGreaterThan(5);
	});

	test("are all tests on a game server; one with a fixed line waits while others are empty", () => {
		const fixed = readdirSync(folder)
			.filter((file) => file.endsWith(".yml"))
			.map((file) => [file, readFileSync(`${folder}/${file}`, "utf8")] as const)
			.filter(([, text]) => inLines(text) && !asksFor(text))
			.map(([file]) => file);
		// Its seven parts of half an hour are spread over the lines in the file.
		expect(fixed).toEqual(["slender-maps.yml"]);
	});

	test.each(files)(
		"%s waits in its line and shows it in the job's name",
		(_, text) => {
			expect(inLines(text)).toBe(true);
			expect(text).toMatch(WAITS);
			expect(text).toMatch(SHOWS);
			expect(text).toContain(
				'group: "game-server-tests-${{ fromJSON(needs.line.outputs.lines)['
			);
			expect(text).not.toMatch(FIXED);
		}
	);
});
