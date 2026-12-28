// Lost trails (#1817): the unusual hat effects are free for everyone, the
// taunt effects and the special point need Titan+. These pins keep the check
// in the menu, the copy and the spawn, keep a saved choice when Titan+ ends,
// and keep the numbers on the site equal to the lists. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GAME_PERKS } from "../../apps/web/src/components/commerce/plus-perks";
import { lostTrailNeedsPlus } from "../../packages/game-contract/src/domains/presentation-gamemodes/lost-trail-options";
import {
	LOST_TRAIL_PARTICLES,
	LOST_TRAIL_SPECIAL,
	LOST_TRAIL_TAUNT_FROM,
} from "../../packages/game-contract/src/domains/presentation-gamemodes/unusual-lists";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const PLUGIN = "game/tf/addons/sourcemod/scripting/titan-plus";
const LOST = read(`${PLUGIN}/lost.sp`);
const ROOM = read(`${PLUGIN}/lost_room.sp`);
const MENU = read(`${PLUGIN}/lost_menu.sp`);
const DISGUISE = read(`${PLUGIN}/disguise.sp`);
/** A saved choice that is written in lost.sp. */
const SAVED_WRITE = /g_sLost\[[^\n]*\] = /u;
/** The default of titan_effects_player_max. */
const PLAYER_MAX = /"titan_effects_player_max", "(\d+)"/u;
/** The body of a SourcePawn function, from its signature to the closing brace. */
const body = (source: string, signature: string): string => {
	const start = source.indexOf(`\n${signature}\n{`);
	if (start === -1) {
		throw new Error(`${signature} not found`);
	}
	return source.slice(start, source.indexOf("\n}", start));
};
/** `first` is in the text and stands before `second`. */
const expectOrder = (text: string, first: string, second: string) => {
	expect(text).toContain(first);
	expect(text).toContain(second);
	expect(text.indexOf(first)).toBeLessThan(text.indexOf(second));
};

const HATS = LOST_TRAIL_TAUNT_FROM;
const TAUNTS = LOST_TRAIL_PARTICLES.length - LOST_TRAIL_TAUNT_FROM;
const SPECIALS = LOST_TRAIL_SPECIAL.length;

describe("which lost trails need Titan+ (#1817)", () => {
	test("hat effects, Random and off are free on the particle points", () => {
		for (const value of [
			"",
			"Random",
			...LOST_TRAIL_PARTICLES.slice(0, HATS),
		]) {
			expect(lostTrailNeedsPlus("lFoot", value), value).toBe(false);
			expect(lostTrailNeedsPlus("all", value), value).toBe(false);
		}
	});

	test("every taunt effect and an unknown value need it", () => {
		for (const value of [...LOST_TRAIL_PARTICLES.slice(HATS), "not_a_trail"]) {
			expect(lostTrailNeedsPlus("back", value), value).toBe(true);
			expect(lostTrailNeedsPlus("all", value), value).toBe(true);
		}
	});

	test("the special point needs it for everything but off", () => {
		for (const value of ["Random", ...LOST_TRAIL_SPECIAL]) {
			expect(lostTrailNeedsPlus("special", value), value).toBe(true);
		}
		expect(lostTrailNeedsPlus("special", "")).toBe(false);
	});
});

