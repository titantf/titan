import { describe, expect, test } from "bun:test";
import {
	chooseLines,
	LINES,
	onlyClient,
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

	test("jobs without a line, or with one of other workflows, are left out", () => {
		const work = workInLines([waiting("Tests (3)"), waiting("Tests, side-1")]);
		expect(work).toEqual(EMPTY);
	});
});

describe("the test groups of a trial", () => {
	const file = (path: string, before = path) =>
		`diff --git a/${before} b/${path}`;
	const page = file("apps/web/src/app/(site)/shop/page.tsx");

	test("a change to client folders alone needs group 0 alone", () => {
		expect(onlyClient([page, file("packages/ui/src/card.tsx")])).toBe(true);
		expect(trialGroups([0, 1, 2, 3, 4], true)).toEqual([0]);
	});

	test("one file from elsewhere, or a list that is missing, keeps all groups", () => {
		for (const other of [
			file("apps/server/src/app.ts"),
			file("apps/web/src/moved.ts", "packages/contracts/src/moved.ts"),
			file("apps/web/package.json"),
			file("apps/website/a.ts"),
			'diff --git "a/apps/web/\\303\\251.ts" "b/apps/web/\\303\\251.ts"',
		]) {
			expect(onlyClient([page, other])).toBe(false);
		}
		expect(onlyClient([])).toBe(false);
		expect(trialGroups([0, 1, 2, 3, 4], false)).toEqual([0, 1, 2, 3, 4]);
	});

	test("groups that do not exist are left out, a repeat of one group stays", () => {
		expect(trialGroups([0, 1, 2, 3, 4, 5, 6, 7, 8], false)).toEqual([
			0, 1, 2, 3, 4,
		]);
		expect(trialGroups([2], true)).toEqual([2]);
	});
});

describe("the line of each job", () => {
	test("a full trial spreads over all lines, none twice as long as another", () => {
		const lines = chooseLines(ALL, EMPTY, 0);
		expect(Object.keys(lines).length).toBe(14);
		const work = workInLines(
			ALL.map(([key, name]) => waiting(`${name}, side-${lines[key]}`))
		);
		const minutes = [...work.values()];
		expect(Math.min(...minutes)).toBeGreaterThan(0);
		expect(Math.max(...minutes)).toBeLessThan(2 * Math.min(...minutes));
	});

	test("a small trial takes the empty line, not the one behind a large trial", () => {
		const busy = LINES.filter((line) => line !== 13).map((line) =>
			waiting(`Tests (0), side-${line}`)
		);
		for (const turn of [0, 1, 2]) {
			expect(
				chooseLines(trialJobs("lint", []), workInLines(busy), turn)
			).toEqual({ lint: 13 });
		}
	});

	test("trials sent together start in different lines", () => {
		const first = [0, 1, 2].map(
			(turn) => chooseLines(trialJobs("lint", []), EMPTY, turn).lint
		);
		expect(new Set(first).size).toBe(3);
	});
});
