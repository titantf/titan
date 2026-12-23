import { describe, expect, test } from "bun:test";

import {
	BAN_LIFT_REASON_TEXT,
	banLiftText,
	banReviewDecideInputSchema,
	banReviewVoteInputSchema,
} from "./ban-reviews";
import {
	STRIKE_LIMITS,
	strikeCountText,
	strikeInputSchema,
	strikeSettingsInputSchema,
} from "./strikes";

describe("strikes", () => {
	test("the count never reads past the limit", () => {
		expect(strikeCountText(2, 3)).toBe("Strike 2 of 3");
		expect(strikeCountText(5, 3)).toBe("Strike 3 of 3");
	});

	test("a strike needs a reason; evidence and a timed ban are optional", () => {
		expect(strikeInputSchema.safeParse({ reason: "  " }).success).toBe(false);
		expect(strikeInputSchema.parse({ reason: " Griefing " })).toEqual({
			reason: "Griefing",
		});
		expect(
			strikeInputSchema.safeParse({
				banMinutes: STRIKE_LIMITS.maxBanMinutes + 1,
				reason: "Griefing",
			}).success
		).toBe(false);
	});

	test("one strike can not be the limit", () => {
		const settings = { autoBan: true, limit: 1, reason: "stricter" };
		expect(strikeSettingsInputSchema.safeParse(settings).success).toBe(false);
	});
});

describe("false ban or another reason", () => {
	const reason = "I checked the demo of the match and the chat log.";

	test("lifting needs the choice, keeping does not", () => {
		const vote = (body: object) =>
			banReviewVoteInputSchema.safeParse({ reason, ...body }).success;
		expect(vote({ choice: "lift" })).toBe(false);
		expect(vote({ choice: "lift", falseBan: false })).toBe(true);
		expect(vote({ choice: "uphold" })).toBe(true);
		const decide = (body: object) =>
			banReviewDecideInputSchema.safeParse({ reason, ...body }).success;
		expect(decide({ outcome: "lifted" })).toBe(false);
		expect(decide({ falseBan: true, outcome: "lifted" })).toBe(true);
		expect(decide({ outcome: "upheld" })).toBe(true);
	});

	test("has one label for each", () => {
		expect(banLiftText(true)).toBe(BAN_LIFT_REASON_TEXT["false-ban"]);
		expect(banLiftText(false)).toBe(BAN_LIFT_REASON_TEXT.other);
	});
});
