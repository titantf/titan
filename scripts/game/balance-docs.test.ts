// The docs page of the Freak Fortress weapons says what the servers do.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	changesOf,
	docsPage,
	listedWeapons,
	PAGE,
	weaponTables,
} from "./balance-docs";

test("run `bun run balance:base` when the Freak Fortress list or its words change", () => {
	const page = readFileSync(PAGE, "utf8");
	expect(page).toBe(docsPage(page));
});

test("every weapon of the list is in a table", () => {
	const missing = listedWeapons().filter(
		(weapon) => !weaponTables([weapon]).includes(changesOf(weapon))
	);
	expect(missing.map(({ name }) => name)).toEqual([]);
});

test("the downsides come last, and signs of the page's format are plain text", () => {
	expect(
		changesOf({
			stats: [
				{ text: "+50% damage bonus", tone: "good" },
				{ text: "+10% in damage when health <50% of max", tone: "good" },
				{ text: "Lets you inspect this weapon", tone: "plain" },
				{ text: "Deals no {damage}", tone: "bad" },
			],
		})
	).toBe(
		"+50% damage bonus; +10% in damage when health \\<50% of max. **Downsides:** Deals no \\{damage\\}"
	);
	expect(changesOf({ stats: [] })).toBe("No changes");
});
