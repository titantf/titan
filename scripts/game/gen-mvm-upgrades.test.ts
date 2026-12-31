// The extended upgrade station (titantf/titan#1640). An upgrade is its place in
// the list, in TF2, in a player's own game and in what a player bought, so these
// tests hold the order: TF2's own first, and the class files as generated.
// The rules of titan-mvm are tested in tests/test-titan-mvm-upgrade-lists.sp.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	isStock,
	namesClass,
	readStockFile,
	readUpgrades,
	renderClassFile,
	SOURCE_FILE,
	stationOf,
	stockDifferences,
	UPGRADE_CLASSES,
	UPGRADES_DIR,
} from "./gen-mvm-upgrades";

const ROOT = join(import.meta.dir, "..", "..");
const GAME = join(ROOT, "game");
const TITAN_MVM = join(
	GAME,
	"tf",
	"addons",
	"sourcemod",
	"scripting",
	"titan-mvm"
);
/** TF2's own list has this many, and its dearest upgrade costs this. */
const STOCK_COUNT = 63;
const STOCK_DEAREST = 500;
/** TF2 names a bought upgrade with one byte. */
const MOST = 255;
/** A tab of the station's panel has room for this many more. */
const PANEL_EXTRA = 3;
const SPACES = /\s+/u;
const QUOTED = /"([^"]*)"/gu;

const read = (file: string) => readFileSync(join(UPGRADES_DIR, file), "utf8");
const entries = readUpgrades(read(SOURCE_FILE));
const stock = entries.filter(isStock);
const extra = entries.filter((entry) => !isStock(entry));

describe("the list of all upgrades", () => {
	test("TF2's own come first, and all fit in TF2's one byte", () => {
		expect(stock.length).toBe(STOCK_COUNT);
		expect(entries.slice(0, STOCK_COUNT).every(isStock)).toBe(true);
		expect(entries.length).toBeLessThanOrEqual(MOST);
		expect(stock[0]?.attribute).toBe("damage bonus");
		expect(stock.at(-1)?.attribute).toBe("increased jump height");
	});

	test("every upgrade has what TF2 needs to read it", () => {
		for (const entry of entries) {
			for (const key of ["attribute", "icon", "increment", "cap", "cost"]) {
				expect(entry[key], `${entry.attribute}: ${key}`).toBeTruthy();
			}
			expect(["0", "1", "2"]).toContain(entry.ui_group ?? "");
		}
	});

	test("no extra upgrade is there twice or in TF2's own part", () => {
		const own = new Set(stock.map((entry) => entry.attribute));
		const names = extra.map((entry) => entry.attribute);
		expect(new Set(names).size).toBe(names.length);
		expect(names.filter((name) => own.has(name))).toEqual([]);
	});

	test("every extra upgrade costs more than TF2's dearest", () => {
		expect(Math.max(...stock.map((entry) => Number(entry.cost)))).toBe(
			STOCK_DEAREST
		);
		expect(
			extra
				.filter((entry) => !(Number(entry.cost) > STOCK_DEAREST))
				.map((entry) => entry.attribute)
		).toEqual([]);
	});

	test("the classes are TF2's, and the text fits titan-mvm's buffers", () => {
		const known = new Set<string>(["all", ...UPGRADE_CLASSES]);
		for (const { attribute, classes, station, needs } of extra) {
			const named = `${classes ?? ""} ${station ?? ""}`.trim().split(SPACES);
			expect(
				named.filter((name) => !known.has(name)),
				attribute
			).toEqual([]);
			expect((classes ?? "").length).toBeLessThan(94);
			expect((needs ?? "").length).toBeLessThan(128);
		}
	});

	test("every extra upgrade has a readable name in !upgrades", () => {
		const text = readFileSync(join(TITAN_MVM, "autoupgrade-names.sp"), "utf8");
		const start = text.indexOf("s_AutoNames[][]");
		const table = [
			...text.slice(start, text.indexOf("};", start)).matchAll(QUOTED),
		].map((match) => match[1] ?? "");
		const named = new Set(
			table.filter((_, at) => at % 2 === 0).map((name) => name.toLowerCase())
		);
		expect(
			extra
				.map((entry) => entry.attribute ?? "")
				.filter((name) => !named.has(name.toLowerCase()))
		).toEqual([]);
	});
});

describe("the station's panel of each class", () => {
	test("there is one file for each class and no other", () => {
		expect(readdirSync(UPGRADES_DIR).sort()).toEqual(
			[
				SOURCE_FILE,
				...UPGRADE_CLASSES.map((name) => `extended_${name}.txt`),
			].sort()
		);
	});

	for (const name of UPGRADE_CLASSES) {
		test(`${name}: up to date, and the extra ones fit on the panel`, () => {
			expect(read(`extended_${name}.txt`)).toBe(renderClassFile(entries, name));
			const more = stationOf(entries, name).slice(STOCK_COUNT);
			for (const group of ["0", "1"]) {
				expect(
					more.filter((entry) => entry.ui_group === group).length
				).toBeLessThanOrEqual(PANEL_EXTRA);
			}
			for (const entry of more) {
				expect(isStock(entry)).toBe(false);
				expect(namesClass(entry.classes, name), entry.attribute).toBe(true);
				// The panel cannot tell what a player carries.
				expect(entry.needs, entry.attribute).toBeUndefined();
			}
		});
	}
});

describe("the check against TF2's own file", () => {
	const theirs = `"Upgrades"
{
	"ItemUpgrades"
	{
		"1" { "attribute" "damage bonus" "cost" "400" } // the first
	}
	"PlayerUpgrades"
	{
		"1" { "attribute" "health regen" "cost" "200" }
	}
}`;
	const ours = [
		{ attribute: "damage bonus", cost: "400", ui_group: "0" },
		{ attribute: "health regen", cost: "200", ui_group: "1" },
	];

	test("an entry gets the group of its block", () => {
		expect(readStockFile(theirs)).toEqual(ours);
		expect(stockDifferences(ours, readStockFile(theirs))).toEqual([]);
	});

	test("a new price and a new upgrade are found", () => {
		const cheaper = readStockFile(theirs.replace("400", "350"));
		expect(stockDifferences(ours, cheaper)).toEqual(["1 damage bonus: cost"]);
		expect(stockDifferences(ours.slice(0, 1), cheaper.slice(1))).toEqual([
			"1 health regen: attribute, cost, ui_group",
		]);
		expect(stockDifferences(ours.slice(0, 1), readStockFile(theirs))[0]).toBe(
			"2 upgrades in TF2, 1 here"
		);
	});
});

test("setup-missions.sh installs the lists where the server and the FastDL look", () => {
	expect(
		readFileSync(join(GAME, "server", "setup-missions.sh"), "utf8")
	).toContain(
		'tf2_install "$G"/custom/mvm/scripts/titan_upgrades/*.txt "$TF/scripts/titan_upgrades/"'
	);
});
