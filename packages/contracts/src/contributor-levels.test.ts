import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	CONTRIBUTOR_LEVELS,
	contributorLevelFor,
	contributorLevelLabel,
	contributorPoints,
	raiseContributorLevel,
} from "./contributor-levels";

const IMPORT_RE = /^import\s/m;

describe("contributor levels", () => {
	test("a merged pull request is 3 points, a completed issue 1", () => {
		expect(contributorPoints({ completedIssues: 2, mergedPrs: 3 })).toBe(11);
		expect(contributorPoints({})).toBe(0);
		expect(
			contributorPoints({ completedIssues: -4, mergedPrs: Number.NaN })
		).toBe(0);
	});

	test("levels start at 1, 5, 15, 40 and 100 points", () => {
		expect(CONTRIBUTOR_LEVELS.map((l) => l.points)).toEqual([
			1, 5, 15, 40, 100,
		]);
		expect(
			contributorLevelFor({ completedIssues: 0, mergedPrs: 0 })
		).toBeNull();
		expect(contributorLevelFor(null)).toBeNull();
		const at = (completedIssues: number) =>
			contributorLevelFor({ completedIssues, mergedPrs: 0 })?.name;
		expect([1, 4, 5, 14, 15, 39, 40, 99, 100, 5000].map(at)).toEqual([
			"Contributor",
			"Contributor",
			"Tinkerer",
			"Tinkerer",
			"Builder",
			"Builder",
			"Engineer",
			"Engineer",
			"Architect",
			"Architect",
		]);
	});

	test("the next level and its points, none at the top", () => {
		expect(contributorLevelFor({ completedIssues: 1, mergedPrs: 1 })).toEqual({
			completedIssues: 1,
			level: 1,
			mergedPrs: 1,
			name: "Contributor",
			next: { name: "Tinkerer", points: 5 },
			points: 4,
		});
		expect(
			contributorLevelFor({ completedIssues: 0, mergedPrs: 40 })?.next
		).toBeNull();
	});

	test("the label names the work", () => {
		const builder = contributorLevelFor({ completedIssues: 3, mergedPrs: 4 });
		expect(builder && contributorLevelLabel(builder)).toBe(
			"Builder, contributor level 3: 4 merged pull requests and 3 completed issues (15 points)"
		);
		const one = contributorLevelFor({ completedIssues: 1, mergedPrs: 0 });
		expect(one && contributorLevelLabel(one)).toBe(
			"Contributor, contributor level 1: 1 completed issue (1 point)"
		);
	});

	test("a level staff set raises the counted one and never lowers it (#1431)", () => {
		const one = contributorLevelFor({ completedIssues: 1, mergedPrs: 0 });
		expect(raiseContributorLevel(one, 3)).toEqual({
			completedIssues: 1,
			level: 3,
			mergedPrs: 0,
			name: "Builder",
			next: { name: "Engineer", points: 40 },
			points: 1,
		});
		expect(raiseContributorLevel(one, 1)).toBe(one);
		expect(raiseContributorLevel(one, 0)).toBe(one);
		expect(raiseContributorLevel(null, 0)).toBeNull();
		const byHand = raiseContributorLevel(null, 5);
		expect(byHand?.next).toBeNull();
		expect(byHand && contributorLevelLabel(byHand)).toBe(
			"Architect, contributor level 5"
		);
	});

	test("has no imports (client components load it)", () => {
		const source = readFileSync(
			new URL("contributor-levels.ts", import.meta.url),
			"utf8"
		);
		expect(source).not.toMatch(IMPORT_RE);
	});
});
