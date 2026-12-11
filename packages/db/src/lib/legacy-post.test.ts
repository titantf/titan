// The legacy system post parser, one block per kind. Messages are the
// stored text of real `post` rows (type 1..17), with made-up Steam3 ids in
// place of the masked ones: [U:1:12345] is 76561197960278073 and
// [U:1:67890] is 76561197960333618.
import { describe, expect, test } from "bun:test";

import { legacySteamId64, parseLegacyPostPayload } from "./legacy-post";

const ACCEPTER = "76561197960278073";
const PROPOSER = "76561197960333618";

describe("legacySteamId64", () => {
	test("Steam3, Steam2 and SteamID64 become SteamID64", () => {
		expect(legacySteamId64("[U:1:12345]")).toBe(ACCEPTER);
		expect(legacySteamId64(" [U:1:12345] ")).toBe(ACCEPTER);
		expect(legacySteamId64("U:1:12345")).toBe(ACCEPTER);
		expect(legacySteamId64("STEAM_0:0:33945")).toBe(PROPOSER);
		expect(legacySteamId64(PROPOSER)).toBe(PROPOSER);
	});

	test("short digits, names and empty values are no SteamID", () => {
		expect(legacySteamId64("0")).toBeUndefined();
		expect(legacySteamId64("4")).toBeUndefined();
		expect(legacySteamId64("Lecubon")).toBeUndefined();
		expect(legacySteamId64("")).toBeUndefined();
		expect(legacySteamId64(undefined)).toBeUndefined();
	});
});

