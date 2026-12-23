// The MvM servers' x1000 weapon list (titantf/titan#1517): tf2x1000.sp can read it, it leaves no
// one-shot multiplier behind and keeps the ammo of the default list. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
/** Not in the default list by id: they take the class entry there. */
const EXTRA = ["221", "402", "999", "1184"];
/** Extra damage factors that made one hit kill anything in the default list, and the most they get. */
const LIMITS: [string, number][] = [
	["damage bonus while disguised", 2],
	["damage bonus vs burning", 2],
	["dmg bonus while half dead", 2],
	["sniper full charge damage bonus", 2],
	["stickybomb_charge_damage_increase", 6],
	["charge impact damage increased", 60],
];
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

	test("the MvM servers install and select it, no other mode does", () => {
		expect(read("server/setup.sh")).toContain(
			'tf2_install "$G/tf/addons/sourcemod/configs/x1000.mvm.txt" "$SM/configs/"'
		);
		expect(read("custom/mvm/map-cfg/unload_gamemodes.cfg")).toContain(
			"\ntf2x1000_list mvm\n"
		);
		expect(read("custom/hub/map-cfg/unload_gamemodes.cfg")).not.toContain(
			"tf2x1000_list"
		);
	});
});
