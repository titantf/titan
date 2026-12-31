// The one player ranking every picker uses (#1056): how contacts are scored,
// how being online lifts them, and how typed matches are ordered.
import { describe, expect, test } from "bun:test";

import { HALF_LIFE_MS, type Interaction, scoreContacts } from "./contacts";
import {
	isOnline,
	matchTier,
	nameStarts,
	ONLINE_BOOST,
	ONLINE_ONLY,
	type RankProfile,
	rankRows,
	signalNote,
	signalOf,
	signalsFor,
} from "./player-suggestions";

const NOW = new Date("2026-12-21T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const HOUR = 3_600_000;

const profile = (
	userId: string,
	extra: Partial<RankProfile> = {}
): RankProfile => ({
	name: userId,
	steamId: `steam-${userId}`,
	userId,
	...extra,
});

describe("scoreContacts", () => {
	test("sums interactions, fades old ones, keeps the strongest reason", () => {
		const interactions: Interaction[] = [
			{ at: ago(HOUR), reason: "Liked your post", userId: "a", weight: 4 },
			{
				at: ago(2 * HOUR),
				reason: "Commented on your post",
				userId: "a",
				weight: 10,
			},
			{
				at: ago(HALF_LIFE_MS),
				reason: "Traded with you",
				userId: "b",
				weight: 20,
			},
			{
				at: ago(30 * 86_400_000),
				lasting: true,
				reason: "Friends",
				userId: "c",
				weight: 30,
			},
			{ at: NOW, reason: "Mentioned you", userId: "me", weight: 10 },
		];
		const contacts = scoreContacts(interactions, NOW, "me");
		expect(contacts.map((c) => c.userId)).toEqual(["c", "a", "b"]);
		const [friend, commenter, trader] = contacts;
		// Standing ties do not fade.
		expect(friend?.score).toBe(30);
		expect(commenter?.reason).toBe("Commented on your post");
		expect(commenter?.at).toEqual(ago(HOUR));
		// A trade one half-life ago counts half.
		expect(trader?.score).toBeCloseTo(10, 5);
	});
});

describe("online", () => {
	test("on the site lately or in game, never for a private profile", () => {
		const inGame = new Set(["steam-c"]);
		expect(
			isOnline(profile("a", { lastSeenWebAt: ago(60_000) }), inGame, NOW)
		).toBe(true);
		expect(
			isOnline(profile("b", { lastSeenWebAt: ago(HOUR) }), inGame, NOW)
		).toBe(false);
		expect(isOnline(profile("c"), inGame, NOW)).toBe(true);
		expect(
			isOnline(
				profile("d", {
					lastSeenWebAt: NOW,
					settings: { privateProfile: true },
				}),
				inGame,
				NOW
			)
		).toBe(false);
	});

	test("AFK in game shows as away, a private profile shows nothing (#200)", () => {
		const signals = signalsFor(
			[
				profile("afk"),
				profile("plays"),
				profile("hidden", { settings: { privateProfile: true } }),
			],
			[],
			{
				away: new Set(["steam-afk", "steam-hidden"]),
				ids: new Set(["steam-afk", "steam-plays", "steam-hidden"]),
			},
			NOW
		);
		expect(signals.get("afk")).toMatchObject({ away: true, online: true });
		expect(signals.get("plays")).toEqual(signalOf(undefined, true));
		expect(signals.get("hidden")).toEqual(signalOf(undefined, false));
		expect(signalNote({ away: true, online: true, reason: "Friends" })).toBe(
			"Away · Friends"
		);
		expect(signalNote({ online: true, reason: null })).toBe("Online");
	});

	test("an online contact gets the full boost, an online stranger a little", () => {
		const contact = { at: NOW, reason: "Friends", score: 30, userId: "a" };
		expect(signalOf(contact, true).rank).toBe(30 + ONLINE_BOOST);
		expect(signalOf(contact, false).rank).toBe(30);
		expect(signalOf(undefined, true).rank).toBe(ONLINE_ONLY);
		expect(signalOf(undefined, false)).toEqual({
			at: null,
			online: false,
			reason: null,
			rank: 0,
		});
	});
});

describe("ordering", () => {
	test("empty picker: contacts by score, online ones lifted, then online strangers", () => {
		const rows = [
			{ id: "stranger-online", s: signalOf(undefined, true) },
			{
				id: "friend-offline",
				s: signalOf(
					{ at: null, reason: "Friends", score: 30, userId: "" },
					false
				),
			},
			{
				id: "commenter-online",
				s: signalOf(
					{ at: NOW, reason: "Commented on your post", score: 10, userId: "" },
					true
				),
			},
			{ id: "nobody", s: signalOf(undefined, false) },
		];
		expect(rankRows(rows, (r) => r.s).map((r) => r.id)).toEqual([
			"commenter-online",
			"friend-offline",
			"stranger-online",
			"nobody",
		]);
	});

	test("typing: the exact name or SteamID first, then contacts, then search order", () => {
		const exact = profile("exact", { name: "Pyro" });
		const friend = profile("friend", { name: "Pyromaniac" });
		const other = profile("other", { name: "Pyrolysis" });
		const later = profile("later", { name: "Pyroman" });
		const signals = new Map([
			["exact", signalOf(undefined, false)],
			[
				"friend",
				signalOf({ at: NOW, reason: "Friends", score: 30, userId: "" }, false),
			],
			["other", signalOf(undefined, false)],
			["later", signalOf(undefined, false)],
		]);
		const ranked = rankRows(
			[other, friend, later, exact],
			(p) => signals.get(String(p.userId)) ?? signalOf(undefined, false),
			(p) => matchTier(p, "pyro")
		);
		expect(ranked.map((p) => String(p.userId))).toEqual([
			"exact",
			"friend",
			"other",
			"later",
		]);
		const bySteamId = profile("sid", { steamId: "76561198000000099" });
		expect(matchTier(bySteamId, "76561198000000099")).toBe(0);
		expect(matchTier(friend, "pyro")).toBe(1);
		// Accents and case do not matter.
		expect(matchTier(profile("e", { name: "Pýro" }), "PYRO")).toBe(0);
	});

	test("a name is compared as the site shows it, without colour codes", () => {
		const coloured = profile("c", { name: "<#ef8141>Pyro #1" });
		expect(matchTier(coloured, "pyro #1")).toBe(0);
		expect(nameStarts(coloured, "pyr")).toBe(true);
		expect(nameStarts(coloured, "ef8")).toBe(false);
		expect(nameStarts(profile("e", { name: "" }), "#ef8141")).toBe(false);
	});
});
