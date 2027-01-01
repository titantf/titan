/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	type HuntItem,
	huntCreateSchema,
	huntEditSchema,
	type StaffHunt,
} from "@hype/contracts/hunt";

import {
	huntDraftErrors,
	huntDraftOf,
	huntInputOf,
	huntSaveOf,
	prizeChoices,
} from "./draft";

const PRIZE: HuntItem = {
	image: "prize.webp",
	itemId: "a".repeat(24),
	name: "A prize",
	quality: "Iconic",
};
const HUNT: StaffHunt = {
	endedAt: null,
	endsAt: null,
	found: 0,
	gapMinutes: 45,
	hidden: null,
	name: "First hunt",
	nextAt: null,
	number: 1,
	prize: PRIZE,
	startedAt: null,
	state: "draft",
	theme: "cards",
	winner: null,
	winnerCards: null,
};

describe("the hunt form", () => {
	test("a stored hunt goes in and out of the form unchanged", () => {
		const input = huntInputOf(huntDraftOf(HUNT));
		expect(input).toEqual({
			gapMinutes: 45,
			name: "First hunt",
			prizeItemId: PRIZE.itemId,
		});
		expect(huntEditSchema.safeParse(input).success).toBe(true);
	});

	test("a new name does not send the prize the form opened with", () => {
		const opened = huntDraftOf(HUNT);
		expect(huntSaveOf({ ...opened, name: "Winter hunt" }, opened)).toEqual({
			name: "Winter hunt",
		});
		expect(huntSaveOf({ ...opened, prizeItemId: "" }, opened)).toEqual({
			prizeItemId: null,
		});
		expect(huntSaveOf(opened)).toEqual(huntInputOf(opened));
	});

	test("a new hunt needs a name, and no prize yet", () => {
		const draft = huntDraftOf();
		expect(huntDraftErrors(draft).name).toBeDefined();
		expect(huntDraftErrors(draft).gap).toBeUndefined();
		const input = huntInputOf({ ...draft, name: "  Winter hunt " });
		expect(input.name).toBe("Winter hunt");
		expect(input.prizeItemId).toBeNull();
		expect(huntCreateSchema.safeParse(input).success).toBe(true);
	});

	test.each(["", "4", "10081", "1.5", "ten"])(
		"%p minutes are not taken",
		(gap) => {
			expect(huntDraftErrors({ ...huntDraftOf(HUNT), gap }).gap).toBeDefined();
		}
	);

	test("the prize a hunt has stays among its choices, once", () => {
		const other = { ...PRIZE, itemId: "b".repeat(24) };
		expect(prizeChoices([other], PRIZE)).toEqual([PRIZE, other]);
		expect(prizeChoices([other, PRIZE], PRIZE)).toEqual([other, PRIZE]);
		expect(prizeChoices([other], null)).toEqual([other]);
	});
});
