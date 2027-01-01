// The MvM servers' x1000 weapon list (titantf/titan#1517): tf2x1000.sp can read it, it leaves no
// one-shot multiplier behind and keeps the ammo of the default list. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { capList, cut, damage, limits, weapons as rowsOf } from "./x1000-cap";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const TOKEN = /\/\/[^\n]*|"([^"]*)"|([{}])/gu;

/** The list's name and its weapons: id or class name to attributes. */
function parse(text: string) {
	const weapons = new Map<string, Map<string, string>>();
	const repeated: string[] = [];
	let name = "";
	let depth = 0;
	let key: string | null = null;
	let weapon = new Map<string, string>();
	for (const [, word, brace] of text.matchAll(TOKEN)) {
		if (brace === "{") {
			depth += 1;
			if (depth === 2 && key !== null) {
				if (weapons.has(key)) {
					repeated.push(key);
				}
				weapon = new Map();
				weapons.set(key, weapon);
			}
			key = null;
		} else if (brace === "}") {
			depth -= 1;
			key = null;
		} else if (word !== undefined) {
			if (depth === 0) {
				name = word;
			} else if (depth === 2 && key !== null) {
				weapon.set(key, word);
				key = null;
			} else {
				key = word;
			}
		}
	}
	return { depth, name, repeated, weapons };
}

