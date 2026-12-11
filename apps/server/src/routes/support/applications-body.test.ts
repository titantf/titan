// bun test apps/server/src/routes/support/applications-body.test.ts
// POST /applications/:position bodies are built from the shared question list
// (@hype/contracts/staff-application-questions): every question is checked,
// and only the forms that ask for availability require it.
import { describe, expect, test } from "bun:test";
import {
	APPLICATION_REQUIREMENTS,
	questionsOf,
} from "@hype/contracts/staff-application-questions";
import type { StaffPosition } from "@hype/contracts/staff-applications";

import { applicationBody } from "./applications";

const VALUE = {
	date: "2000-01-31",
	email: "hero@example.com",
	line: "A line",
	text: "Some text",
	url: "https://steamcommunity.com/profiles/76561198000000000",
} as const;

/** A complete, valid body for `position` (answers and ticked requirements only). */
const answersOf = (position: StaffPosition): Record<string, unknown> => ({
	...Object.fromEntries(
		questionsOf(position).map((q) => [q.key, VALUE[q.kind]])
	),
	listed: true,
	pitch: "Back me.",
	requirements: Object.fromEntries(
		APPLICATION_REQUIREMENTS[position].map(([k]) => [k, true])
	),
});

const AVAILABILITY = {
	english: 80,
	stopWeekdays: "22:00",
	stopWeekends: "23:00",
	weekdays: "18:00",
	weekends: "10:00",
};

describe("Hero application body", () => {
	const hero = applicationBody("hero");

	test("needs no availability and keeps every Hero answer", () => {
		const r = hero.safeParse(answersOf("hero"));
		expect(r.success).toBe(true);
		expect(r.data?.availability).toBeNull();
		expect(r.data?.answers.reporting).toBe("Some text");
		expect(r.data?.answers.additional).toBe("Some text");
		expect(Object.keys(r.data?.answers ?? {}).sort()).toEqual(
			questionsOf("hero")
				.map((q) => q.key)
				.sort()
		);
	});

	test("drops fields the Hero form does not ask", () => {
		const r = hero.safeParse({
			...answersOf("hero"),
			...AVAILABILITY,
			ban: "sm_ban Thor 0",
		});
		expect(r.success).toBe(true);
		expect(r.data?.availability).toBeNull();
		expect(r.data?.answers.ban).toBeUndefined();
	});

	test("rejects a missing required answer; the extra information stays optional", () => {
		const { reporting: _, ...noReporting } = answersOf("hero");
		expect(hero.safeParse(noReporting).success).toBe(false);
		const { additional: __, ...noAdditional } = answersOf("hero");
		expect(hero.safeParse(noAdditional).success).toBe(true);
	});

	test("the reporting pledge must be ticked", () => {
		expect(
			hero.safeParse({ ...answersOf("hero"), requirements: {} }).success
		).toBe(false);
		expect(
			hero.safeParse({
				...answersOf("hero"),
				requirements: { reports: false },
			}).success
		).toBe(false);
	});

	test("a listed application still needs a pitch", () => {
		expect(hero.safeParse({ ...answersOf("hero"), pitch: "" }).success).toBe(
			false
		);
		expect(
			hero.safeParse({ ...answersOf("hero"), listed: false, pitch: "" }).success
		).toBe(true);
	});
});

describe("moderator and admin bodies still ask for availability", () => {
	for (const position of ["moderator", "admin"] as const) {
		test(position, () => {
			const body = applicationBody(position);
			expect(body.safeParse(answersOf(position)).success).toBe(false);
			const r = body.safeParse({ ...answersOf(position), ...AVAILABILITY });
			expect(r.success).toBe(true);
			expect(r.data?.availability).toEqual(AVAILABILITY);
		});
	}
});
