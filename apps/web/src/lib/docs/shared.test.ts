import { describe, expect, test } from "bun:test";

import { plainSnippet } from "./shared";

const TABLE = [
	"| Game | Command | Stake |",
	"| ------- | :-------: | ------- |",
	"| Jackpot | `!jackpot`   | $0.10 to $5,000 |",
	"| Towers | `!towers` | $0.10 to $500 |",
].join("\n");

const TABLE_MARKS = /\||---/;

describe("plainSnippet", () => {
	test("drops Markdown marks, links and tags", () => {
		expect(
			plainSnippet("**Credits**: see the [item shop](/docs/economy) <br/> now")
		).toBe("Credits: see the item shop now");
	});

	test("keeps the underscores of map, command and setting names", () => {
		expect(plainSnippet("Maps such as `vsh_maul`, every class")).toBe(
			"Maps such as vsh_maul, every class"
		);
		expect(plainSnippet("Set titan_partner_key to `tpk_`")).toBe(
			"Set titan_partner_key to tpk_"
		);
		expect(plainSnippet("Type sm\\_rank \\[name]")).toBe("Type sm_rank [name]");
		expect(plainSnippet("_One_ __two__ `**`")).toBe("One two **");
	});

	test("shows the table row that has the searched word", () => {
		expect(plainSnippet(TABLE, "towers")).toBe(
			"Towers, !towers, $0.10 to $500"
		);
	});

	test("shows the row with the most of the words, not the first with one", () => {
		expect(plainSnippet(TABLE, "$0.10 towers")).toBe(
			"Towers, !towers, $0.10 to $500"
		);
	});

	test("shows the first table row when no row has the word", () => {
		expect(plainSnippet(TABLE, "stake")).toBe(
			"Jackpot, !jackpot, $0.10 to $5,000"
		);
	});

	test("leaves no pipes or rule dashes from a table", () => {
		expect(plainSnippet(TABLE, "jackpot")).not.toMatch(TABLE_MARKS);
	});

	test("is empty for a bare tag", () => {
		expect(plainSnippet('<Figure name="getting-started" />')).toBe("");
	});

	test("keeps a sentence with a dash or a pipe that is not a table", () => {
		expect(plainSnippet("Type a | b\n- then press enter")).toBe(
			"Type a | b - then press enter"
		);
	});
});
