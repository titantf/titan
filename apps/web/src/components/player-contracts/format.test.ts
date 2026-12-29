import { describe, expect, test } from "bun:test";

import { takeText } from "./format";

describe("what a player who may take a Workshop contract is told", () => {
	test("how to take it while a slot is free", () => {
		const { text, title } = takeText({ runLimitHours: 24, slotsLeft: 1 });
		expect(title).toBe("You can take this contract");
		expect(text).toContain("Finish within 1 day");
	});

	test("that it is full when other players hold every slot", () => {
		const { text, title } = takeText({ runLimitHours: 24, slotsLeft: 0 });
		expect(title).toBe("No slot is free right now");
		expect(text).not.toContain("ConTracker");
	});
});
