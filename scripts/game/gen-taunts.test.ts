// Taunt menu generator (`bun run game:taunts`): the KeyValues reader, the
// choice and order of taunts, and the committed table itself. The game files
// are not in the repo, so the generator runs here on a small schema.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	collectTaunts,
	englishTokens,
	renderTauntData,
	resolvePrefabs,
	TAUNT_DATA_PATH,
	TF_CLASSES,
	tauntLabel,
} from "./gen-taunts";
import { kvBlock, parseKeyValues } from "./keyvalues";

const ITEMS_GAME = `
"items_game"
{
	"prefabs"
	{
		"base_taunt" { "item_slot" "taunt" "item_class" "no_entity" }
		"taunt" { "prefab" "base_taunt" "min_ilevel" "1" }
		"hat" { "item_slot" "head" }
	}
	"items"
	{
		"default" { "name" "default" }
		"167" // all classes, no release date
		{
			"name" "High Five Taunt"
			"prefab" "valve taunt"
			"item_name" "#TF_TauntEnabler_HighFive"
			"used_by_classes" { "scout" "1" "sniper" "1" "soldier" "1" "Demoman" "1" "medic" "1" "heavy" "1" "pyro" "1" "spy" "1" "engineer" "1" }
		}
		"940" { "name" "A Hat" "prefab" "hat" "item_name" "#TF_Hat" "used_by_classes" { "scout" "1" } }
		"1117" { "name" "Battin" "prefab" "taunt" "item_name" "#TF_TauntScoutBatMan" "first_sale_date" "2014/06/17" "used_by_classes" { "scout" "1" } }
		"31634" { "name" "Sear" "prefab" "no_craft taunt" "item_name" "#TF_taunt_sear_you_later" "first_sale_date" "2026/09/25" "used_by_classes" { "pyro" "1" } }
		"31632" { "name" "Show" "prefab" "no_craft taunt" "item_name" "#tf_TAUNT_showrunners_spirit" "first_sale_date" "2026/09/25" "used_by_classes" { "scout" "1" } }
	}
}
"items_game"
{
	"items"
	{
		"31577" { "name" "Fail" "item_slot" "taunt" "item_name" "#TF_taunt_the_critical_fail" "first_sale_date" "2025/12/02" }
	}
}
`;

const ENGLISH = `
"lang"
{
	"Language" "English"
	"Tokens"
	{
		"TF_TauntEnabler_HighFive"		"Taunt: The High Five!"
		"[english]TF_TauntEnabler_HighFive"	"wrong"
		"TF_TauntScoutBatMan"	"Taunt: Battin' a Thousand"
		"TF_taunt_sear_you_later"	"Taunt: Sear You Later"
		"TF_taunt_showrunners_spirit"	"Taunt: Showrunner's Spirit"
		"TF_taunt_the_critical_fail"	"Taunt: The \\"Critical\\" Fail" [$WIN32]
		"TF_Hat"	"A Hat"
	}
}
`;

const taunts = () =>
	collectTaunts(
		parseKeyValues(ITEMS_GAME),
		englishTokens(parseKeyValues(ENGLISH))
	);

describe("parseKeyValues", () => {
	test("reads nested blocks, comments, escapes and bare tokens", () => {
		const kv = parseKeyValues(
			'root { "a" "1" // note\n b two "c" { "d" "x\\"y" } }'
		);
		expect(kv).toEqual({ root: { a: "1", b: "two", c: { d: 'x"y' } } });
	});

	test("merges a block that appears twice", () => {
		const items = kvBlock(
			kvBlock(parseKeyValues(ITEMS_GAME), "items_game"),
			"items"
		);
		expect(Object.keys(items)).toContain("167");
		expect(Object.keys(items)).toContain("31577");
	});

	test("refuses broken text", () => {
		expect(() => parseKeyValues('"a" { "b" "c"')).toThrow("missing }");
		expect(() => parseKeyValues('"a" "b" }')).toThrow("unexpected }");
		expect(() => parseKeyValues('"a" "b')).toThrow("unterminated");
	});
});

