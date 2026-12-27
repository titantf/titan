// What the MvM guide and auto-upgrade say about an upgrade is what TF2 does with
// it. The facts are from TF2's own code (ValveSoftware/source-sdk-2013).
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MVM_UPGRADE_MORE } from "../../packages/contracts/src/mvm-upgrade-extended";
import { MVM_UPGRADE_NAMES } from "../../packages/contracts/src/mvm-upgrade-names";
import { MVM_CLASSES } from "../../packages/contracts/src/mvm-upgrade-order";
import {
	MVM_UPGRADE_NEVER,
	MVM_UPGRADE_PLANS,
} from "../../packages/contracts/src/mvm-upgrade-plans";

const ROOT = join(import.meta.dir, "..", "..");
const read = (...path: string[]) => readFileSync(join(ROOT, ...path), "utf8");
const LEFT_OUT = /^\/\/ {3}(\S.*?) {2,}nothing in TF2 reads it$/gm;
const LEVELS = / \([^)]*\)$/u;
/** The weapon in front, where a Demoman's order names one. */
const WEAPON = /^(?:stickybomb|grenade launcher) (?=reload|firing)/u;

const EXTENDED = read("game/custom/mvm/scripts/titan_upgrades/extended.txt");

/**
 * Upgrades TF2 sells and takes the cash for, but that change nothing.
 * `spunup_push_force_immunity` is a percentage, and
 * CTFPlayerShared::IsImmuneToPushback starts from 0: 0 times anything is 0.
 */
const DEAD = [
	"spunup_push_force_immunity",
	...[...EXTENDED.matchAll(LEFT_OUT)].map((match) => match[1] ?? ""),
];

/** Words a row of the guide has to have, for upgrades with a condition. */
const CONDITIONS: readonly (readonly [name: string, words: string])[] = [
	["area healing", "taunt"],
	["banner damage", "your own guns"],
	["firing speed at low health", "90%"],
	["firing speed while rocket jumping", "20% smaller"],
	["health restored on kill", "a quarter of your full health"],
	["kills refill the meter", "melee"],
	["no flinching while aiming", "fully charged"],
	["resistance while spun up", "half health"],
];

/** The cells of every table row: name, buy, late, never, why. */
const rows = read("apps/fumadocs/content/docs/servers/mvm-upgrades.mdx")
	.split("\n")
	.filter((line) => line.startsWith("| "))
	.map((line) =>
		line
			.split("|")
			.slice(1, -1)
			.map((cell) => cell.trim())
	);
const rowsOf = (name: string) =>
	rows.filter(
		(cells) =>
			cells.length === 5 && cells[0]?.toLowerCase() === name.toLowerCase()
	);
const attributeOf = (step: string) =>
	step.slice(step.indexOf(" ") + 1).toLowerCase();

describe("MvM upgrades do what we say", () => {
	test("auto-upgrade never buys an upgrade that does nothing", () => {
		expect(DEAD).toContain("preserve ubercharge");
		for (const { id, label } of MVM_CLASSES) {
			const bought = [
				...MVM_UPGRADE_PLANS[id],
				...(MVM_UPGRADE_MORE[id] ?? []),
			].filter((step) => DEAD.includes(attributeOf(step)));
			expect([label, bought] as unknown).toEqual([label, []]);
		}
		const never = Object.values(MVM_UPGRADE_NEVER).flat().map(attributeOf);
		expect(DEAD.filter((attribute) => !never.includes(attribute))).toEqual([]);
	});

	test("the guide says so too", () => {
		const names = new Map<string, string>(MVM_UPGRADE_NAMES);
		for (const attribute of DEAD) {
			const found = rowsOf(names.get(attribute) ?? "");
			expect(found.length, attribute).toBeGreaterThan(0);
			for (const [, buy, late, never, why] of found) {
				expect([attribute, buy, late]).toEqual([attribute, "—", "—"]);
				expect(never, attribute).not.toBe("—");
				expect(why, attribute).toContain("Does nothing");
			}
		}
	});

	test("the guide names the condition of an upgrade that has one", () => {
		for (const [name, words] of CONDITIONS) {
			const found = rowsOf(name);
			expect(found.length, name).toBe(2);
			for (const cells of found) {
				expect(cells[4]?.toLowerCase(), name).toContain(words);
			}
		}
	});

	// The extended station sells it for one weapon, Machine Attacks for the player.
	test("extended ranged resistance is only for the weapon in hand", () => {
		expect(rowsOf("ranged resistance").at(-1)?.[4]).toContain("in your hand");
	});

	test("every upgrade in a class's first order is one it buys", () => {
		for (const { label } of MVM_CLASSES) {
			const order = rows.find(
				(cells) => cells.length === 2 && cells[0] === label
			)?.[1];
			const named = (order ?? "")
				.split(", ")
				.map((name) => name.replace(LEVELS, "").replace(WEAPON, ""));
			expect(named.length, label).toBeGreaterThan(8);
			const wrong = named.filter(
				(name) =>
					!rowsOf(name).some(
						([, buy]) => buy === "Everyone" || buy?.includes(label)
					)
			);
			expect([label, wrong] as unknown).toEqual([label, []]);
		}
	});
});

test("!upgrades never shows a step of +0", () => {
	const menu = read(
		"game/tf/addons/sourcemod/scripting/titan-mvm/upgrade-menu-list.sp"
	);
	const at = menu.indexOf("void UpgradeMenu_FormatStep(");
	expect(at).toBeGreaterThan(-1);
	expect(menu.slice(at)).toContain('strcopy(text, size, "full");');
});
