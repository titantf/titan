// Who an "@name" means (titantf/titan#1568): the game's own matching rules.
import { describe, expect, test } from "bun:test";
import { CHAT_MENTION_MAX } from "@hype/contracts/chat";
import { mongoose } from "@hype/db";

import {
	findMentions,
	handleGroup,
	type MentionGroup,
	type MentionPerson,
} from "./mentions";

const KIWI = "76561198000000201";
const RYU = "76561198000000202";
const RYU_TWO = "76561198000000203";

const person = (steamId: string, ...names: string[]): MentionPerson => ({
	names,
	steamId,
});

/** The text of each mention and who it is. */
const found = (message: string, ...groups: MentionGroup[]) =>
	findMentions(message, groups).map(({ length, start, steamId }) => [
		message.slice(start, start + length),
		steamId,
	]);

const people: MentionGroup = {
	people: [
		person(KIWI, "Kiwi", "kiwibird"),
		person(RYU, "[TF] Ryu the Great"),
		person(RYU_TWO, "Ryu Two"),
	],
};

describe("findMentions", () => {
	test("a whole name, in any case, without the marks after it", () => {
		expect(found("hi @kiwi, and @KIWI!", people)).toEqual([
			["@kiwi", KIWI],
			["@KIWI", KIWI],
		]);
	});

	test("a part of a name counts when only one player has it", () => {
		expect(found("@ryu the great?", people)).toEqual([["@ryu the great", RYU]]);
		expect(found("@great.", people)).toEqual([["@great", RYU]]);
	});

	test("several matches, one letter and an address stay text", () => {
		expect(found("@ryu", people)).toEqual([]);
		expect(found("@k", people)).toEqual([]);
		expect(found("mail kiwi@kiwi", people)).toEqual([]);
		expect(found("@ kiwi @nobody", people)).toEqual([]);
	});

	test("the first group with an answer decides, also when it is several", () => {
		const own: MentionGroup = { people: [person(RYU_TWO, "Kiwi Jr")] };
		expect(found("@kiwi", own, people)).toEqual([["@kiwi", RYU_TWO]]);
		const two: MentionGroup = {
			people: [person(RYU, "Kiwi A"), person(RYU_TWO, "Kiwi B")],
		};
		expect(found("@kiwi", two, people)).toEqual([]);
	});

	test("symbols in a name are part of it", () => {
		const odd: MentionGroup = { people: [person(KIWI, "<b>x</b>")] };
		expect(found("@<b>x</b> hi", odd)).toEqual([["@<b>x</b>", KIWI]]);
	});

	test("a line has a limited number of mentions", () => {
		const line = "@kiwi ".repeat(CHAT_MENTION_MAX + 3);
		expect(found(line, people)).toHaveLength(CHAT_MENTION_MAX);
	});

	test("handles and SteamID64s count only in full; short and numeric ones do not", () => {
		const target = (steamId: string) => ({
			name: "x",
			steamId,
			userId: new mongoose.Types.ObjectId(),
		});
		const handles = handleGroup({
			accounts: new Map(),
			handles: new Map([
				["kiwibird", target(KIWI)],
				["me", target(RYU)],
				["1234", target(RYU)],
				[RYU_TWO, target(RYU_TWO)],
			]),
		});
		expect(found(`@kiwibird @me @1234 @${RYU_TWO}`, handles)).toEqual([
			["@kiwibird", KIWI],
			[`@${RYU_TWO}`, RYU_TWO],
		]);
		expect(found("@kiwib", handles)).toEqual([]);
	});
});
