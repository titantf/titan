/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	isProfileTab,
	PROFILE_PAGES,
	profileHref,
	profileTabOf,
	profileTitle,
} from "./profile-pages";

const ID = "76561198000000001";

describe("the pages of a profile", () => {
	test("every tab's address leads back to that tab", () => {
		for (const { id } of PROFILE_PAGES) {
			expect(profileTabOf(profileHref(ID, id))).toBe(id);
		}
		expect(profileHref(ID, "activity")).toBe(`/u/${ID}`);
		expect(profileHref(ID, "comments")).toBe(`/u/${ID}/comments`);
		expect(profileHref(ID, "runs")).toBe(`/u/${ID}/runs`);
		expect(profileHref(ID, "staff")).toBe(`/u/${ID}/staff`);
	});

	test("Runs is next to Sessions", () => {
		const ids: string[] = PROFILE_PAGES.map(({ id }) => id);
		expect(ids.indexOf("runs")).toBe(ids.indexOf("sessions") + 1);
	});

	test("what a player owns, wants and works on comes right after Activity", () => {
		const ids: string[] = PROFILE_PAGES.map(({ id }) => id);
		expect(ids.slice(0, 5)).toEqual([
			"activity",
			"inventory",
			"collection",
			"wishlist",
			"contracts",
		]);
	});

	test("the checklist, the pets and the MvM Book are on the Collection tab", () => {
		expect(profileTabOf(`/u/${ID}/collection/checklist`)).toBe("collection");
		expect(profileTabOf(`/u/${ID}/collection/pets`)).toBe("collection");
		expect(profileTabOf(`/u/${ID}/collection/mvm`)).toBe("collection");
	});

	test("the Staff view is not a tab", () => {
		expect(isProfileTab("staff")).toBe(false);
		expect(profileTabOf(`/u/${ID}/staff`)).toBe("activity");
	});

	test("a title of its own for each", () => {
		expect(profileTitle("Mann", "activity")).toBe("Mann · Profiles");
		expect(profileTitle("Mann", "comments")).toBe("Mann · Guestbook");
		expect(profileTitle("Mann", "staff")).toBe("Mann · Staff");
	});
});
