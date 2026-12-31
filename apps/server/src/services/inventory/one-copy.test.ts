import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * A list of what a player owns sends each copy with its own level, effect,
 * paint, wear and the rest (#1621). `toItemDefView` alone is the item in the
 * shop: with it, a level 42 title read "Level 1-100". So code that reads copies
 * and answers with `toItemDefView` puts the copy's details on it, with
 * `inventoryCopies` or `copyViews` and `withCopy` (item-copies.ts).
 */
const ROOT = join(import.meta.dir, "../..");
const CODE = /\.ts$/;
const NOT_CODE = /\.(test|d)\.ts$|fixtures|testing|test-helpers/;
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;
const IMPORTS = /^import [\s\S]*?;$/gm;
const SENDS_ITEM = /\btoItemDefView\b/;
const READS_COPIES = /\b(?:InventoryItemModel|BankItemModel|favouritePool)\b/;
const SENDS_COPY = /\b(?:withCopy|copyMarks)\(/;

/** They read copies, but what they answer is not one. */
const NO_COPY_SENT = [
	// The cards a craft can make, and how many copies there are to use.
	"services/inventory/craft-batch.ts",
	// The words for a copy's details (its level, its paint), not a list.
	"services/inventory/item-details.ts",
	// The name of an item that was just sold or deleted.
	"services/inventory/items.ts",
	// How many pet foods and eggs of each kind the player has.
	"services/inventory/pets/stock.ts",
];

test("no server list sends a player's copy without its details", () => {
	const bare = ["routes", "services"]
		.flatMap((dir) =>
			readdirSync(join(ROOT, dir), { recursive: true }).map(
				(file) => `${dir}/${String(file).replaceAll("\\", "/")}`
			)
		)
		.filter((file) => CODE.test(file) && !NOT_CODE.test(file))
		.filter((file) => {
			const code = readFileSync(join(ROOT, file), "utf8")
				.replace(COMMENT, "")
				.replace(IMPORTS, "");
			return (
				SENDS_ITEM.test(code) &&
				READS_COPIES.test(code) &&
				!SENDS_COPY.test(code)
			);
		})
		.sort();
	expect(bare).toEqual(NO_COPY_SENT);
});
