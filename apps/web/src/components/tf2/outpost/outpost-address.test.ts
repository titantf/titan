// The Outpost's page link: what a search writes into it is read back the same.
import { describe, expect, test } from "bun:test";

import {
	hasLook,
	OUTPOST_HOME,
	type OutpostAddress,
	readOutpost,
	writeOutpost,
} from "./outpost-address";

const HREF = "/outpost";
const TRADE = "64b7f0c2a1b2c3d4e5f60718";
const SKIN_OR_WEAR = /itemSkin|itemWear/;

const SEARCH: OutpostAddress = {
	...OUTPOST_HOME,
	effect: 701,
	item: "scattergun",
	kind: "tf2",
	quality: "decorated",
	side: "want",
	skin: 14,
	wear: 1,
};

describe("the Outpost's link", () => {
	test("keeps a search by quality, skin, wear and effect", () => {
		const [path = "", query = ""] = writeOutpost(SEARCH).split("?");
		expect(path).toBe(HREF);
		expect(query).toContain("itemSkin=14&itemWear=1");
		expect(readOutpost(path, `?${query}`)).toEqual(SEARCH);
	});

	test("every list, the form and one trade have a path of their own", () => {
		for (const [show, path] of [
			["open", HREF],
			["bookmarks", "/outpost/bookmarks"],
			["mine", "/outpost/mine"],
			["post", "/outpost/new"],
		] as const) {
			const address = { ...OUTPOST_HOME, show };
			expect(writeOutpost(address)).toBe(path);
			expect(readOutpost(path, "")).toEqual(address);
		}
		const trade = { ...OUTPOST_HOME, trade: TRADE };
		expect(writeOutpost(trade, "kind=titan&q=hat")).toBe(`/outpost/${TRADE}`);
		expect(readOutpost(`/outpost/${TRADE}`, "")).toEqual(trade);
	});

	test("your closed trades have a link, and no other list takes it over", () => {
		const closed = { ...OUTPOST_HOME, closed: true, show: "mine" } as const;
		expect(writeOutpost(closed)).toBe("/outpost/mine?closed=1");
		expect(readOutpost("/outpost/mine", "?closed=1")).toEqual(closed);
		expect(writeOutpost({ ...closed, show: "open" }, "closed=1")).toBe(HREF);
		expect(readOutpost(HREF, "?closed=1")).toEqual(OUTPOST_HOME);
	});

	test("what else the address holds stays", () => {
		expect(writeOutpost(OUTPOST_HOME, "ingame=1&item=hat")).toBe(
			"/outpost?ingame=1"
		);
	});

	test("a cleared filter leaves the link", () => {
		const [, query] = writeOutpost(SEARCH).split("?");
		const cleared = { ...SEARCH, skin: null, wear: null };
		expect(writeOutpost(cleared, query)).not.toMatch(SKIN_OR_WEAR);
	});

	test("a skin or wear that can't be one means any", () => {
		expect(readOutpost(HREF, "?itemSkin=owl&itemWear=6")).toEqual(OUTPOST_HOME);
	});

	test("a skin or a wear alone is a search", () => {
		expect(hasLook(OUTPOST_HOME)).toBe(false);
		expect(hasLook({ ...OUTPOST_HOME, skin: 0 })).toBe(true);
		expect(hasLook({ ...OUTPOST_HOME, wear: 5 })).toBe(true);
	});
});
