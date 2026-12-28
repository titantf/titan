// What an MvM wave and mission pay, against what players are told: the chat and vote of Fast mode
// (titan-mvm/fast.sp) and the Base XP part of the guide. The amounts are in titan-economy and in the
// game contract; change a number and its text together. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const fast = read(`${SCRIPTING}/titan-mvm/fast.sp`);
const progression = read(`${SCRIPTING}/titan-economy/progression.sp`);
const contract = read("packages/game-contract/src/domains/economy.ts");
const levels = read("apps/fumadocs/content/docs/getting-started/levels.mdx");
/** The Base XP part, on one line: a new line break never fails a test. */
const part = /\n## Base XP\n([\s\S]*?)\n## /u.exec(levels)?.[1] ?? "";
const baseXp = part.replaceAll(/\s+/gu, " ");

/** The vote panel is small: no longer than the text it has always shown. */
const VOTE_TEXT_MOST = 61;
const SHARE = /fast\.BoolValue \? ([\d.]+) : 1\.0/u;
const CHAT_LINE = /"(Fast mode is on: [^"]*)"/u;
const VOTES = /"(Turn Fast mode on\?[^"]*)"/gu;
/** The first thing the end of a round asks (Event_ProgressionRoundWin). */
const ROUND_LEAST =
	/void Event_ProgressionRoundWin\([^)]*\)\s*\{\s*if \(Round_Seconds\(\) < ([\d.]+)\)/u;
/** A win against nobody asks whether the mode turns the losers into zombies. */
const NOBODY_BEATEN =
	/emptyLoser = [^;]*Economy_NobodyBeaten\([^;]*Gamemode_IsZombie\(\)\);/u;
const MISSIONS_A_DAY = /\bmissionCompleted: \{[^}]*?\bperDay: (\d+),/u;

function found(pattern: RegExp, source: string): number {
	const value = pattern.exec(source)?.[1];
	if (value === undefined) {
		throw new Error(`Not in the source any more: ${pattern}`);
	}
	return Number(value);
}
const count = (n: number) => n.toLocaleString("en-US");
/** What the plugin pays before Fast mode takes its share. */
const paid = (reason: string) =>
	found(new RegExp(`\\b${reason}: (\\d+),`, "u"), contract);

const FAST_SHARE = found(SHARE, progression);
const wave = paid("waveCompleted");
const lost = paid("waveFinished");
const mission = paid("missionCompleted");

describe("Fast mode says what it costs", () => {
	test("it halves the XP of won waves, lost waves and missions", () => {
		expect(FAST_SHARE).toBe(0.5);
		for (const amount of [wave, lost, mission]) {
			expect(progression).toContain(
				`${amount.toFixed(1)} * Progression_FastShare()`
			);
		}
	});

	test("the chat line names waves and missions", () => {
		const line = CHAT_LINE.exec(fast)?.[1] ?? "";
		expect(line).toEndWith("half wave and mission XP.");
	});

	test("both votes name it before the players choose, in a text that fits", () => {
		const votes = [...fast.matchAll(VOTES)].map((vote) =>
			(vote[1] ?? "").replace("\\n", "\n")
		);
		expect(votes).toHaveLength(2);
		for (const text of votes) {
			expect(text).toContain("half mission XP");
			expect(text.length).toBeLessThanOrEqual(VOTE_TEXT_MOST);
		}
	});
});

describe("the guide's Base XP", () => {
	test("what a won wave, a lost wave and a mission pay", () => {
		expect(baseXp).toContain(
			`| MvM wave completed, except the last wave of a mission | ${wave} |`
		);
		// The last wave pays the mission instead.
		expect(progression).toContain(
			"if (Gamemode_MvMWave(false) == Gamemode_MvMWave(true))\n\t{\n\t\treturn;"
		);
		expect(baseXp).toContain(
			`| MvM wave lost after a minute or more | ${lost} |`
		);
		expect(progression).toContain("if (Round_Seconds() < 60.0)");
		expect(baseXp).toContain(`| Mission completed | ${count(mission)} |`);
	});

	test("which rounds pay nothing", () => {
		expect(baseXp).toContain(
			`A round shorter than **${found(ROUND_LEAST, progression)} seconds** pays no XP for the round. Neither does a win against an empty team, except in Slender Fortress and in zombie modes, where the last human joins the zombies.`
		);
		expect(progression).toContain("if (mvm || (emptyLoser && !slender))");
		expect(progression).toMatch(NOBODY_BEATEN);
	});

	test("the daily limit of the mission's own XP", () => {
		const perDay = found(MISSIONS_A_DAY, contract);
		expect(baseXp).toContain(
			`stops at **${count(perDay * mission)} XP a day** (UTC), which is ${perDay} full missions`
		);
	});

	test("what Fast mode leaves of it", () => {
		expect(baseXp).toContain(
			`waves and missions pay **half**: ${wave * FAST_SHARE} XP for a completed wave, ${lost * FAST_SHARE} XP for a lost one and ${count(mission * FAST_SHARE)} XP for the mission`
		);
	});
});
