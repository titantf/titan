import { describe, expect, test } from "bun:test";
import {
	chooseLines,
	EXTRA,
	freeBeside,
	GAME,
	isGameTrial,
	KEEP,
	LINES,
	noServer,
	onMachines,
	PUSH,
	trialGroups,
	trialJobs,
	workInLines,
} from "./trial-lines";

const waiting = (name: string) => ({ name, status: "pending" });
const EMPTY = workInLines([]);
const ALL = trialJobs(
	"types tests lint build plugins",
	[0, 1, 2, 3, 4, 5, 6, 7, 8]
);

describe("the work in each line", () => {
	test("a waiting job counts whole, a running one half, a finished one not", () => {
		const work = workInLines([
			waiting("Tests (3), side-4"),
			{ name: "Tests (1), side-4", status: "in_progress" },
			{ name: "Build, side-4", status: "completed" },
		]);
		expect(work.get(4)).toBe(9);
		expect(work.get(3)).toBe(0);
	});

	test("a job has a machine or is next to get one, unless it waits for its line", () => {
		const jobs = ["in_progress", "queued", "pending", "completed"].map(
			(status) => ({ name: "Tests (1), side-4", status })
		);
		expect(onMachines(jobs)).toBe(2);
	});

	test("a push that runs or waits keeps its machines, also those it does not have yet", () => {
		const jobs = (count: number, status = "in_progress") =>
			Array.from({ length: count }, () => ({ name: "Build", status }));
		expect(freeBeside(jobs(6), null)).toBe(14);
		const waits = freeBeside(jobs(6), []);
		expect(waits - KEEP).toBe(20 - 6 - PUSH);
		expect(freeBeside(jobs(6), jobs(3))).toBe(waits);
		expect(freeBeside(jobs(6), jobs(PUSH + 1, "queued"))).toBe(waits - 1);
	});

	test("jobs without a line, or with one of other workflows, are left out", () => {
		const work = workInLines([waiting("Tests (3)"), waiting("Tests, side-1")]);
		expect(work).toEqual(EMPTY);
	});
});

describe("the test groups of a trial", () => {
	const file = (path: string, before = path) =>
		`diff --git a/${before} b/${path}`;
	const page = file("apps/web/src/app/(site)/shop/page.tsx");

	test("a change without server code needs group 0 alone", () => {
		for (const other of [
			file("packages/ui/src/card.tsx"),
			file("game/tf/addons/sourcemod/scripting/titan-mvm.sp"),
			file("game/server/setup.sh", "game/server/old.sh"),
			file("apps/fumadocs/content/docs/index.mdx"),
			file("docs/game/API.md"),
			file("scripts/game/lint.sh"),
			file("scripts/ci/web-shots-shop.mjs"),
			file("README.md"),
			file(".github/workflows/game.yml"),
			file("apps/server/src/routes/live.routes.test.ts"),
		]) {
			expect(noServer([page, other])).toBe(true);
		}
		expect(trialGroups([0, 1, 2, 3, 4], true)).toEqual([0]);
	});

	test("one file from elsewhere, or a list that is missing, keeps all groups", () => {
		for (const other of [
			file("apps/server/src/app.ts"),
			file("apps/web/src/moved.ts", "packages/contracts/src/moved.ts"),
			file("apps/web/package.json"),
			file("apps/website/a.ts"),
			file("apps/server/src/testing/db.ts"),
			file("apps/server/src/made.test.ts", "apps/server/src/made.ts"),
			file("apps/trade-bot/src/processor.ts"),
			file("packages/game-contract/src/index.ts"),
			file("scripts/ci/test-group.sh"),
			file("game/package.json"),
			file("bun.lock"),
			'diff --git "a/apps/web/\\303\\251.ts" "b/apps/web/\\303\\251.ts"',
		]) {
			expect(noServer([page, other])).toBe(false);
		}
		expect(noServer([])).toBe(false);
		expect(trialGroups([0, 1, 2, 3, 4], false)).toEqual([0, 1, 2, 3, 4]);
	});

	test("groups that do not exist are left out, a repeat of one group stays", () => {
		expect(trialGroups([0, 1, 2, 3, 4, 5, 6, 7, 8], false)).toEqual([
			0, 1, 2, 3, 4,
		]);
		expect(trialGroups([2], true)).toEqual([2]);
	});
});

