// "On the team since" on the Staff view (#1333).
//   cd apps/server && bun test src/services/admin-xp/staff-profile.test.ts
import { describe, expect, test } from "bun:test";

import { teamStart } from "./staff-profile";

const day = (at: string) => new Date(`${at}T12:00:00Z`);

describe("teamStart", () => {
	test("is the oldest known date", () => {
		expect(teamStart([day("2026-12-12"), day("2026-11-02")], null)).toBe(
			"2026-11-02T12:00:00.000Z"
		);
	});

	test("is left out when Team XP is older than it", () => {
		expect(teamStart([day("2026-12-12")], day("2026-10-05"))).toBeNull();
	});

	test("stays when the first Team XP is from the same day or later", () => {
		const start = [day("2026-12-12")];
		const same = new Date("2026-12-12T01:00:00Z");
		expect(teamStart(start, same)).toBe("2026-12-12T12:00:00.000Z");
		expect(teamStart(start, day("2026-12-20"))).toBe(
			"2026-12-12T12:00:00.000Z"
		);
	});

	test("is null when nothing is known", () => {
		expect(teamStart([], day("2026-10-05"))).toBeNull();
	});
});
