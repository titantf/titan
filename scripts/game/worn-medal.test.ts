// The worn level medal (#204, titan-cosmetics/medal.sp and medal_data.sp):
// source pins. Every tier has its own TF2 medal, and it comes off whenever it
// would give a player away or outlive them. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MEDAL_ITEMS } from "../../packages/contracts/src/medal-items";
import {
	WORN_MEDAL_SLOT_KEY,
	WORN_MEDAL_SLOT_LABEL,
} from "../../packages/contracts/src/worn-medals";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** Hiding takes the medal off; showing again puts it back later. */
const HIDDEN_RE =
	/if \(Titan_HidesCondition\(condition\)\)\s*\{[^}]*Medal_Remove\(client\);/u;
const SHOWN_RE =
	/else if \(Titan_HidesCondition\(condition\)\)\s*\{[^}]*Medal_Later\(client\);/u;

/** Body of a SourcePawn function: from its signature to the next top "}". */
const body = (src: string, signature: string) => {
	const start = src.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	const end = src.indexOf("\n}\n", start);
	expect(end).toBeGreaterThan(start);
	return src.slice(start, end);
};

/** The rows of a table in medal_data.sp. */
const table = (name: string): number[][] => {
	const data = read("titan-cosmetics/medal_data.sp");
	const start = data.indexOf(`int ${name}[`);
	expect(start).toBeGreaterThan(-1);
	const rows = data.slice(start, data.indexOf("\n};", start));
	return [...rows.matchAll(/^\t(?<ids>[\d, ]+),$/gmu)].map((row) =>
		(row.groups?.ids ?? "").split(", ").map(Number)
	);
};

describe("worn level medal", () => {
	const medal = read("titan-cosmetics/medal.sp");
	const main = read("titan-cosmetics.sp");

	test("each level tier has a TF2 medal of its own", () => {
		const career = table("g_iCareerMedal");
		const prestige = table("g_iPrestigeMedal");
		const tiers = [
			...career.flatMap((row, step) =>
				row.map((_, grade) => `career-${grade}-${step + 1}`)
			),
			...prestige.flatMap((row, metal) =>
				row.map((_, star) => `prestige-${metal}-${star + 1}`)
			),
		];
		expect(tiers.sort()).toEqual(
			MEDAL_ITEMS.map((m) => m.id)
				.filter((id) => id.startsWith("career-") || id.startsWith("prestige-"))
				.sort()
		);
		const ids = [...career, ...prestige].flat();
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids.every((id) => Number.isInteger(id) && id > 0)).toBe(true);
	});

	test("the in-game loadout has the slot, without a Random row", () => {
		const slots = read("titan-items/slots.sp");
		expect(slots).toContain(`"${WORN_MEDAL_SLOT_KEY}" //`);
		expect(slots).toContain(
			`"${WORN_MEDAL_SLOT_KEY}|${WORN_MEDAL_SLOT_LABEL}|Medal"`
		);
		expect(read("titan-items/backpack.sp")).toContain(
			"else if (LoadoutFind_CanBeRandom(g_Menu[client].region))"
		);
		const pure = read("titan-items/loadout-find-pure.sp");
		expect(body(pure, "stock bool LoadoutFind_CanBeRandom(")).toContain(
			`!StrEqual(family, "${WORN_MEDAL_SLOT_KEY}")`
		);
		expect(body(medal, "static int Medal_Chosen(")).toContain(
			`"loadout.slots.${WORN_MEDAL_SLOT_KEY}.function"`
		);
	});

	test("a hidden player gets none, and loses the one they wear", () => {
		expect(body(medal, "static void Medal_Update(")).toContain(
			"Titan_IsHidden(client)"
		);
		expect(body(main, "public void TF2_OnConditionAdded(")).toMatch(HIDDEN_RE);
		expect(body(main, "public void TF2_OnConditionRemoved(")).toMatch(SHOWN_RE);
	});

	test("it goes on death, team change, disconnect and unload", () => {
		const init = body(medal, "void Medal_Init()");
		expect(init).toContain('HookEvent("player_death", Event_MedalGone)');
		expect(init).toContain('HookEvent("player_team", Event_MedalGone)');
		for (const signature of [
			"public void OnClientDisconnect(",
			"public void OnPluginEnd(",
		]) {
			expect(body(main, signature)).toContain("Medal_Remove(client);");
		}
	});

	test("it also takes the place of a medal of the TF2 loadout, which comes later", () => {
		expect(body(main, "public void TitanTf2Loadout_OnGiven(")).toContain(
			"Medal_Later(client);"
		);
	});

	test("one wearable, through the shared item code that counts entities", () => {
		expect(medal.split("SkinApply_GiveItem(client").length).toBe(2);
		expect(medal).not.toContain("CreateEntityByName");
		expect(body(medal, "public Action Medal_Transmit(")).toContain(
			"g_bHideEffects[viewer]"
		);
	});
});
