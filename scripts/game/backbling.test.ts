// Backblings (#332) in the game: the models of titan-effects are those of the
// shop, they sit on the back of every class, and they never give away a player
// who is hidden. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	BACKBLING_BACK,
	BACKBLING_ITEM_TYPE,
	BACKBLING_SLOT_ID,
	BACKBLINGS,
} from "../../packages/contracts/src/backblings";
import {
	LOADOUT_SLOTS,
	loadoutSlotKeyOf,
} from "../../packages/game-contract/src/domains/items-slots";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const ROW = /^\t\{ "([^"]+)", "([^"]+)", ([^}]+) \},?$/gm;
const CLASS_ROW = /^\t(-?\d+\.\d),? +\/\/ (.+)$/gm;
const HIDDEN_TEXT = /_TEXT "([^"]+)"/g;
const NAME_LENGTH = /BACKBLING_NAME_LEN (\d+)/;
const SLUG_LENGTH = 24;
const MODEL_LENGTH = 64;

/** One function of a plugin file, from its signature to its closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(signature);
	expect([signature, start > -1]).toEqual([signature, true]);
	return source.slice(start, source.indexOf("\n}\n", start));
};

const own = read("titan-effects/backbling.sp");
const main = read("titan-effects.sp");

describe("the backblings in the plugin", () => {
	const rows = [...own.matchAll(ROW)];

	test("are those of the shop", () => {
		expect(rows.map(([, slug, model]) => ({ model, slug }))).toEqual(
			BACKBLINGS.map(({ model, slug }) => ({ model, slug }))
		);
	});

	// What the site shows in 3D (#2021) is what a player gets.
	test("sit where the site shows them", () => {
		const inGame = rows.map(([, slug, , place]) => [
			slug,
			...(place ?? "").split(", ").map(Number),
		]);
		expect(inGame).toEqual(
			BACKBLINGS.map(({ place: { pitch, scale, x, y, yaw, z }, slug }) => [
				slug,
				scale,
				pitch,
				yaw,
				x,
				y,
				z,
			])
		);
	});

	test("sit as deep on each class as on the site", () => {
		const depths = [...own.matchAll(CLASS_ROW)]
			.map(([, depth, name]) => [name?.toLowerCase(), Number(depth)])
			.filter(([name]) => name !== "none");
		expect(Object.fromEntries(depths)).toEqual(BACKBLING_BACK);
	});

	test("fit the plugin's buffers", () => {
		expect(own).toContain(`char slug[${SLUG_LENGTH}];`);
		expect(own).toContain(`char model[${MODEL_LENGTH}];`);
		for (const { model, slug } of BACKBLINGS) {
			expect(slug.length).toBeLessThan(SLUG_LENGTH);
			expect(model.length).toBeLessThan(MODEL_LENGTH);
		}
	});

	test("have the back of all nine classes, in the order of TFClassType", () => {
		expect([...own.matchAll(CLASS_ROW)].map((match) => match[2])).toEqual([
			"none",
			"Scout",
			"Sniper",
			"Soldier",
			"Demoman",
			"Medic",
			"Heavy",
			"Pyro",
			"Spy",
			"Engineer",
		]);
	});

	test("come from a loadout slot of their own", () => {
		expect(loadoutSlotKeyOf(BACKBLING_SLOT_ID)).toBe("backbling");
		expect(LOADOUT_SLOTS.backbling?.category).toBe(BACKBLING_ITEM_TYPE);
		const load = body(read("titan-effects/cache.sp"), "void Cache_Load(");
		expect(load).toContain('Cache_SlotString(client, "backbling", "function"');
	});
});

describe("a backbling on a player", () => {
	test("sits where the supply run's briefcase does", () => {
		expect(own).toContain('#define BACKBLING_ATTACHMENT "flag"');
		expect(read("titan-missions/sidequest-supply.sp")).toContain('? "flag"');
		expect(body(own, "static bool Backbling_Put(")).toContain(
			"Titan_SetParent(client, prop, BACKBLING_ATTACHMENT);"
		);
	});

	test("goes at once when they cloak, disguise, die or leave", () => {
		const added = body(main, "public void TF2_OnConditionAdded(");
		const hides = added.indexOf("Titan_HidesCondition(condition)");
		expect(hides).toBeGreaterThan(-1);
		expect(added.indexOf("Backbling_Remove(client);")).toBeGreaterThan(hides);
		for (const place of [
			body(own, "public void Event_BackblingDeath("),
			body(main, "public void OnClientDisconnect("),
			body(main, "public void OnPluginEnd("),
		]) {
			expect(place).toContain("Backbling_Remove(client);");
		}
	});

	test("does not come back while they are hidden", () => {
		const shows = body(own, "static bool Backbling_Shows(");
		expect(shows).toContain("!Titan_IsHidden(client)");
		expect(shows).toContain("IsPlayerAlive(client)");
		const check = body(own, "static void Backbling_Check(");
		expect(check.indexOf("!Backbling_Shows(client)")).toBeLessThan(
			check.indexOf("Backbling_Put(client)")
		);
		expect(own.split("Backbling_Put(client)").length).toBe(2);
	});

	test("tells the wearer when it shows, in a line that fits the chat", () => {
		const check = body(own, "static void Backbling_Check(");
		expect(check).toContain("if (Backbling_Put(client))");
		expect(check).toContain("Backbling_Tell(client);");
		const tell = body(own, "static void Backbling_Tell(");
		expect(tell).toContain("You see it when you taunt or type !tp.");
		const lowPerformance = read("include/titan/lowperf.inc");
		const extra = [...lowPerformance.matchAll(HIDDEN_TEXT)].map(
			([, text]) => text ?? ""
		);
		expect(extra.length).toBe(2);
		const nameLength = Number(own.match(NAME_LENGTH)?.[1]);
		const tag = 30;
		for (const text of extra) {
			const line = ` is on your back, and others see it. ${text}`;
			expect(tag + nameLength + line.length).toBeLessThan(254);
		}
	});

	test("is hidden by the player's own choice, not by outdated content", () => {
		// The models are TF2's own. With `lowPerformance` a wearer whose content
		// is outdated never saw theirs, and the chat line said otherwise (#7005).
		for (const part of [
			"public Action Hook_Backbling(",
			"static void Backbling_Tell(",
		]) {
			expect(body(own, part)).toContain("].choseLowPerformance");
			expect(body(own, part)).not.toContain("].lowPerformance");
			expect(body(own, part)).not.toContain("contentOff");
		}
		expect(read("titan-effects/cache.sp")).toContain(
			"g_Settings[client].choseLowPerformance = Titan_ChoseLowPerformance(client);"
		);
	});

	test("is never in the view of the wearer or of who spectates them", () => {
		expect(body(own, "public Action Hook_Backbling(")).toContain(
			"Titan_SeesFromOutside(viewer, client)"
		);
		const rule = body(
			read("include/titan/hidden.inc"),
			"stock bool Titan_SeesFromOutside("
		);
		expect(rule).toContain("m_nForceTauntCam");
		expect(rule).toContain("TITAN_OBS_IN_EYE");
	});
});
