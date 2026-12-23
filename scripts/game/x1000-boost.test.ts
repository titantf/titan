// A weapon picked up from a robot, a giant or a Legend gets the x1000 stats (titantf/titan#1601):
// tf2x1000.sp boosts it once, titan-robotweapons and titan-legends ask for it. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const SCRIPTING = "tf/addons/sourcemod/scripting";
const CONFIGS = "tf/addons/sourcemod/configs";

const plugin = read("server/plugins/tf2x1000.sp");
const pure = read("server/plugins/tf2x1000/boost-pure.sp");
const WORD = /"([^"]*)"/gu;
const STAT_ROW = /^\t\{ [\d.]+, [\d.]+, [01]\.0 \},?/gmu;

/** From `start` to the first line that is only `end`. */
function block(text: string, start: string, end: string) {
	const from = text.indexOf(start);
	expect(from, start).toBeGreaterThan(-1);
	return text.slice(from, text.indexOf(`\n${end}\n`, from));
}

/** The strings of a table in boost-pure.sp. */
const table = (name: string) =>
	[...block(pure, `static const char ${name}[][] =`, "};").matchAll(WORD)].map(
		(m) => m[1] ?? ""
	);

describe("x1000 stats for a picked-up weapon (#1601)", () => {
	test("every stat of the tables is spelled as in the lists, and is in one table", () => {
		const listed = new Set(
			["x1000.mvm.txt", "x1000.default.txt"].flatMap((file) =>
				[...read(`${CONFIGS}/${file}`).matchAll(WORD)].map((m) => m[1] ?? "")
			)
		);
		const stats = [
			"BOOST_LOW_FACTORS",
			"BOOST_HIGH_FACTORS",
			"BOOST_LOW_NUMBERS",
			"BOOST_HIGH_NUMBERS",
		].flatMap(table);
		expect(stats.length).toBeGreaterThan(80);
		expect(new Set(stats).size).toBe(stats.length);
		for (const stat of [...stats, ...table("BOOST_PARTS")]) {
			expect(listed.has(stat), stat).toBe(true);
		}
	});

	test("every weapon class has its damage, a longer name before its shorter one", () => {
		const weapons = table("BOOST_WEAPONS");
		const rows = block(pure, "static const float BOOST_WEAPON_STATS", "};");
		expect(rows.match(STAT_ROW)?.length).toBe(weapons.length);
		for (const [i, weapon] of weapons.entries()) {
			const hidden = weapons.slice(i + 1).filter((w) => w.startsWith(weapon));
			expect(hidden, weapon).toEqual([]);
		}
	});

	test("robots get nothing, and a weapon is boosted once", () => {
		const native = block(plugin, "public any Native_BoostWeapon(", "}");
		expect(native).toContain("!cvarEnabled.BoolValue");
		expect(native).toContain("!IsValidClient(client)");
		expect(native).toContain("IsBoosted(weapon)");
		expect(block(plugin, "bool IsValidClient(int client)", "}")).toContain(
			"!IsFakeClient(client)"
		);
		// a resupply would put the list's values over the weapon's own and its upgrades
		expect(block(plugin, "void ApplyAllItemStats(int client)", "}")).toContain(
			"!IsBoosted(weapon)"
		);
		expect(block(plugin, "public Action Timer_FixClips(", "}")).toContain(
			"!IsBoosted(weapon)"
		);
	});

	test("the boost is complete when the native returns, and its log line names no player", () => {
		const boost = block(
			plugin,
			"bool BoostWeapon(int client, int weapon)",
			"}"
		);
		expect(boost).not.toContain("CreateTimer");
		expect(boost).not.toContain("RequestFrame");
		expect(boost).toContain(
			'LogMessage("x1000 boost: %s item %d, map %s, damage x%.2f to x%.2f", classname, itemDefinitionIndex, map, before, after);'
		);
	});

	test("both plugins ask for it after the weapon has its stats, before its ammo", () => {
		for (const file of [
			"titan-robotweapons/hold.sp",
			"titan-legends/weapon-hold.sp",
		]) {
			const text = read(`${SCRIPTING}/${file}`);
			const at = text.indexOf("TitanX1000_Boost(client, item);");
			expect(at, file).toBeGreaterThan(-1);
			const before = text.slice(0, at);
			const equip = before.lastIndexOf("EquipPlayerWeapon(client, item);");
			expect(equip, file).toBeGreaterThan(
				before.lastIndexOf("TF2Attrib_SetByDefIndex(item,")
			);
			expect(before.slice(equip), file).not.toContain("GivePlayerAmmo");
			expect(text.slice(at), file).toContain("GivePlayerAmmo(client, 999");
		}
	});

	test("neither plugin needs tf2x1000: Machine Attacks and Idle unload it", () => {
		for (const file of ["titan-robotweapons.sp", "titan-legends.sp"]) {
			const text = read(`${SCRIPTING}/${file}`);
			const before = text.slice(0, text.indexOf("#include <titan/x1000>"));
			expect(before.lastIndexOf("#undef REQUIRE_PLUGIN"), file).toBeGreaterThan(
				before.lastIndexOf("#define REQUIRE_PLUGIN")
			);
		}
	});
});