const mvm = parse(read("tf/addons/sourcemod/configs/x1000.mvm.txt"));
const base = parse(read("tf/addons/sourcemod/configs/x1000.default.txt"));
const FACTOR = "damage bonus HIDDEN";
const MVM_LIST = /^tf2x1000_list\s+"?mvm/mu;
/** Not in the default list by id: they take the class entry there. */
const EXTRA = ["221", "999", "1184"];
/** Extra damage factors that made one hit kill anything in the default list, and the most they get. */
const LIMITS: [string, number][] = [
	["damage bonus while disguised", 2],
	["damage bonus vs burning", 2],
	["dmg bonus while half dead", 2],
	["sniper full charge damage bonus", 2],
	["stickybomb_charge_damage_increase", 6],
	["charge impact damage increased", 60],
];
/** An upgrade of a weapon at the station (group 0, 1 is the player): its attribute and one step. */
const UPGRADE =
	/"attribute"\s+"([^"]+)"[^}]*?"increment"\s+"([^"]+)"[^}]*?"ui_group"\s+"0"/gu;
/** The ammo of the Rocket Jumper: 2001 in steps of 0.5. Players load that without a wait. */
const MOST_BOXES = 4002;
const AMMO =
	/^(?:maxammo|hidden primary max ammo|clip size|reload time|faster reload)/iu;

describe("x1000.mvm.txt (#1517)", () => {
	test("tf2x1000.sp can read it", () => {
		expect(mvm.name).toBe("mvm"); // LoadFileIntoTrie wants the list's name first
		expect(mvm.depth).toBe(0);
		expect(mvm.repeated).toEqual([]);
		expect(mvm.weapons.size).toBeGreaterThan(400);
		for (const [weapon, attributes] of mvm.weapons) {
			for (const [attribute, value] of attributes) {
				const at = `${weapon} ${attribute}`;
				// ApplyItemStats has char attribValue[8]
				expect(value.length, at).toBeLessThanOrEqual(7);
				expect(value !== "" && Number.isFinite(Number(value)), at).toBe(true);
			}
		}
	});

	test("every weapon is one of the default list", () => {
		const extra = [...mvm.weapons.keys()].filter((w) => !base.weapons.has(w));
		expect(extra.sort()).toEqual([...EXTRA].sort());
	});

	test("the damage factor leaves room for the damage upgrade and has no one-shot", () => {
		for (const [weapon, attributes] of mvm.weapons) {
			expect(attributes.has("damage bonus"), weapon).toBe(false);
			expect(Number(attributes.get(FACTOR) ?? 1), weapon).toBeLessThanOrEqual(
				100
			);
			for (const [attribute, most] of LIMITS) {
				expect(
					Number(attributes.get(attribute) ?? 1),
					`${weapon} ${attribute}`
				).toBeLessThanOrEqual(most);
			}
		}
		for (const [weapon, attributes] of base.weapons) {
			if (attributes.has("damage bonus")) {
				expect(mvm.weapons.has(weapon), weapon).toBe(true);
			}
		}
	});

	test("every weapon is within the damage limits: `bun run x1000:cap` changes nothing", () => {
		const text = read("tf/addons/sourcemod/configs/x1000.mvm.txt");
		const { list, rows } = capList(text);
		expect(list).toBe(text);
		const byName = new Map(rowsOf().map((weapon) => [weapon.name, weapon]));
		expect([...byName.keys()].filter((name) => !rows.has(name))).toEqual([]);
		for (const [name, { after }] of rows) {
			const weapon = byName.get(name);
			expect(weapon && cut(weapon, after), name).toBe(1);
		}
		const { best, hit, second, splash } = limits();
		const number = (value: number) => value.toLocaleString("en-US");
		expect(best).toBe(2); // "twice that" at the top of the list
		expect(text).toContain(
			`on one robot ${number(second)} damage a second (${number(splash)} with splash) and ${number(hit)} a hit`
		);
	});

	test("the cap counts pellets, crits and charge", () => {
		const [gun] = rowsOf("Gun | 60 | 0.5 | crit=3 | 1");
		const [rifle] = rowsOf("Rifle | 50 | 1.5 | charge=3 crit=3 | 2");
		if (!(gun && rifle)) {
			throw new Error("no weapon");
		}
		const shot = damage(gun, new Map([["bullets per shot bonus", "10"]]));
		expect(shot.hit).toBe(600);
		expect(shot.second).toBe(1200);
		expect(shot.bestSecond).toBe(3600);
		expect(damage(rifle, new Map([[FACTOR, "2"]])).bestHit).toBe(900);
		const most = { best: 2, hit: 3000, second: 1500, splash: 1000 };
		expect(cut(gun, shot, most)).toBeCloseTo(3000 / 3600);
	});

	test("ammo, clips and reload stay those of the default list", () => {
		const ammo = (attributes: Map<string, string>) =>
			[...attributes].filter(([attribute]) => AMMO.test(attribute)).sort();
		for (const [weapon, attributes] of mvm.weapons) {
			const old = base.weapons.get(weapon);
			if (old) {
				expect(ammo(attributes), weapon).toEqual(ammo(old));
			}
		}
	});

	test("the normal Sapper works like the default list's (#6810)", () => {
		// The default list on a server can be an older one: this list says it too.
		const name = "sapper damage penalty hidden";
		expect(mvm.weapons.get("736")?.get(name)).toBe(
			base.weapons.get("735")?.get(name) ?? "missing"
		);
	});

	test("no value makes the upgrade station draw thousands of boxes (#2073)", () => {
		// A player's game draws one box for each step between nothing and the value, also far over the
		// upgrade's cap. Bonk! at -61999 was 413,000 boxes, and the game stopped as the station's list came.
		const station = [
			...read("custom/mvm/scripts/titan_upgrades/extended.txt").matchAll(
				UPGRADE
			),
		].map(([, name = "", step]) => [name.toLowerCase(), Number(step)] as const);
		expect(station.length).toBeGreaterThan(50);
		const tooMany: string[] = [];
		for (const [weapon, attributes] of new Map([
			...base.weapons,
			...mvm.weapons,
		])) {
			for (const [attribute, value] of attributes) {
				for (const [name, step] of station) {
					const boxes = Math.abs(Number(value) / step);
					if (name === attribute.toLowerCase() && boxes > MOST_BOXES) {
						tooMany.push(`${weapon} ${attribute} ${value}: ${boxes}`);
					}
				}
			}
		}
		expect(tooMany).toEqual([]);
	});

	test("the MvM servers install and select it, no other mode does", () => {
		expect(read("server/setup.sh")).toContain(
			'tf2_install "$G/tf/addons/sourcemod/configs/x1000.mvm.txt" "$SM/configs/"'
		);
		expect(read("custom/mvm/map-cfg/unload_gamemodes.cfg")).toContain(
			"\ntf2x1000_list mvm\n"
		);
		for (const config of ["load_base.cfg", "unload_gamemodes.cfg"]) {
			expect(read(`custom/hub/map-cfg/${config}`)).not.toMatch(MVM_LIST);
		}
	});
});
