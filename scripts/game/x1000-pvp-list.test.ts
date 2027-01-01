// The weapon list of the normal x1000 maps (titantf/titan#1924, #2072, #2080): tf2x1000.sp can read it, reskins act like
// the weapon they copy, and no other mode or server gets it. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { readWeapons } from "./balance-base";
import { damage, weapons as rowsOf } from "./x1000-cap";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const list = (name: string) =>
	read(`tf/addons/sourcemod/configs/x1000.${name}.txt`);
const byKey = (source: string) =>
	new Map(
		readWeapons(source).map(({ attributes, key }) => [key, new Map(attributes)])
	);

const text = list("pvp");
const pvp = byKey(text);
const base = byKey(list("default"));

/** Every class can carry these: the Shovel's damage and speed, and no fall damage. */
const ALL_CLASS = [
	"264",
	"423",
	"474",
	"880",
	"939",
	"954",
	"1013",
	"1071",
	"1123",
	"1127",
	"30758",
];
/** What a copy may have on top: how it looks. */
const LOOKS = "attach particle effect static";
/** The weapon and the item ids that copy it. */
const COPIES: readonly (readonly [string, readonly string[]])[] = [
	["tf_weapon_bat", ["190", "660", "221", "999", "572", "30667"]],
	["tf_weapon_bonesaw", ["198", "1143"]],
	["tf_weapon_bottle", ["191", "609"]],
	["tf_weapon_fireaxe", ["192", "739"]],
	["tf_weapon_fists", ["195", "587"]],
	["tf_weapon_flamethrower", ["208", "15005", "30474"]],
	["tf_weapon_invis", ["212", "297", "947"]],
	["tf_weapon_knife", ["194", "638", "727"]],
	["tf_weapon_minigun", ["202", "15004"]],
	["tf_weapon_pistol", ["160", "209", "294", "15013", "30666"]],
	["tf_weapon_revolver", ["161", "210"]],
	["tf_weapon_wrench", ["169", "197"]],
	["38", ["457", "1000"]],
	["56", ["1005", "1092"]],
	["132", ["266", "482", "1082"]],
	["140", ["1086", "30668"]],
	["141", ["1004"]],
	["225", ["574"]],
	["239", ["1084", "1100"]],
	["305", ["1079"]],
	["325", ["452"]],
	["405", ["608"]],
	["526", ["30665"]],
	["735", ["736", "933", "1080", "1102"]],
	["812", ["833"]],
];
/** Changed for what the kills or the calculation said, and the most damage a second they do now. */
const CHANGED: readonly (readonly [string, number])[] = [
	["38", 1000],
	["41", 1000],
	["132", 1000],
	["406", 1000],
	["424", 1000],
	["449", 1000],
	["751", 1000],
	["1150", 2500],
	["tf_weapon_fists", 1000],
	["tf_weapon_knife", 1600],
	["tf_weapon_shovel", 1000],
	["tf_weapon_smg", 1000],
];
/** Too few kills and no one-hit kill: these keep the values of the default list (#2072). */
const AS_BEFORE = [
	"9",
	"220",
	"425",
	"448",
	"741",
	"1141",
	"tf_weapon_bat",
] as const;
const COMMENT = /\/\/.*$/gmu;
const LIST_NAME = /^"pvp"$/mu;
/** A value with its tab before it, at the end of its line. */
const VALUE = /"\t"([^"]*)"$/gmu;
const SETTING = /^(tf2x1000_(?:list|basehealth))\s+"?([^"\n]*)"?$/gmu;

/** Every map config of a server that sets the list or the extra health. */
function settings(server: string): string[] {
	const folder = join(GAME, "custom", server);
	return readdirSync(folder, { encoding: "utf8", recursive: true })
		.filter((file) => file.endsWith(".cfg"))
		.flatMap((file) =>
			[...read(join("custom", server, file)).matchAll(SETTING)].map(
				([, name, value]) => `${basename(file)} ${name}=${value}`
			)
		)
		.sort();
}

