// The website's copy of the weapon lists is made from the config files the
// servers read (#1706).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SUBTITLES } from "../../packages/contracts/src/balance/base/ma-subtitles";
import {
	BASES,
	banLines,
	baseFile,
	baseLines,
	basePath,
	byEpisode,
	plainName,
	plainNumber,
	readWeapons,
	subtitleFile,
	subtitleLines,
	subtitleMaps,
	subtitlePath,
} from "./balance-base";

for (const id of Object.keys(BASES) as (keyof typeof BASES)[]) {
	test(`${id}: run \`bun run balance:base\` when its config file changes`, () => {
		expect(readFileSync(basePath(id), "utf8")).toBe(baseFile(id));
	});
}

test("ma-subtitles: run `bun run balance:base` when a map's subtitles change", () => {
	for (const map of subtitleMaps()) {
		expect(readFileSync(subtitlePath(map), "utf8")).toBe(subtitleFile(map));
	}
	expect(Object.keys(SUBTITLES)).toEqual(subtitleMaps());
});

test("subtitles: no header, real line breaks, the maps in story order", () => {
	expect(
		subtitleLines(
			String.raw`"translation"
{
	"GAME_TEXT"		"MOD"
	"t_1_2"		"Level 1:\nSurvive"
}`
		)
	).toEqual({ t_1_2: "Level 1:\nSurvive" });
	expect(
		[
			"mvm_ma_ep10b_3_v3.cfg",
			"mvm_ma_ep10_3_v4.cfg",
			"mvm_ma_ep9_3_v4.cfg",
		].sort(byEpisode)
	).toEqual([
		"mvm_ma_ep9_3_v4.cfg",
		"mvm_ma_ep10_3_v4.cfg",
		"mvm_ma_ep10b_3_v3.cfg",
	]);
});

test("a Festive or Genuine copy has the stats of its weapon on Freak Fortress maps", () => {
	const text = readFileSync(
		join(import.meta.dir, "../../game/tf/addons/sourcemod/configs", BASES.ff2),
		"utf8"
	);
	const stats = new Map(
		readWeapons(text).map(({ attributes, key }) => [key, attributes])
	);
	for (const [weapon, copy] of [
		["221", "999"],
		["811", "832"],
		["812", "833"],
		["813", "834"],
	] as const) {
		expect(stats.get(weapon)?.length).toBeGreaterThan(0);
		expect(stats.get(copy)).toEqual(stats.get(weapon));
	}
});

/** The weapon and its copies, and what they share in the x10 and x1000 lists. */
const SHARED = [
	{
		attribute: "sapper damage penalty hidden",
		copies: ["736", "933", "1080", "1102"],
		lists: ["x10", "x1000", "x1000-pvp"],
		weapon: "735",
	},
	{
		attribute: "airblast vertical pushback scale",
		copies: ["208", "741", "15005", "15090", "15141", "30474"],
		lists: ["x1000", "x1000-mvm", "x1000-pvp"],
		weapon: "tf_weapon_flamethrower",
	},
	{
		attribute: "damage bonus",
		copies: ["190", "221", "660", "999", "30667"],
		lists: ["x10"],
		weapon: "tf_weapon_bat",
	},
	{
		attribute: "fire rate bonus",
		copies: ["221", "999"],
		lists: ["x10"],
		weapon: "tf_weapon_bat",
	},
] as const;

/** One attribute of every weapon in a list, by item id or weapon class. */
function valuesOf(list: keyof typeof BASES, attribute: string) {
	const configs = join(
		import.meta.dir,
		"../../game/tf/addons/sourcemod/configs"
	);
	const weapons = readWeapons(readFileSync(join(configs, BASES[list]), "utf8"));
	return new Map(
		weapons.map((row) => [row.key, new Map(row.attributes).get(attribute)])
	);
}

for (const { attribute, copies, lists, weapon } of SHARED) {
	test(`${weapon}: every copy has its "${attribute}" (#6809)`, () => {
		for (const list of lists) {
			const values = valuesOf(list, attribute);
			expect(values.get(weapon), list).toBeDefined();
			for (const copy of copies) {
				expect(values.get(copy), `${list} ${copy}`).toBe(values.get(weapon));
			}
		}
	});
}

test("skins with the same stats are one weapon, others keep their name", () => {
	const block = (key: string, name: string, value: string) =>
		`"${key}" //${name}\n{\n"damage bonus" "${value}"\n}`;
	expect(
		baseLines(
			`"list"\n{\n${[
				block("tf_weapon_bat", "Bat", "11"),
				block("190", "Strange Bat", "11"),
				block("660", "Festive Bat", ".5"),
			].join("\n")}\n}`
		)
	).toEqual([
		"Bat | tf_weapon_bat,190 | damage bonus=11",
		"Festive Bat | 660 | damage bonus=0.5",
	]);
});

test("the later block and the later line count, and names can come from another list", () => {
	expect(
		baseLines(
			`"list"\n{\n"1"\n{\n"damage bonus" "2"\n}\n"1" //Bottle\n{\n"damage bonus" "3"\n"Damage Bonus" "4"\n}\n"2"\n{\n}\n}`,
			new Map([["2", "Bat"]])
		)
	).toEqual(["Bottle | 1 | Damage Bonus=4", "Bat | 2"]);
});

test("names lose what makes a copy a copy, numbers read as the game does", () => {
	expect(plainName("Silver Botkiller Knife Mk.I")).toBe("Knife");
	expect(plainName("The Kukri")).toBe("Kukri");
	expect([plainNumber(""), plainNumber(".2"), plainNumber("1.50")]).toEqual([
		"0",
		"0.2",
		"1.5",
	]);
});

test("a ban list: every weapon once by its name, without stock and wearables", () => {
	const block = (key: string, name: string) =>
		`"${key}" //${name}\n{\n"damage bonus" "${key}"\n}`;
	expect(
		banLines(
			`"list"\n{\n${[
				block("200", "Strange Scattergun"),
				block("669", "Festive Scattergun"),
				block("46", "Bonk!"),
				block("1145", "Festive Bonk"),
				block("133", "Gunboats"),
				block("526", "Machina"),
			].join("\n")}\n}`
		)
	).toEqual(["Bonk! | 46,1145", "Machina | 526 | banned=1"]);
});
