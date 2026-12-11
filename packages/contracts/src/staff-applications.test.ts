// bun test packages/contracts/src/staff-applications.test.ts
// Positions, their ticket categories and their question lists.
import { describe, expect, test } from "bun:test";

import {
	APPLICATION_QUESTIONS,
	APPLICATION_REQUIREMENTS,
	asksAvailability,
	questionsOf,
} from "./staff-application-questions";
import {
	applicationCategory,
	isStaffPosition,
	STAFF_POSITIONS,
	staffPositionSchema,
} from "./staff-applications";

describe("positions", () => {
	test("moderator, admin and Hero", () => {
		expect([...STAFF_POSITIONS]).toEqual(["moderator", "admin", "hero"]);
		expect(staffPositionSchema.safeParse("hero").success).toBe(true);
		expect(staffPositionSchema.safeParse("root").success).toBe(false);
	});

	test("isStaffPosition only accepts known positions", () => {
		expect(isStaffPosition("hero")).toBe(true);
		expect(isStaffPosition("Hero")).toBe(false);
		expect(isStaffPosition(null)).toBe(false);
		expect(isStaffPosition(undefined)).toBe(false);
	});

	test("ticket categories keep the legacy names", () => {
		expect(applicationCategory("moderator")).toBe("Moderator Application");
		expect(applicationCategory("admin")).toBe("Admin Application");
		expect(applicationCategory("hero")).toBe("Hero Application");
	});
});

describe("question lists", () => {
	for (const position of STAFF_POSITIONS) {
		test(`${position}: unique keys, nickname first, every label readable`, () => {
			const keys = questionsOf(position).map((q) => q.key);
			expect(new Set(keys).size).toBe(keys.length);
			expect(keys[0]).toBe("nickname");
			const labels = [
				...questionsOf(position).map((q) => q.label),
				...APPLICATION_REQUIREMENTS[position].map(([, label]) => label),
				...APPLICATION_QUESTIONS[position].map((s) => s.title),
			];
			for (const label of labels) {
				expect(label.trim().length).toBeGreaterThan(0);
				expect(label).not.toContain("—");
			}
		});
	}

	test("Hero asks no availability and no moderation questions", () => {
		expect(asksAvailability("hero")).toBe(false);
		expect(asksAvailability("moderator")).toBe(true);
		expect(asksAvailability("admin")).toBe(true);
		const hero = questionsOf("hero").map((q) => q.key);
		expect(hero).toContain("reporting");
		expect(hero).toContain("ideas");
		for (const key of ["ban", "commands", "rcon", "threat", "abuse"]) {
			expect(hero).not.toContain(key);
		}
		expect(APPLICATION_REQUIREMENTS.hero.length).toBeGreaterThan(0);
	});
});
