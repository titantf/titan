/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	type Contest,
	contestInputSchema,
} from "@hype/contracts/art-contests-schemas";

import {
	contestDraftErrors,
	contestDraftOf,
	contestInputOf,
	daysAfter,
} from "./draft";

const NOW = new Date("2099-01-02T00:00:00.000Z");
const CONTEST: Contest = {
	description: "Draw Heavy at the beach.",
	entries: 0,
	id: "a".repeat(24),
	phase: "submissions",
	submissionsStartAt: "2099-01-01T12:00:30.000Z",
	title: "Summer banner",
	type: "banner",
	version: "2099-01-01T12:00:30.000Z",
	votingEndsAt: "2099-01-29T12:00:00.000Z",
	votingStartsAt: "2099-01-22T12:00:00.000Z",
	winner: null,
};
const FINE = {
	description: null,
	title: null,
	votingEndsAt: null,
	votingStartsAt: null,
};

describe("art contest form", () => {
	test("a contest saved without changes stays the same", () => {
		for (const zone of ["UTC", "Asia/Singapore", "America/New_York"]) {
			const draft = contestDraftOf(CONTEST, zone);
			const input = contestInputOf(draft, CONTEST);
			// Seconds the field does not show are kept: voting may have started.
			expect(input).toEqual({
				description: CONTEST.description,
				submissionsStartAt: CONTEST.submissionsStartAt,
				title: CONTEST.title,
				type: CONTEST.type,
				votingEndsAt: CONTEST.votingEndsAt,
				votingStartsAt: CONTEST.votingStartsAt,
			});
			expect(contestInputSchema.safeParse(input).success).toBe(true);
			expect(contestDraftErrors(draft, CONTEST, NOW)).toEqual(FINE);
		}
	});

	test("an empty form names its texts and sends nothing", () => {
		const draft = contestDraftOf(undefined, "UTC");
		const errors = contestDraftErrors(draft);
		expect(errors.description).toBeString();
		expect(errors.title).toBeString();
		expect(contestInputOf(draft)).toBeNull();
	});

	test("pictures for a new contest open now, so the quick dates work", () => {
		const draft = contestDraftOf(undefined, "UTC", NOW);
		expect(draft.submissionsStartAt).toBe("2099-01-02T00:00");
		expect(daysAfter(draft.submissionsStartAt, 14)).toBe("2099-01-16T00:00");
	});

	test("refuses dates the API refuses", () => {
		const draft = contestDraftOf(CONTEST, "UTC");
		const wrong = {
			votingEndsAt: { ...draft, votingEndsAt: draft.votingStartsAt },
			votingStartsAt: { ...draft, votingStartsAt: "2098-12-31T12:00" },
		};
		for (const [field, changed] of Object.entries(wrong)) {
			const errors = contestDraftErrors(changed, undefined, NOW);
			expect({ ...errors, [field]: null }).toEqual(FINE);
			expect(errors[field as keyof typeof errors]).toBeString();
			expect(
				contestInputSchema.safeParse(contestInputOf(changed)).success
			).toBe(false);
		}
	});

	test("refuses an end that is over", () => {
		const later = new Date("2099-02-01T00:00:00.000Z");
		const errors = contestDraftErrors(
			contestDraftOf(CONTEST, "UTC"),
			CONTEST,
			later
		);
		expect(errors).toEqual({
			...FINE,
			votingEndsAt: "Voting must end in the future.",
		});
	});

	test("the quick dates keep the time of day", () => {
		expect(daysAfter("2099-01-01T10:00", 21)).toBe("2099-01-22T10:00");
		expect(daysAfter("", 7)).toBe("");
	});
});
