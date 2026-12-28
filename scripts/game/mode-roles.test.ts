// Modes with a role of their own keep it: The Hidden (#3843, #3844, #3847) and
// the VIP of Mobster VIP (#3850). The rules themselves are pure and tested in
// SourceMod (tests/test-titan-server.sp, test-titan-consumables-respawn.sp and
// test-titan-consumables-modes.sp); here only that they are asked.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");
/** The text of one function, from its name to the closing brace. */
const body = (source: string, head: string) => {
	const from = source.indexOf(head);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}\n", from));
};

describe("The Hidden", () => {
	test("who joins gets the team of the mode before teams are balanced", () => {
		const joins = body(
			read("titan-server/join.sp"),
			"void Join_OnClientPutInServer("
		);
		const mode = joins.indexOf("Join_ModeTeam(type)");
		expect(mode).toBeGreaterThan(joins.indexOf("Join_ForcedTeam(forced)"));
		expect(joins.indexOf("red != blue")).toBeGreaterThan(mode);
	});

	test("AFK players sit out", () => {
		expect(
			body(read("titan-players/arena_afk.sp"), "bool ArenaAfk_IsArena()")
		).toContain('Players_ServerTypeContains("The Hidden")');
	});

	test("Change Class is refused before its menu, and offers no Spy", () => {
		const swap = read("titan-consumables/classswap.sp");
		expect(body(swap, "bool ClassSwap_CheckUsable(")).toContain(
			"Gamemode_RefusesClass(client)"
		);
		expect(body(swap, "void ClassSwap_Choose(")).toContain(
			"!Gamemode_RefusesClass(client, view_as<TFClassType>(i))"
		);
	});
});

test("Mobster VIP: the VIP keeps the role and the item", () => {
	expect(
		body(read("titan-consumables/slots.sp"), "bool Slots_CheckUsable(")
	).toContain("Gamemode_RespawnEndsVip(client, fn)");
});
