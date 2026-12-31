/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { abandonNote, benchNote, setNote, shelfNote } from "./set-note";

const SET = {
	blocked: null,
	copiesNeeded: 200,
	rarity: "Holy",
	target: { name: "Fire Trail" },
} as const;

describe("the line under an unopened Chemistry Set", () => {
	test("says what it takes and gives", () => {
		expect(setNote(SET)).toBe("Takes 200 copies, gives one Holy Fire Trail.");
	});

	test("says why it cannot be started", () => {
		expect(setNote({ ...SET, blocked: "ALREADY_ACTIVE" })).toBe(
			"This set is already on your bench."
		);
		expect(setNote({ ...SET, blocked: "TOO_MANY_ACTIVE" })).toContain(
			"Your bench is full"
		);
	});
});

describe("the line over the bench opened from a set", () => {
	test("says what makes room for the set, then that there is room", () => {
		expect(benchNote("ALREADY_ACTIVE")).toBe(
			"This set is already on your bench. Complete or abandon that one to start this one."
		);
		expect(benchNote("TOO_MANY_ACTIVE")).toContain("Complete or abandon one");
		expect(benchNote(null)).toBe("There is room on your bench now.");
	});
});

test("the Abandon question counts the copies in words that fit", () => {
	expect(abandonNote(0)).toBe("The set itself is lost. Nothing is returned.");
	expect(abandonNote(1)).toContain("The 1 copy you added");
	expect(abandonNote(40)).toContain("The 40 copies you added");
});

test("the crafted sets say that they are the last ones", () => {
	expect(shelfNote(1)).toBe("The last set you completed.");
	expect(shelfNote(24)).toBe("Your last 24 sets.");
});
