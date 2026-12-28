/// <reference types="bun" />
// A phone's drawer scrolls. A list that scrolls inside it showed three players
// and two scroll bars.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) =>
	readFileSync(new URL(path, import.meta.url), "utf8");

describe("lists in a phone's drawer have their full height", () => {
	test("the players for a new group", () => {
		const picker = read("groups/player-picker.tsx");
		expect(picker).toContain("max-md:max-h-none max-md:overflow-visible");
		// How many are picked stays above the long list.
		expect(picker.indexOf("of {max} picked")).toBeLessThan(
			picker.indexOf("<section")
		);
	});

	test("the player to write to", () => {
		expect(read("../../commerce/recipient-picker.tsx")).toContain(
			"max-md:in-data-[slot=dialog-content]:max-h-none"
		);
	});
});

test("a player's picture is as wide as a guild's in the list of chats", () => {
	// `size="lg"` is 40px and wins over the class.
	expect(read("inbox.tsx")).toContain(
		'<AuthorAvatar author={player} className="size-11" />'
	);
});
