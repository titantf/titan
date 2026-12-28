/// <reference types="bun" />

import { expect, mock, describe as suite, test } from "bun:test";

mock.module("@/env", () => ({
	ENV: { NEXT_PUBLIC_APP_URL: "https://titan.tf" },
}));

const { describe, missingTitle } = await import("./seo");

suite("describe", () => {
	test("keeps the signs of a name", () => {
		expect(describe("[TITAN] some_player_1 won round #2.")).toBe(
			"[TITAN] some_player_1 won round #2."
		);
	});

	test("takes Markdown out", () => {
		expect(
			describe("## News\n> A **big** `fix`, see [the list](/updates) now.")
		).toBe("News A big fix, see the list now.");
	});

	test("cuts on a word and never leaves half an emoji", () => {
		expect(describe("the quick brown fox jumps over", 20)).toBe(
			"the quick brown…"
		);
		expect(describe("abcdefgh😀😀😀", 10)).toBe("abcdefgh…");
	});
});

suite("missingTitle", () => {
	test("ends with the site's name, whatever the layout adds", () => {
		expect(missingTitle("Map not found")).toEqual({
			absolute: "Map not found · titan.tf",
		});
	});
});