describe("parseLegacyPostPayload", () => {
	test("type 1 lfg: unescapes the slash-escaped text", () => {
		expect(
			parseLegacyPostPayload(
				"lfg",
				"Jun\\'s Cult////Friend group / Party. Anyone is welcome to join the cult\\r\\n\\r\\nRule one.////32////10"
			)
		).toEqual({
			description:
				"Friend group / Party. Anyone is welcome to join the cult\n\nRule one.",
			legacyPartyId: 10,
			partyName: "Jun's Cult",
			playersNeeded: 32,
		});
		expect(
			parseLegacyPostPayload("lfg", "Welcome!////Hi be good boy.////10////11")
		).toEqual({
			description: "Hi be good boy.",
			legacyPartyId: 11,
			partyName: "Welcome!",
			playersNeeded: 10,
		});
	});

	test("type 1 lfg: empty parts are left out", () => {
		expect(parseLegacyPostPayload("lfg", "Party////////x////")).toEqual({
			partyName: "Party",
		});
		expect(parseLegacyPostPayload("lfg", "")).toEqual({});
	});

	test("type 2 daily_raid: the game mode", () => {
		expect(parseLegacyPostPayload("daily_raid", "MvM x1000")).toEqual({
			gamemode: "MvM x1000",
		});
		expect(parseLegacyPostPayload("daily_raid", " ")).toEqual({});
	});

	test("types 3, 4 and 5: the safe number", () => {
		expect(parseLegacyPostPayload("safe_new", "62")).toEqual({
			safeNumber: 62,
		});
		expect(parseLegacyPostPayload("safe_unlocked", "61")).toEqual({
			safeNumber: 61,
		});
		expect(parseLegacyPostPayload("safe_exploded", "134")).toEqual({
			safeNumber: 134,
		});
		expect(parseLegacyPostPayload("safe_exploded", "")).toEqual({});
		expect(parseLegacyPostPayload("safe_exploded", "x")).toEqual({});
	});

	test("type 6 safe_status: safe, pot and attempts", () => {
		expect(parseLegacyPostPayload("safe_status", "1////31640////337")).toEqual({
			attempts: 337,
			potCents: 3_164_000,
			safeNumber: 1,
		});
		expect(parseLegacyPostPayload("safe_status", "135////22831////0")).toEqual({
			attempts: 0,
			potCents: 2_283_100,
			safeNumber: 135,
		});
	});

	test("type 7 lottery_status: id, sum and tickets", () => {
		expect(
			parseLegacyPostPayload("lottery_status", "1////111821.86////837")
		).toEqual({ lotteryId: "1", sumCents: 11_182_186, tickets: 837 });
		expect(parseLegacyPostPayload("lottery_status", "275////0////0")).toEqual({
			lotteryId: "275",
			sumCents: 0,
			tickets: 0,
		});
	});

	test("type 8 lottery_winner: nobody won", () => {
		expect(
			parseLegacyPostPayload("lottery_winner", "0////0////274////0")
		).toEqual({ lotteryId: "274", sumCents: 0, ticket: 0 });
	});

	test("type 8 lottery_winner: a name written as text", () => {
		expect(
			parseLegacyPostPayload(
				"lottery_winner",
				"Lecubon////141556.38999999998////1////446"
			)
		).toEqual({
			lotteryId: "1",
			sumCents: 14_155_639,
			ticket: 446,
			winnerName: "Lecubon",
			won: true,
		});
	});

	test("type 8 lottery_winner: a Steam3 winner, and digits that are no player", () => {
		expect(
			parseLegacyPostPayload("lottery_winner", "[U:1:12345]////12.5////42////7")
		).toEqual({
			lotteryId: "42",
			sumCents: 1250,
			ticket: 7,
			winnerSteamId: ACCEPTER,
			won: true,
		});
		expect(
			parseLegacyPostPayload(
				"lottery_winner",
				"4////141556.38999999998////1////4"
			)
		).toEqual({ lotteryId: "1", sumCents: 14_155_639, ticket: 4, won: true });
	});

	test("types 9 and 10: blog and patch ids", () => {
		expect(parseLegacyPostPayload("blog", "75")).toEqual({ legacyBlogId: 75 });
		expect(parseLegacyPostPayload("patch", "126")).toEqual({
			legacyPatchId: 126,
		});
		expect(parseLegacyPostPayload("blog", "")).toEqual({});
	});

	test("type 11 giveaway: the id as digits", () => {
		expect(parseLegacyPostPayload("giveaway", "136")).toEqual({
			giveawayId: "136",
		});
		expect(parseLegacyPostPayload("giveaway", "abc")).toEqual({});
	});

	test("type 12 marriage: both Steam3 ids become SteamID64", () => {
		expect(
			parseLegacyPostPayload("marriage", "[U:1:12345],[U:1:67890]")
		).toEqual({ accepterSteamId: ACCEPTER, proposerSteamId: PROPOSER });
		expect(parseLegacyPostPayload("marriage", "[U:1:12345],")).toEqual({
			accepterSteamId: ACCEPTER,
		});
		expect(parseLegacyPostPayload("marriage", "U:1:12345,U:1:67890")).toEqual({
			accepterSteamId: ACCEPTER,
			proposerSteamId: PROPOSER,
		});
		expect(parseLegacyPostPayload("marriage", "0,0")).toEqual({});
	});

	test("type 13 mystery_box: the box id", () => {
		expect(parseLegacyPostPayload("mystery_box", "202")).toEqual({
			legacyBoxId: 202,
		});
	});

	test("type 14 plus_donation: amount and months", () => {
		expect(parseLegacyPostPayload("plus_donation", "9.41,3")).toEqual({
			amountSgd: 9.41,
			months: 3,
		});
		expect(parseLegacyPostPayload("plus_donation", "35.90,13")).toEqual({
			amountSgd: 35.9,
			months: 13,
		});
	});

	test("type 15 lottery_contribution: items and value, 0 included", () => {
		expect(parseLegacyPostPayload("lottery_contribution", "6,158.94")).toEqual({
			items: 6,
			valueSgd: 158.94,
		});
		expect(parseLegacyPostPayload("lottery_contribution", "4,0")).toEqual({
			items: 4,
			valueSgd: 0,
		});
	});

	test("types 16 and 17: the challenge week id", () => {
		expect(
			parseLegacyPostPayload("community_challenge_started", "325")
		).toEqual({ legacyWeekId: 325 });
		expect(
			parseLegacyPostPayload("community_challenge_completed", "194")
		).toEqual({ legacyWeekId: 194 });
	});

	test("null, user and news give no payload or an empty one", () => {
		expect(parseLegacyPostPayload("user", "hello")).toBeUndefined();
		expect(parseLegacyPostPayload("news", "1")).toBeUndefined();
		expect(parseLegacyPostPayload("safe_status", null)).toEqual({});
		expect(parseLegacyPostPayload("lottery_winner", undefined)).toEqual({});
	});
});
