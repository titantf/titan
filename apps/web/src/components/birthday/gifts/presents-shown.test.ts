import { describe, expect, test } from "bun:test";
import type {
	BirthdayGift,
	BirthdayGiftState,
} from "@hype/contracts/birthday-gifts";

import { hasPresentsToShow, shownPresents } from "./presents-shown";

const person = { avatar: "", name: "Rita", steamId: "76561198000000001" };

const gift = (id: string, state: BirthdayGiftState): BirthdayGift => ({
	contents: null,
	createdAt: "2026-12-06T00:00:00.000Z",
	from: person,
	id,
	note: "",
	openedAt: state === "opened" ? "2026-12-06T01:00:00.000Z" : null,
	returnedAt: null,
	state,
	to: person,
	wrap: "party",
});

describe("presents the profile shows", () => {
	const gifts = [gift("a", "opened"), gift("b", "wrapped")];

	test("inside the banner every present, outside it only wrapped ones", () => {
		expect(shownPresents(gifts, false).map((g) => g.id)).toEqual(["a", "b"]);
		expect(shownPresents(gifts, true).map((g) => g.id)).toEqual(["b"]);
	});

	test("no present, nothing to load", () => {
		expect(hasPresentsToShow([], false)).toBe(false);
		expect(hasPresentsToShow([], true, "a")).toBe(false);
	});

	test("opened presents on another day load nothing", () => {
		expect(hasPresentsToShow([gift("a", "opened")], true)).toBe(false);
		expect(hasPresentsToShow([gift("a", "opened")], false)).toBe(true);
	});

	test("the present a notification links to loads the list, even opened", () => {
		expect(hasPresentsToShow([gift("a", "opened")], true, "a")).toBe(true);
		expect(hasPresentsToShow([gift("a", "opened")], true, "z")).toBe(false);
	});
});
