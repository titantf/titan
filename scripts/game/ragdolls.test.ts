// Death Ragdolls (game/tf/addons/sourcemod/scripting/titan-cosmetics/
// ragdolls.sp, issue #1485): the plugin knows every look of the shop items, in
// the order of the enum it hands to include/titan/common/ragdoll.inc; the dead
// player's own look goes before the killer's; a statue skin and Midas Touch
// keep their gold. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_LOOKS,
	DEATH_RAGDOLL_SLOT_KEY,
	DEATH_RAGDOLL_SLOT_LABEL,
	KILL_RAGDOLL_SLOT_KEY,
	KILL_RAGDOLL_SLOT_LABEL,
} from "../../packages/contracts/src/death-ragdolls";

const LOOKS = /s_RagdollLooks\[\]\[\] =\s*\{([^}]*)\}/u;
const ENUM = /enum TitanRagdoll\s*\{([^}]*)\}/u;
const QUOTED = /"(\w+)"/gu;
const ENUM_NAME = /TitanRagdoll_(\w+)/gu;

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (...path: string[]): string =>
	readFileSync(join(SCRIPTING, ...path), "utf8");
const RAGDOLLS = read("titan-cosmetics", "ragdolls.sp");
const names = (text: string, list: RegExp, name: RegExp): string[] =>
	[...(list.exec(text)?.[1] ?? "").matchAll(name)].map((m) => m[1] ?? "");

/** The text of a function, up to the brace that closes it at column 0. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	const end = source.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`missing ${signature}`);
	}
	return source.slice(start, end);
}

describe("death ragdolls (#1485)", () => {
	test("the plugin knows every look, in the enum's order", () => {
		const looks = names(RAGDOLLS, LOOKS, QUOTED);
		expect(looks).toEqual(
			names(read("include", "titan", "common", "ragdoll.inc"), ENUM, ENUM_NAME)
		);
		expect([...looks, "Random"].sort()).toEqual(
			Object.keys(DEATH_RAGDOLL_LOOKS).sort()
		);
	});

	test("own look first; statues and Midas Touch keep their gold", () => {
		const death = body(RAGDOLLS, "void Ragdolls_OnDeath(");
		const statue = death.indexOf("SkinApply_LeavesStatue(victim)");
		const own = death.indexOf("Ragdolls_Look(victim, RAGDOLL_OWN)");
		const kills = death.indexOf("Ragdolls_Look(attacker, RAGDOLL_KILLS)");
		expect(statue).toBeGreaterThan(0);
		expect(own).toBeGreaterThan(statue);
		expect(kills).toBeGreaterThan(own);
		expect(death).toContain("!Ragdolls_Midas(attacker)");
		expect(
			body(read("titan-cheats", "personal.sp"), "public void Event_CheatDeath(")
		).toContain(`loadout.slots.${DEATH_RAGDOLL_SLOT_KEY}.function`);
	});

	test("a fake death styles the fake body and never the Spy", () => {
		const damage = body(RAGDOLLS, "public void Ragdolls_OnTakeDamagePost(");
		expect(damage).toContain("Ragdolls_FeignBody(victim)");
		expect(damage).toContain("!s_bFeign[victim] && pieces");
		expect(body(RAGDOLLS, "public void Frame_Ragdoll(")).toContain(
			"!s_bFeign[victim]"
		);
	});

	test("both slots are in the loadout menu", () => {
		const slots = read("titan-items", "slots.sp");
		for (const [key, label] of [
			[DEATH_RAGDOLL_SLOT_KEY, DEATH_RAGDOLL_SLOT_LABEL],
			[KILL_RAGDOLL_SLOT_KEY, KILL_RAGDOLL_SLOT_LABEL],
		]) {
			expect(slots).toContain(`"${key}|${label}|${DEATH_RAGDOLL_ITEM_TYPE}"`);
			expect(RAGDOLLS).toContain(`"${key}"`);
		}
	});
});
