// Slender Fortress round states and natives in our own plugins (#1731, #1732, #2965)
// match the mode's include. The rules are in tests/test-titan-slender.sp.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SLENDER } from "./slender-source";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");

const SCRIPTING = "tf/addons/sourcemod/scripting";
const ours = read(`${SCRIPTING}/include/titan/slender.inc`);
const theirs = read(`${SLENDER}/include/sf2.inc`);

const COMMENT = /\/\/.*$/gmu;
// The round state has our own enum's numbers, so it is an int only here.
const NATIVES =
	/^native (?:bool|int) (?!SF2_GetRoundState\b)(SF2_\w+)\(([^)]*)\);/gmu;

/** Members of an enum with their numbers, the prefix taken off. */
function members(source: string, name: string, prefix: string) {
	const start = source.indexOf(`enum ${name}\n{`);
	expect(start).toBeGreaterThan(-1);
	const body = source
		.slice(source.indexOf("{", start) + 1, source.indexOf("}", start))
		.replace(COMMENT, "");
	const out: Record<string, number> = {};
	let next = 0;
	for (const part of body.split(",")) {
		const [key = "", value] = part.split("=").map((s) => s.trim());
		if (key) {
			next = value === undefined ? next : Number(value);
			out[key.replace(prefix, "")] = next;
			next += 1;
		}
	}
	return out;
}

describe("Slender Fortress in our plugins", () => {
	test("the round states are the mode's", () => {
		const states = members(ours, "TitanSlenderRound", "TitanSlender_");
		expect(states).toEqual(members(theirs, "SF2RoundState", "SF2RoundState_"));
		expect(states.Active).toBe(3);
	});

	test("the Single Player round has the mode's number", () => {
		const list = theirs.slice(
			theirs.indexOf("\tSPECIALROUND_DOUBLETROUBLE = 1,")
		);
		const names = [...list.matchAll(/^\t(SPECIALROUND_\w+)/gmu)].map(
			(m) => m[1]
		);
		const number = names.indexOf("SPECIALROUND_SINGLEPLAYER") + 1;
		expect(number).toBeGreaterThan(0);
		expect(ours).toContain(`#define TITAN_SLENDER_SINGLE_PLAYER ${number}\n`);
	});

	test("every native is the mode's and optional", () => {
		const natives = [...ours.matchAll(NATIVES)];
		expect(natives.length).toBeGreaterThan(3);
		for (const [line, name] of natives) {
			expect(theirs).toContain(line);
			expect(ours).toContain(`MarkNativeAsOptional("${name}")`);
		}
		expect(theirs).toContain("native SF2RoundState SF2_GetRoundState();");
		expect(ours).toContain('MarkNativeAsOptional("SF2_GetRoundState")');
	});

	test("a player in the boss's death cam is not in the round (#3226)", () => {
		const inRound = ours.slice(ours.indexOf("bool TitanSlender_InRound("));
		expect(inRound).toContain("&& SF2_IsClientInDeathCam(client);");
		expect(inRound).toContain("SF2_DidClientEscape(client), deathCam);");
	});

	test("a kill after the death cam is a death in the round (#3291)", () => {
		const combat = read(`${SCRIPTING}/titan-law/combat.sp`);
		expect(combat).toContain("if (Round_Side(victim, true) == LawSide_Out)");
		const round = read(`${SCRIPTING}/titan-law/round.sp`);
		expect(round).toContain("TitanSlender_InRound(client, dying)");
		// The one who dies is never asked for the death cam.
		expect(ours).toContain("bool deathCam = !dying && GetFeatureStatus(");
	});

	test("who only watches a round gets no XP for it", () => {
		const progression = read(`${SCRIPTING}/titan-economy/progression.sp`);
		const end = progression.slice(
			progression.indexOf("public void Event_ProgressionRoundWin(")
		);
		expect(end).toContain(
			"if (!mvm && GetClientTeam(client) < view_as<int>(TFTeam_Red))"
		);
	});

	test("who got out and goes AFK keeps the win (#3469)", () => {
		const arena = read(`${SCRIPTING}/titan-players/arena_afk.sp`);
		const away = arena.slice(
			arena.indexOf("void ArenaAfk_OnAway("),
			arena.indexOf("void ArenaAfk_OnBack(")
		);
		const stays = away.indexOf("if (ArenaAfk_GotOut(client))");
		expect(stays).toBeGreaterThan(-1);
		expect(away.indexOf("ArenaAfk_Bench(client,")).toBeGreaterThan(stays);
		expect(read(`${SCRIPTING}/titan-players.sp`)).toContain(
			"TitanSlender_MarkOptional();"
		);
	});

	test("a ghost loots no supplies and sees no hint (#3470)", () => {
		const looting = read(`${SCRIPTING}/titan-supply/looting.sp`);
		expect(looting.split("Looting_IsGhost(client)").length).toBe(3);
		expect(read(`${SCRIPTING}/titan-supply.sp`)).toContain(
			"TitanSlender_MarkOptional();"
		);
	});

	test("the XP line of a round waits for the last escape (#3225)", () => {
		const round = read(`${SCRIPTING}/titan-economy/round.sp`);
		const end = round.slice(
			round.indexOf("public void Event_RoundEnd("),
			round.indexOf("public void Frame_RoundXp(")
		);
		expect(end).toContain("RequestFrame(Frame_RoundXp);");
		expect(end).not.toContain('Round_TellXp("round")');
		expect(round).toContain('Round_TellXp("round");');
	});
});