describe("the jobs of a trial", () => {
	test("lint has no line, it starts at once", () => {
		expect(trialJobs("types lint", [])).toEqual([["types", "Type check"]]);
		expect(trialJobs("lint plugins", [])).toEqual([
			["plugins", "Game plugins"],
		]);
	});
});

describe("the line of each job", () => {
	test("a full trial spreads over all lines, none twice as long as another", () => {
		const lines = chooseLines(ALL, EMPTY, 0);
		expect(Object.keys(lines).length).toBe(12);
		const work = workInLines(
			ALL.map(([key, name]) => waiting(`${name}, side-${lines[key]}`))
		);
		const minutes = LINES.map((line) => work.get(line) ?? 0);
		expect(Math.min(...minutes)).toBeGreaterThan(0);
		expect(Math.max(...minutes)).toBeLessThan(2 * Math.min(...minutes));
	});

	test("a small trial takes the empty line, not the one behind a large trial", () => {
		const busy = LINES.filter((line) => line !== 12).map((line) =>
			waiting(`Tests (0), side-${line}`)
		);
		for (const turn of [0, 1, 2]) {
			expect(
				chooseLines(trialJobs("types", []), workInLines(busy), turn)
			).toEqual({ types: 12 });
		}
	});

	describe("the line of game trials", () => {
		const full = LINES.flatMap((line) => [
			waiting(`Tests (0), side-${line}`),
			waiting(`Tests (1), side-${line}`),
			waiting(`Build, side-${line}`),
		]);

		test("plugins, their test group and types do not wait behind other trials", () => {
			for (const turn of [0, 1, 2]) {
				expect(
					chooseLines(
						trialJobs("lint types tests plugins", [0]),
						workInLines(full),
						turn
					)
				).toEqual({ plugins: GAME, "tests-0": GAME, types: GAME });
			}
		});

		test("no other trial takes it, also when it is empty and all others are full", () => {
			for (const jobs of [
				ALL,
				trialJobs("tests plugins", [0, 1]),
				trialJobs("types build plugins", []),
				trialJobs("types tests", [0]),
				trialJobs("types", []),
			]) {
				expect(isGameTrial(jobs)).toBe(false);
				const lines = chooseLines(jobs, workInLines(full), 0);
				expect(Object.values(lines)).not.toContain(GAME);
			}
		});

		test("a shorter usual line is better than a long one of its own", () => {
			const own = [1, 2, 3].map(() => waiting(`Game plugins, side-${GAME}`));
			const work = workInLines([...own, ...full.slice(3)]);
			expect(chooseLines(trialJobs("plugins", []), work, 1)).toEqual({
				plugins: LINES[0] as number,
			});
		});
	});

	describe("the extra lines", () => {
		const full = LINES.map((line) => waiting(`Tests (0), side-${line}`));
		const extras = (lines: Record<string, number>) =>
			Object.values(lines).filter((line) => EXTRA.includes(line));

		test("stay closed while no more machines are free than a push needs", () => {
			expect(extras(chooseLines(ALL, workInLines(full), 0, KEEP))).toEqual([]);
		});

		test("each takes one job, as many as there are machines to spare", () => {
			const some = extras(chooseLines(ALL, workInLines(full), 0, KEEP + 3));
			expect(some.length).toBe(3);
			expect(new Set(some).size).toBe(3);
			const all = extras(chooseLines(ALL, workInLines(full), 0, 20));
			expect(all.length).toBe(EXTRA.length);
		});

		test("one with a job in it is not taken", () => {
			const taken = EXTRA.slice(1).map((line) => ({
				name: `Build, side-${line}`,
				status: "in_progress",
			}));
			const lines = chooseLines(ALL, workInLines([...full, ...taken]), 0, 20);
			expect(extras(lines)).toEqual([EXTRA[0] as number]);
		});

		test("a job that need not wait stays in the usual lines", () => {
			expect(
				extras(chooseLines(trialJobs("types build", []), EMPTY, 0, 20))
			).toEqual([]);
		});
	});

	test("trials sent together start in different lines", () => {
		const first = [0, 1, 2].map(
			(turn) => chooseLines(trialJobs("types", []), EMPTY, turn).types
		);
		expect(new Set(first).size).toBe(3);
	});
});
