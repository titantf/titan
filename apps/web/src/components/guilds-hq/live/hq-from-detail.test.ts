/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { GuildDetail } from "@hype/contracts/guilds";

import { weekMembers } from "../hq/member-week";
import type { HqPlayer, HqWeekly, MemberWeek } from "../types";
import { hqFromDetail } from "./hq-from-detail";

const NOW = Date.UTC(2026, 11, 2, 14);
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const member = (
	userId: string,
	rank: "owner" | "officer" | "member",
	joinedMs: number
) => ({
	avatar: `https://avatars.example/${userId}.jpg`,
	hoursPlayed: null,
	joinedAt: iso(joinedMs),
	level: 10,
	name: `Player ${userId}`,
	nameColor: "",
	rank,
	steamId: `7656119800000000${userId}`,
	userId,
	xp: 0,
});

function detail(viewer: Partial<GuildDetail["viewer"]> = {}): GuildDetail {
	return {
		guild: {
			color: "#6366f1",
			createdAt: iso(NOW - 90 * 24 * HOUR),
			description: "Late-night MvM grinders.",
			emblem: "star",
			id: "g1",
			joinMode: "request",
			memberCap: 30,
			memberCount: 3,
			name: "Night Owls",
			owner: { avatar: "", name: "Player 1", steamId: "x", userId: "1" },
			playtimeHours: 0,
			position: 1,
			score: 0,
			tag: "OWL",
		},
		members: [
			member("2", "officer", NOW - 30 * 24 * HOUR),
			member("1", "owner", NOW - 60 * 24 * HOUR),
			member("3", "member", NOW - 2 * HOUR),
		],
		pending: null,
		viewer: {
			canJoin: false,
			guildTag: null,
			pending: null,
			rank: null,
			signedIn: false,
			staff: { disband: false, rename: false },
			userId: null,
			...viewer,
		},
	};
}

const WEEKLY_KEYS: (keyof HqWeekly)[] = [
	"activity",
	"contracts",
	"offer",
	"rival",
	"season",
	"standing",
	"trophies",
	"week",
];

describe("the HQ from a real guild, with no weekly parts", () => {
	const hq = hqFromDetail(detail(), {}, NOW);

	test("guild, seats and owner are the real ones", () => {
		expect(hq.guild).toEqual({
			color: "#6366f1",
			createdAt: iso(NOW - 90 * 24 * HOUR),
			description: "Late-night MvM grinders.",
			emblem: "star",
			id: "g1",
			joinMode: "request",
			memberCount: 3,
			name: "Night Owls",
			owner: { avatar: "", name: "Player 1", steamId: "x", userId: "1" },
			seats: 30,
			tag: "OWL",
		});
		expect(hq.now).toBe(iso(NOW));
	});

	test("invents no weekly part, no guild XP and no member week", () => {
		for (const key of WEEKLY_KEYS) {
			expect(key in hq).toBe(false);
			expect(hq[key]).toBeUndefined();
		}
		expect("xp" in hq.guild).toBe(false);
		for (const m of hq.members) {
			expect("week" in m).toBe(false);
			expect(m.week?.points).toBeUndefined();
			expect(Object.values(m)).not.toContain(0);
		}
		expect(weekMembers(hq.members)).toBeNull();
	});

	test("members keep name, avatar, ids, rank and join date in API order", () => {
		expect(hq.members).toEqual(
			detail().members.map((m) => ({
				joinedAt: m.joinedAt,
				player: {
					avatar: m.avatar,
					name: m.name,
					steamId: m.steamId,
					userId: m.userId,
				},
				rank: m.rank,
			}))
		);
		expect(hq.members.map((m) => m.player.userId)).toEqual(["2", "1", "3"]);
	});

	test("the viewer is set only for a member of this guild", () => {
		expect(hq.viewer).toBeNull();
		expect(
			hqFromDetail(detail({ signedIn: true, userId: "9" }), {}, NOW).viewer
		).toBeNull();
		expect(
			hqFromDetail(
				detail({ rank: "officer", signedIn: true, userId: "2" }),
				{},
				NOW
			).viewer
		).toEqual({ rank: "officer", userId: "2" });
	});
});

describe("the HQ carries the weekly parts it is given", () => {
	const player: HqPlayer = {
		avatar: "",
		name: "Player 2",
		steamId: "s2",
		userId: "2",
	};
	const weekly: HqWeekly = {
		activity: [{ at: iso(NOW - HOUR), id: "a1", kind: "joined", player }],
		contracts: [],
		offer: null,
		rival: null,
		season: { endsAt: iso(NOW + 40 * 24 * HOUR), name: "Winter Season" },
		standing: null,
		trophies: [
			{
				id: "t1",
				kind: "week-1",
				label: "Week 48",
				note: "1st of 12",
				wonAt: iso(NOW - 48 * HOUR),
			},
		],
		week: {
			endsAt: "2026-12-07T00:00:00.000Z",
			number: 49,
			startsAt: "2026-11-30T00:00:00.000Z",
		},
	};
	const weekOf = (points: number, countsFrom: string | null): MemberWeek => ({
		countsFrom,
		daysPlayed: [true, false, true, false, false, false, false],
		lastPlayedAt: iso(NOW - 3 * HOUR),
		points,
		streakWeeks: 2,
	});
	const memberWeeks = new Map<string, MemberWeek>([
		["1", weekOf(120, null)],
		["2", weekOf(340, null)],
		["3", weekOf(0, iso(NOW + 22 * HOUR))],
	]);
	const hq = hqFromDetail(
		detail(),
		{ ...weekly, guildXp: 4200, memberWeeks },
		NOW
	);

	test("every weekly part arrives unchanged", () => {
		for (const key of WEEKLY_KEYS) {
			expect(hq[key]).toEqual(weekly[key]);
		}
		expect(hq.guild.xp).toBe(4200);
	});

	test("each member gets their own week", () => {
		for (const m of hq.members) {
			expect(m.week).toBe(memberWeeks.get(m.player.userId));
		}
		expect(weekMembers(hq.members)).toHaveLength(3);
	});

	test("a week for only some members is not a week for the guild", () => {
		const some = hqFromDetail(
			detail(),
			{ memberWeeks: new Map([["1", weekOf(10, null)]]) },
			NOW
		);
		expect(weekMembers(some.members)).toBeNull();
	});
});
