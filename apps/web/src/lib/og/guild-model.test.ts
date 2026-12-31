/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type {
	GuildEvent,
	GuildLinkPreview,
} from "@hype/contracts/guild-social";
import type { GuildDetail } from "@hype/contracts/guilds";

import {
	guildCard,
	guildInviteCard,
	guildLogCard,
	guildResultsCard,
} from "./guild-model";

const guild: GuildDetail["guild"] = {
	color: "#ef4444",
	createdAt: "2026-02-01T00:00:00.000Z",
	description: "Casual pub stompers.",
	emblem: "skull",
	guildXp: 375,
	id: "6560f0c2a1b2c3d4e5f60720",
	joinMode: "open",
	memberCap: 20,
	memberCount: 12,
	name: "Mann Co",
	owner: null,
	pattern: "stripes",
	playtimeHours: 845.5,
	position: 4,
	score: 120_400,
	season: 2,
	seasonPoints: 3400,
	seasonScore: 8400,
	seasonXp: 5000,
	tag: "MANN",
};

const detail = (over: Partial<GuildDetail["guild"]> = {}): GuildDetail => ({
	guild: { ...guild, ...over },
	members: [],
	pending: null,
	viewer: {
		canJoin: false,
		guildTag: null,
		pending: null,
		rank: null,
		signedIn: false,
		staff: { disband: false, manage: false, rename: false },
		userId: null,
	},
});

const player = (name: string) => ({
	avatar: "",
	name,
	steamId: "",
	userId: name,
});

const event = (over: Partial<GuildEvent>): GuildEvent => ({
	at: "2026-12-22T10:00:00.000Z",
	by: null,
	contract: null,
	drop: null,
	id: "1",
	kind: "joined",
	medal: null,
	player: player("Heavy"),
	via: null,
	...over,
});

describe("guildCard", () => {
	test("shows the banner, the description and the season standing", () => {
		expect(guildCard(detail())).toEqual({
			alt: "[MANN] Mann Co, a player guild on titan.tf: 12 members, #4 in Season 2",
			art: {
				flag: {
					color: "#ef4444",
					emblem: "skull",
					guildXp: 375,
					id: "6560f0c2a1b2c3d4e5f60720",
					name: "Mann Co",
					pattern: "stripes",
					tag: "MANN",
				},
				kind: "flag",
			},
			facts: [
				{ label: "Members", value: "12" },
				{ label: "Season rank", value: "#4" },
				{ label: "Season score", value: "8,400" },
			],
			kind: "Guild",
			text: "Casual pub stompers.",
			title: "[MANN] Mann Co",
		});
	});

	test("leaves out a rank nobody scored for and an empty description", () => {
		const card = guildCard(
			detail({ description: " ", score: 0, seasonScore: 0 })
		);
		expect(card.facts).toEqual([{ label: "Members", value: "12" }]);
		expect(card.text).toBeNull();
	});
});

describe("guildLogCard", () => {
	test("repeats the latest three lines and leaves out who left", () => {
		const item = {
			id: "1",
			image: "",
			name: "#ff0000Scattergun",
			quality: "legendary",
			type: "Weapon",
		};
		const card = guildLogCard(detail(), [
			event({ kind: "left", player: player("Spy") }),
			event({ drop: { how: "unbox", item }, kind: "drop" }),
			event({ kind: "contract_done", player: null }),
			event({ player: player("<#ef8141>Medic") }),
			event({ kind: "promoted", player: player("Scout") }),
			event({ kind: "founded", player: player("Sniper") }),
		]);
		expect(card.text).toBe(
			"Heavy unboxed Legendary Scattergun. Medic joined the guild. Scout is now an Officer."
		);
		expect(card.facts?.[1]).toEqual({ label: "Latest", value: "22 Dec" });
		expect(card.title).toBe("Latest from [MANN] Mann Co");
	});

	test("what only members see stays out", () => {
		const card = guildLogCard(detail(), [
			event({ kind: "picked" }),
			event({ kind: "contract_done" }),
			event({ kind: "post_removed" }),
			event({ kind: "kicked" }),
			event({ kind: "demoted" }),
		]);
		expect(card.text).toBeNull();
	});

	test("an empty log still shows the guild", () => {
		const card = guildLogCard(detail(), []);
		expect(card.text).toBeNull();
		expect(card.facts).toHaveLength(2);
	});
});

describe("guildResultsCard", () => {
	test("shows the season everyone may see", () => {
		const card = guildResultsCard(detail());
		expect(card.title).toBe("[MANN] Mann Co in Season 2");
		expect(card.facts).toEqual([
			{ label: "Season rank", value: "#4" },
			{ label: "Season score", value: "8,400" },
			{ label: "Contract points", value: "3,400" },
		]);
	});

	test("says so before the first score", () => {
		const card = guildResultsCard(detail({ season: null, seasonScore: 0 }));
		expect(card.title).toBe("[MANN] Mann Co");
		expect(card.text).toBe("No season score yet.");
	});
});

describe("guildInviteCard", () => {
	const NOW = Date.parse("2026-12-23T00:00:00.000Z");
	const link = (over: Partial<GuildLinkPreview> = {}): GuildLinkPreview => ({
		expiresAt: "2026-12-30T00:00:00.000Z",
		guild,
		usesLeft: null,
		viewer: { guildTag: null, signedIn: false },
		...over,
	});

	test("asks to join and counts the open seats", () => {
		const card = guildInviteCard(link(), NOW);
		expect(card?.title).toBe("Join [MANN] Mann Co");
		expect(card?.facts).toEqual([
			{ label: "Members", value: "12" },
			{ label: "Open seats", value: "8" },
		]);
	});

	test("an ended or used-up invite has no card", () => {
		const ended = link({ expiresAt: "2026-12-22T00:00:00.000Z" });
		expect(guildInviteCard(ended, NOW)).toBeNull();
		expect(guildInviteCard(link({ usesLeft: 0 }), NOW)).toBeNull();
	});
});
