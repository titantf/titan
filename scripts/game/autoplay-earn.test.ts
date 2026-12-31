// AFK autoplay (#1417), what counts for whom: the player keeps what they did
// themselves before the bot took over (#4247), and gets nothing for what the bot
// does (#4249, #4250, #4251). Source pins; the sums are in the SourceMod tests
// test-titan-api.sp and test-titan-mvm-wave-stats.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

// The line that counts a hit on a legend for the loot of who made it.
const OWN_HITS = /!TitanAutoplay_Is\(attacker\)\)\s*\{\s*FightLog_AddYours\(/;

/** The function that starts with `head`, up to its closing brace. */
function body(source: string, head: string): string {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start) + 2);
}

describe("AFK autoplay, what counts for whom", () => {
	test("an MvM wave or mission is paid to who was there, never without asking (#4247)", () => {
		const pay = body(
			read("titan-economy/progression.sp"),
			"static void Progression_PayMvm("
		);
		expect(pay).toContain(
			"if (asked && TitanMvm_NoXpFor(client, mission, away, alive))"
		);
		expect(pay).toContain("reason, label, false, asked) > 0)");
		expect(
			body(read("titan-economy/awards.sp"), "int Economy_AwardXP(")
		).toContain("(TitanAutoplay_Is(client) && !wasThere)");
	});

	test("nothing of the bot is added to the wave of the player (#4249)", () => {
		const novus = read("titan-mvm/novus.sp");
		expect(body(novus, "static bool Novus_Counts(")).toContain(
			"!g_Stats[client].bot"
		);
		for (const field of [
			"kills++",
			"giantKills++",
			"assists++",
			"deaths++",
			"damage += amount",
			"cash += ",
			"healing += amount",
			"canteens++",
			"tankDamage += ",
		]) {
			const at = novus.indexOf(`].${field}`);
			expect(at).toBeGreaterThan(-1);
			const fn = novus.slice(novus.lastIndexOf("\npublic void ", at), at);
			expect(fn).toContain("Novus_Counts(");
		}
		expect(body(novus, "public void Titan_OnAutoplayStart(")).toContain(
			"WaveStats_BotStarts("
		);
		expect(body(novus, "public void Titan_OnAutoplayStop(")).toContain(
			"WaveStats_BotStops("
		);
		// Every wave starts with new stats, also for a bot that plays on.
		const start = body(novus, "void Novus_OnWaveStart(");
		expect(start.indexOf("g_Stats[client] = fresh;")).toBeLessThan(
			start.indexOf("WaveStats_BotStarts(g_Stats[client], fresh.scoreStart);")
		);
	});

	test("the loot of a legend does not go by the damage of the bot (#4250)", () => {
		expect(read("titan-legends.sp")).toContain("#include <titan/autoplay>");
		expect(read("titan-legends/fight.sp")).toMatch(OWN_HITS);
	});

	test("who goes AFK in a Showdown has lost it (#4251)", () => {
		expect(
			body(
				read("titan-consumables/showdown_fight.sp"),
				"public void Titan_OnAutoplayStart("
			)
		).toContain('Showdown_Lost(client, "went AFK");');
	});

	test("who got out of a Slender round and goes AFK keeps the win (#1417)", () => {
		const plugin = read("titan-autoplay.sp");
		expect(body(plugin, "static bool Autoplay_IsFinished(")).toContain(
			"TitanSlender_Finished(TitanSlender_Round(), SF2_DidClientEscape(client))"
		);
		const watch = body(plugin, "public Action Timer_Watch(");
		const gate = watch.indexOf("!Autoplay_IsFinished(i)");
		// Only the start asks: a bot that plays when it gets out plays on, its win is no win of the player.
		expect(watch.split("Autoplay_IsFinished(").length).toBe(2);
		expect(gate).toBeGreaterThan(watch.indexOf("Autoplay_Stop("));
		expect(gate).toBeLessThan(watch.indexOf("Autoplay_Start("));
	});

	test("a new life has a new route (#4252)", () => {
		const plugin = read("titan-autoplay.sp");
		expect(plugin).toContain('HookEvent("player_spawn", Event_Spawn);');
		const spawn = body(plugin, "public void Event_Spawn(");
		expect(spawn).toContain("g_bPlaying[client]");
		expect(spawn).toContain("Drive_Reset(client);");
	});
});