describe("titan-plus lost trails (#1817)", () => {
	test("the menu opens for everyone and shows what needs Titan+", () => {
		expect(MENU).not.toContain("Plus_Require");
		expect(MENU).toContain("RoleMenu_Label(");
		expect(MENU).toContain("RoleMenu_Refuse(");
		expect(read(`${PLUGIN}.sp`)).toContain("#include <titan/rolemenu>");
	});

	test("a locked effect is refused before it is saved", () => {
		expectOrder(
			body(
				MENU,
				"void Lost_Select(int client, const char[] value, const char[] name)"
			),
			"if (Lost_Refuse(client, point, value, name))",
			"Plus_SetLostTrail("
		);
		const once = body(MENU, "void Lost_SelectRandomOnce(int client)");
		expect(once).toContain("Lost_Roll(client)");
		expect(once).not.toContain("sizeof(g_sLostParticles)");
	});

	test("a copy leaves out what the player may not wear", () => {
		expectOrder(
			body(MENU, "void Lost_Copy(int client, int target)"),
			"if (!Lost_MayWear(client, i, g_sLost[target][i]))",
			"strcopy(g_sLost[client][i]"
		);
	});

	test("the spawn checks again and never clears a saved choice", () => {
		const spawn = body(LOST, "void Lost_Spawn(int client)");
		expectOrder(
			spawn,
			"if (!Lost_MayWear(client, i, g_sLost[client][i]))",
			"Lost_Attach(client, i, particle)"
		);
		expect(spawn).toContain("for (int i = 0; i < LOST_POINTS; i++)"); // the special point too
		expect(spawn).toContain("g_sLostParticles[Lost_Roll(client)]");
		expect(LOST).not.toContain("strcopy(g_sLost[");
		expect(LOST).not.toMatch(SAVED_WRITE);
	});

	test("a disguised Spy copies only what the player may wear and shows", () => {
		expect(DISGUISE).toContain(
			"if (g_bLostOver[target][point] || !Lost_MayWear(target, point, g_sLost[target][point]))"
		);
		expect(body(LOST, "void Lost_Spawn(int client)")).toContain(
			"g_bLostOver[client][i] = true;"
		);
	});

	test("an account that is not loaded has no Titan+", () => {
		expectOrder(
			body(LOST, "bool Lost_HasPlus(int client)"),
			"!g_Plus[client].loaded",
			"return false;"
		);
	});

	test("the API asks the same rule", () => {
		expect(
			read("apps/server/src/services/game/presentation-gamemodes/plus.ts")
		).toContain("lostTrailNeedsPlus(");
	});
});

describe("Unusual effects on one player (#4622)", () => {
	const trim = body(ROOM, "int Lost_Trim(int client)");

	test("no attribute on the player: TF2 drew it once for every hat and weapon", () => {
		for (const source of [LOST, ROOM, DISGUISE, MENU, read(`${PLUGIN}.sp`)]) {
			expect(source).not.toContain("TF2Attrib_");
		}
	});

	test("the special point is one effect at the feet", () => {
		expectOrder(
			body(LOST, "void Lost_Spawn(int client)"),
			"Lost_SpecialParticle(value, GetClientTeam(client), particle, sizeof(particle));",
			"Lost_Attach(client, i, particle)"
		);
		expect(
			body(
				LOST,
				"static bool Lost_Attach(int client, int point, const char[] particle)"
			)
		).toContain("if (point < LOST_POINTS - 1)");
	});

	test("a spawn leaves out what does not fit, and says so", () => {
		const spawn = body(LOST, "void Lost_Spawn(int client)");
		expectOrder(
			spawn,
			"if (shown >= share || shown >= room)",
			"Lost_Attach(client, i, particle)"
		);
		expect(spawn).toContain("Lost_TellRoom(client, items, room);");
		expect(spawn).toContain("CreateTimer(LOST_TRIM_WAIT, Timer_LostTrim");
	});

	test("hats that come later take the room of the last points", () => {
		expect(trim).toContain(
			"for (int i = LOST_POINTS - 1; i >= 0 && shown > room; i--)"
		);
		expect(trim).toContain("g_bLostOver[client][i] = true;");
		expect(trim).toContain("Lost_TellRoom(client, items, room);");
		expect(
			body(LOST, "public Action Timer_LostStatus(Handle timer)")
		).toContain("Lost_Trim(client)");
	});

	test("the docs name the limit of the plugin", () => {
		const limit = LOST.match(PLAYER_MAX)?.[1];
		expect(limit).toBeDefined();
		expect(read("apps/fumadocs/content/docs/economy/titan-plus.mdx")).toContain(
			`One player can show ${limit} Unusual effects at once`
		);
	});
});

describe("the numbers on the site (#1817)", () => {
	const perk = GAME_PERKS.find((p) => p.title === "Lost trails");
	const texts: [string, string][] = [
		["the Titan+ page", JSON.stringify(perk)],
		["the docs", read("apps/fumadocs/content/docs/economy/titan-plus.mdx")],
	];

	test("equal the lists, and say that hat effects are free", () => {
		for (const [name, text] of texts) {
			expect(text, name).toMatch(
				new RegExp(
					`${HATS} (?:unusual )?hat effects are free for everyone`,
					"u"
				)
			);
			expect(text, name).toMatch(
				new RegExp(`${TAUNTS} (?:unusual )?taunt effects`, "u")
			);
			expect(text, name).toContain(`${SPECIALS} special effects`);
		}
	});
});
