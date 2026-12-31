import { describe, expect, test } from "bun:test";

import {
	applicationEdits,
	type EditDraft,
	isUndecided,
	missingRole,
} from "./application-text";

describe("missingRole", () => {
	const accepted = { position: "moderator", status: "accepted" } as const;

	test("names the role an accepted applicant does not have", () => {
		expect(missingRole({ ...accepted, applicant: { role: "user" } })).toBe(
			"mod"
		);
		expect(
			missingRole({
				...accepted,
				applicant: { role: "mod" },
				position: "admin",
			})
		).toBe("admin");
	});

	test("nothing is missing with the role or a higher one", () => {
		expect(missingRole({ ...accepted, applicant: { role: "mod" } })).toBeNull();
		expect(
			missingRole({ ...accepted, applicant: { role: "root" } })
		).toBeNull();
	});

	test("only an accepted application, and only for a staff role", () => {
		const applicant = { role: "user" };
		expect(
			missingRole({ applicant, position: "moderator", status: "reviewing" })
		).toBeNull();
		expect(
			missingRole({ applicant, position: "hero", status: "accepted" })
		).toBeNull();
		expect(
			missingRole({ applicant, position: "card-designer", status: "accepted" })
		).toBeNull();
	});
});

describe("applicationEdits", () => {
	const start: EditDraft = {
		listed: false,
		pitch: "",
		position: "moderator",
		status: "reviewing",
	};

	test("a new status from before the decision asks for an undecided one", () => {
		expect(
			applicationEdits({ ...start, status: "rejected" }, start, true)
		).toEqual({ status: "rejected", undecided: true });
	});

	test("somebody who saw the decision can change it", () => {
		const accepted: EditDraft = { ...start, status: "accepted" };
		expect(
			applicationEdits({ ...accepted, status: "rejected" }, accepted, false)
		).toEqual({ status: "rejected" });
	});

	test("without a new status it is saved, decided meanwhile or not", () => {
		expect(applicationEdits({ ...start, pitch: "Hi" }, start, true)).toEqual({
			pitch: "Hi",
		});
		expect(applicationEdits(start, start, true)).toEqual({});
	});
});

test("isUndecided: new, in review, or closed without a decision", () => {
	expect(isUndecided({ status: "new", statusSet: false })).toBe(true);
	expect(isUndecided({ status: "reviewing", statusSet: true })).toBe(true);
	expect(isUndecided({ status: "rejected", statusSet: false })).toBe(true);
	expect(isUndecided({ status: "rejected", statusSet: true })).toBe(false);
	expect(isUndecided({ status: "accepted", statusSet: false })).toBe(false);
});