describe("the weapon list of the normal x1000 maps", () => {
	test("tf2x1000 can read it", () => {
		// The first key must be the list's name, or the plugin calls it corrupt.
		expect(text).toMatch(LIST_NAME);
		const code = text.replaceAll(COMMENT, "");
		expect(code.split("{").length).toBe(code.split("}").length);
		expect(code.split("{").length - 2).toBe(pvp.size);
		for (const [weapon, attributes] of pvp) {
			expect(attributes.size, weapon).toBeLessThanOrEqual(16);
		}
		// The plugin reads a value into char[8].
		for (const [, value = ""] of code.matchAll(VALUE)) {
			expect(value.length, value).toBeLessThanOrEqual(7);
			expect(Number.isFinite(Number(value)), value).toBe(true);
		}
	});

	test("it has every weapon of the default list", () => {
		expect([...base.keys()].filter((weapon) => !pvp.has(weapon))).toEqual([]);
	});

	test("the melee of every class stops fall damage and hits like the Shovel", () => {
		const shovel = pvp.get("tf_weapon_shovel");
		for (const weapon of ALL_CLASS) {
			const attributes = pvp.get(weapon);
			expect(attributes?.get("cancel falling damage"), weapon).toBe("1");
			for (const name of ["damage bonus", "fire rate bonus"]) {
				expect(attributes?.get(name), weapon).toBe(shovel?.get(name) ?? "");
			}
		}
	});

	test("a weapon that was not too strong has its old values", () => {
		for (const weapon of AS_BEFORE) {
			expect([...(pvp.get(weapon) ?? [])], weapon).toEqual([
				...(base.get(weapon) ?? [["missing", weapon]]),
			]);
		}
	});

	test("a reskin acts like the weapon it copies", () => {
		const stats = (weapon: string) =>
			[...(pvp.get(weapon) ?? [["missing", weapon]])]
				.filter(([name]) => name !== LOOKS)
				.map((row) => row.join("="))
				.sort();
		for (const [weapon, copies] of COPIES) {
			for (const copy of copies) {
				expect(stats(copy), `${copy} copies ${weapon}`).toEqual(stats(weapon));
			}
		}
	});

	test("the Bazaar Bargain is a Sniper Rifle too (#6374)", () => {
		// Its class is tf_weapon_sniperrifle_decap: the stock rifle's entry does not reach it.
		for (const weapons of [pvp, base]) {
			expect([...(weapons.get("402") ?? [])]).toEqual([
				...(weapons.get("tf_weapon_sniperrifle") ?? [["missing", "402"]]),
			]);
		}
	});

	test("the weapons that beat everything else are held back", () => {
		const rows = rowsOf();
		for (const [weapon, most] of CHANGED) {
			const row = rows.find(({ ids }) => ids.includes(weapon));
			const attributes = pvp.get(weapon);
			if (!(row && attributes)) {
				throw new Error(`no weapon ${weapon}`);
			}
			const { bestSecond } = damage(row, attributes);
			expect(bestSecond, weapon).toBeLessThanOrEqual(most);
			expect(bestSecond, weapon).toBeGreaterThan(200);
		}
	});

	test("the Force-A-Nature throws a hit player less far and is the same gun", () => {
		for (const weapon of ["45", "1078"]) {
			expect(Object.fromEntries(pvp.get(weapon) ?? []), weapon).toEqual({
				...Object.fromEntries(base.get(weapon) ?? []),
				"apply look velocity on damage": "500",
				"apply z velocity on damage": "500",
			});
		}
	});

	test("only the normal x1000 maps play it, and nobody has the extra health", () => {
		expect(settings("hub")).toEqual([
			"load_base.cfg tf2x1000_list=pvp",
			"unload_gamemodes.cfg tf2x1000_basehealth=0",
			"unload_gamemodes.cfg tf2x1000_list=",
		]);
		expect(settings("mvm")).toEqual(["unload_gamemodes.cfg tf2x1000_list=mvm"]);
		expect(read("server/plugins/tf2x1000.sp")).toContain(
			'CreateConVar("tf2x1000_basehealth", "0"'
		);
		expect(read("server/setup.sh")).toContain(
			'tf2_install "$G/tf/addons/sourcemod/configs/x1000.pvp.txt" "$SM/configs/"'
		);
	});
});
