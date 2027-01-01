/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { GuildEvent } from "@hype/contracts/guild-social";
import type { GuildSummary } from "@hype/contracts/guilds";

import { activityFrom } from "./activity-from";
import { boardFromList } from "./board-from-list";

const day = (n: number) => new Date(Date.UTC(2026, 11, n)).toISOString();

const player = (userId: string): GuildEvent["player"] => ({
	avatar: "",
	name: `Player ${userId}`,
	steamId: `s${userId}`,
	userId,
});

const event = (
	id: string,
	kind: GuildEvent["kind"],
	extra: Partial<GuildEvent> = {}
): GuildEvent => ({
	at: day(1),
	by: null,
	contract: null,
	drop: null,
	id,
	kind,
	medal: null,
	player: player("1"),
	via: null,
	...extra,
});

describe("the guild log's lines from the API", () => {
	test("keeps the server's order and says who and what", () => {
		const log = activityFrom([
			event("c", "kicked", { by: player("2") }),
			event("b", "picked", { contract: "Cart Pushers" }),
			event("a", "joined", { by: player("2"), via: "invite" }),
		]);
		expect(log.map((e) => e.id)).toEqual(["c", "b", "a"]);
		expect(log[0]).toMatchObject({ by: { name: "Player 2" }, kind: "kicked" });
		expect(log[1]).toMatchObject({ contract: "Cart Pushers" });
		expect(log[2]).toMatchObject({ kind: "joined", via: "invite" });
	});

	test("a finished contract is a medal line without a player", () => {
		expect(
			activityFrom([
				event("m", "contract_done", {
					contract: "Cart Pushers",
					medal: "gold",
					player: null,
				}),
			])
		).toEqual([
			{
				at: day(1),
				contract: "Cart Pushers",
				id: "m",
				kind: "medal",
				medal: "gold",
			},
		]);
	});

	test("a guild giveaway says who started or won which one", () => {
		const giveaway = { number: 12, title: "Keys for all" };
		const log = activityFrom([
			event("w", "giveaway_won", { giveaway, player: player("2") }),
			event("s", "giveaway", { giveaway }),
			event("x", "giveaway"),
		]);
		expect(log.map((e) => e.id)).toEqual(["w", "s"]);
		expect(log[0]).toMatchObject({
			giveaway,
			kind: "giveaway_won",
			player: { name: "Player 2" },
		});
		expect(log[1]).toMatchObject({ giveaway, kind: "giveaway" });
	});

	test("items for the prize pool are named", () => {
		const log = activityFrom([
			event("p", "pool_added", { items: ["Fancy Hat", "Scarf"] }),
			event("q", "pool_added"),
		]);
		expect(log).toHaveLength(1);
		expect(log[0]).toMatchObject({
			items: ["Fancy Hat", "Scarf"],
			kind: "pool_added",
		});
	});

	test("a line with a part missing is left out", () => {
		expect(
			activityFrom([
				event("a", "left", { player: null }),
				event("b", "picked"),
				event("c", "drop"),
				event("d", "contract_done", { contract: "Cart Pushers" }),
			])
		).toEqual([]);
	});

	test("a level says what it unlocked, and none without its number", () => {
		const [line] = activityFrom([event("l", "level", { level: 7 })]);
		expect(line).toMatchObject({
			kind: "level",
			level: 7,
			unlock: "Gold banner trim",
		});
		expect(activityFrom([event("m", "level")])).toEqual([]);
	});

	test("a rare find carries its item", () => {
		const item = {
			id: "i1",
			image: "",
			name: "Frying Pan",
			quality: "Legendary",
			type: "weapon",
		};
		expect(
			activityFrom([event("d", "drop", { drop: { how: "unbox", item } })])[0]
		).toMatchObject({ how: "unbox", item: { name: "Frying Pan" } });
	});
});

const guild = (id: string, position: number | null): GuildSummary => ({
	color: "#6366f1",
	createdAt: day(1),
	emblem: "star",
	guildXp: 3500,
	id,
	joinMode: "open",
	memberCap: 25,
	memberCount: 7,
	name: `Guild ${id}`,
	pattern: "border",
	playtimeHours: 40.4,
	position,
	score: 9000,
	season: 1,
	seasonPoints: 2,
	seasonScore: 3000,
	seasonXp: 1000,
	tag: id.toUpperCase(),
});

describe("the board from the guild list", () => {
	test("rows carry the API's numbers and no weekly part", () => {
		const { mine, rows } = boardFromList([guild("a", 1)], guild("b", 9));
		expect(rows[0]).toMatchObject({
			hours: 40.4,
			memberCount: 7,
			position: 1,
			score: 3000,
			seats: 25,
		});
		// The flag carries what the banner and the tag are drawn from.
		expect(rows[0]?.guild).toMatchObject({ guildXp: 3500, pattern: "border" });
		for (const key of ["counted", "level", "positionYesterday"]) {
			expect(key in (rows[0] ?? {})).toBe(false);
		}
		expect(mine?.position).toBe(9);
	});

	test("the all-time board shows lifetime XP; your guild keeps a place only when listed", () => {
		const off = boardFromList([guild("a", 1)], guild("b", 9), "all");
		expect(off.rows[0]?.score).toBe(9000);
		expect(off.mine?.position).toBeNull();
		const on = boardFromList(
			[guild("a", 1), guild("b", 2)],
			guild("b", 9),
			"all"
		);
		expect(on.mine?.position).toBe(2);
	});

	test("search results have no place and are kept", () => {
		const { mine, rows } = boardFromList([guild("a", null)], null);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.position).toBeNull();
		expect(mine).toBeNull();
	});
});
