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
});
