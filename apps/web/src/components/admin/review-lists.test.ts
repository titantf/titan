import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * The lists where staff decide on something (#2002). A filter this browser
 * saved earlier must never leave one of them looking empty while something
 * waits: each hands its filter memory to `useNothingHidden`, which shows
 * everything again. A new list like these is added here.
 */
const REVIEW_LISTS = [
	"applications/application-list.tsx",
	"ban-appeals/ban-appeal-list.tsx",
	"ban-reviews/review-list.tsx",
	"bug-reports/bug-report-list.tsx",
	"gallery/screenshot-queue.tsx",
	"mission-submissions/submission-list.tsx",
	"reports/report-list.tsx",
	"sponsorships/sponsorship-list.tsx",
	"workshop-reviews/community-vote-list.tsx",
	"workshop-reviews/review-list.tsx",
];

const SHOWS_ALL = /\buseNothingHidden\(\s*\w/;

describe("a saved filter never hides what waits for staff", () => {
	for (const file of REVIEW_LISTS) {
		test(file, () => {
			expect(readFileSync(join(import.meta.dir, file), "utf8")).toMatch(
				SHOWS_ALL
			);
		});
	}
});
