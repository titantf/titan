// The words for a server where only the seats kept for Titan+ are left (#4822).
import { describe, expect, test } from "bun:test";

import { server } from "./server-fixtures";
import { plusNote } from "./server-status";

describe("plusNote", () => {
	test("names the seats when all that are left are kept", () => {
		expect(plusNote(server(1, { people: 9, reserved: 1, slots: 10 }))).toBe(
			"Last 1 for Titan+"
		);
		expect(plusNote(server(1, { people: 30, reserved: 2, slots: 32 }))).toBe(
			"Last 2 for Titan+"
		);
	});

	test("a player who is loading has a seat", () => {
		expect(
			plusNote(server(1, { connecting: 1, people: 8, reserved: 1, slots: 10 }))
		).toBe("Last 1 for Titan+");
	});

	test("nothing while anyone can join, when full and when down", () => {
		for (const over of [
			{ people: 8, reserved: 1, slots: 10 },
			{ people: 9, reserved: 0, slots: 10 },
			{ people: 10, reserved: 1, slots: 10 },
			{ offline: true },
		]) {
			expect(plusNote(server(1, over))).toBeNull();
		}
	});
});
