/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	type StaffSponsorLine,
	sponsorLineInputSchema,
} from "@hype/contracts/sponsor-lines";

import {
	daysAfter,
	sponsorDraftErrors,
	sponsorDraftOf,
	sponsorInputOf,
	withSurface,
} from "./draft";

const LINE: StaffSponsorLine = {
	endsAt: "2027-02-01T15:59:00.000Z",
	href: "https://example.com/titan",
	id: "a".repeat(24),
	note: "Ticket 1",
	price: "Example price",
	removedReason: "",
	revision: 2,
	sponsor: "Example",
	startsAt: "2027-01-01T00:00:00.000Z",
	state: "pending",
	surfaces: ["game"],
	text: "Example text.",
};

describe("sponsor line form", () => {
	test("a line saved without changes stays the same", () => {
		const {
			id: _id,
			removedReason: _reason,
			revision: _revision,
			state: _state,
			...body
		} = LINE;
		for (const zone of ["UTC", "Asia/Singapore", "America/New_York"]) {
			const input = sponsorInputOf(sponsorDraftOf(LINE, zone), LINE);
			expect(input).toEqual(body);
			expect(sponsorLineInputSchema.safeParse(input).success).toBe(true);
		}
	});

	test("an empty form names every field and sends nothing", () => {
		const draft = { ...sponsorDraftOf(undefined, "UTC"), surfaces: [] };
		const errors = sponsorDraftErrors(draft);
		for (const field of [
			"href",
			"price",
			"sponsor",
			"surfaces",
			"text",
		] as const) {
			expect(errors[field]).toBeString();
		}
		expect(sponsorInputOf(draft)).toBeNull();
	});

	test("refuses what the API refuses", () => {
		const draft = sponsorDraftOf(LINE, "UTC");
		expect(sponsorDraftErrors(draft)).toEqual({
			endsAt: null,
			href: null,
			price: null,
			sponsor: null,
			surfaces: null,
			text: null,
		});
		const wrong = [
			{ endsAt: draft.startsAt },
			{ href: "http://example.com" },
			{ href: "https://user@example.com" },
			{ sponsor: "é".repeat(20) },
			{ text: "two\nlines" },
		];
		for (const patch of wrong) {
			const changed = { ...draft, ...patch };
			expect(
				Object.values(sponsorDraftErrors(changed)).filter(Boolean)
			).toHaveLength(1);
			expect(
				sponsorLineInputSchema.safeParse(sponsorInputOf(changed)).success
			).toBe(false);
		}
	});

	test("the places keep their order and the end follows the start", () => {
		expect(withSurface(["site"], "game", true)).toEqual(["game", "site"]);
		expect(withSurface(["game", "site"], "game", false)).toEqual(["site"]);
		expect(daysAfter("2027-01-01T10:00", 7)).toBe("2027-01-08T10:00");
	});
});