describe("collectTaunts", () => {
	test("takes every item in the taunt slot, through nested prefabs, and no other", () => {
		expect(
			taunts()
				.map((taunt) => taunt.id)
				.sort((a, b) => a - b)
		).toEqual([167, 1117, 31_577, 31_632, 31_634]);
	});

	test("orders by class as the game lists them, then all-class, newest first", () => {
		expect(taunts().map((taunt) => [taunt.id, taunt.classId])).toEqual([
			[31_632, 1],
			[1117, 1],
			[31_634, 7],
			[31_577, 0],
			[167, 0],
		]);
	});

	test("uses the English name without the Taunt prefix, token case ignored", () => {
		const names = new Map(taunts().map((taunt) => [taunt.id, taunt.name]));
		expect(names.get(167)).toBe("The High Five!");
		expect(names.get(31_632)).toBe("Showrunner's Spirit");
	});

	test("stops on a taunt without an English name or with a partial class list", () => {
		const schema = parseKeyValues(ITEMS_GAME);
		expect(() => collectTaunts(schema, new Map())).toThrow("no English name");
		const two = parseKeyValues(
			'"items_game" { "items" { "5" { "item_slot" "taunt" "item_name" "#T" "used_by_classes" { "scout" "1" "spy" "1" } } } }'
		);
		expect(() => collectTaunts(two, new Map([["t", "Taunt: Two"]]))).toThrow(
			"unsupported class list"
		);
	});

	test("an item's own keys win over its prefabs", () => {
		const prefabs = kvBlock(
			kvBlock(parseKeyValues(ITEMS_GAME), "items_game"),
			"prefabs"
		);
		const item = resolvePrefabs(
			{ item_class: "own", prefab: "taunt" },
			prefabs
		);
		expect(item.item_class).toBe("own");
		expect(item.item_slot).toBe("taunt");
		expect(item.min_ilevel).toBe("1");
	});
});

describe("renderTauntData", () => {
	test("labels class taunts and marks only the newest release", () => {
		const labels = taunts().map((taunt) => tauntLabel(taunt, "2026/09/25"));
		expect(labels).toEqual([
			"NEW | Showrunner's Spirit [Scout]",
			"Battin' a Thousand [Scout]",
			"NEW | Sear You Later [Pyro]",
			'The "Critical" Fail',
			"The High Five!",
		]);
	});

	test("writes three tables of the same length and escapes quotes", () => {
		const text = renderTauntData(taunts());
		expect(text).toContain("\t31632, 1117, 31634, 31577, 167\n");
		expect(text).toContain("\t1, 1, 7, 0, 0\n");
		expect(text).toContain('\t"The \\"Critical\\" Fail",\n');
		expect(text).toContain("newest release (2026/09/25)");
	});
});

describe("committed taunt table", () => {
	const text = readFileSync(
		join(import.meta.dir, "..", "..", TAUNT_DATA_PATH),
		"utf8"
	);
	const table = (name: string) => {
		const body = text.split(`${name} =\n{\n`)[1]?.split("\n};")[0];
		if (body === undefined) {
			throw new Error(`table ${name} not found`);
		}
		return body;
	};
	const ids = table("int g_iTauntIds[]").split(",").map(Number);
	const classes = table("int g_iTauntClasses[]").split(",").map(Number);
	const names = table("char g_sTauntNames[][]").split(",\n");

	test("has one index, class and label per taunt, and no index twice", () => {
		expect(ids.length).toBeGreaterThanOrEqual(125);
		expect(classes).toHaveLength(ids.length);
		expect(names).toHaveLength(ids.length);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.every((id) => Number.isInteger(id) && id > 0)).toBe(true);
	});

	test("every class is a TFClassType or 0, and class labels match it", () => {
		const known = new Map<number, string>(
			TF_CLASSES.map((cls) => [cls.id, cls.label])
		);
		for (const [at, classId] of classes.entries()) {
			const label = known.get(classId);
			const name = names[at] ?? "";
			if (classId === 0) {
				expect(name.endsWith(']"')).toBe(false);
			} else {
				expect(label).toBeDefined();
				expect(name.endsWith(` [${label}]"`)).toBe(true);
			}
		}
	});

	test("holds the taunts added from October 2024 to September 2026", () => {
		for (const id of [
			31_465, 31_466, 31_467, 31_468, 31_491, 31_492, 31_493, 31_518, 31_519,
			31_520, 31_521, 31_545, 31_546, 31_547, 31_576, 31_577, 31_578, 31_602,
			31_603, 31_604, 31_605, 31_630, 31_631, 31_632, 31_633, 31_634,
		]) {
			expect(ids).toContain(id);
		}
	});
});
