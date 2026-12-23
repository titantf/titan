// Pure parts of the map list: live counts per map from the server views and
// a card from its sources (nothing invented where a source has nothing).
import { describe, expect, test } from "bun:test";
import { toSummary } from "./list";
import { liveByMap } from "./list-sources";
import { NO_PLAY } from "./list-stats";
import { EMPTY_RATING } from "./rating";

type Views = Parameters<typeof liveByMap>[0];

const view = (map: string, players: number, bots: number) =>
	({ state: { bots, map, players } }) as unknown as Views[number];

describe("liveByMap", () => {
	test("humans and servers per map, any case; dead servers left out", () => {
		const live = liveByMap([
			view("cp_badlands", 20, 2),
			view("CP_Badlands", 4, 0),
			view("koth_viaduct", 3, 5),
			{ state: null } as unknown as Views[number],
		]);
		expect(live.get("cp_badlands")).toEqual({
			players: 24,
			rotation: 0,
			servers: 2,
		});
		// The live count is people only: bots take nothing off it (#1526).
		expect(live.get("koth_viaduct")).toEqual({
			players: 3,
			rotation: 0,
			servers: 1,
		});
		expect(live.size).toBe(2);
	});

	test("a running Workshop map counts for the map of its name", () => {
		const live = liveByMap([view("workshop/pl_polar.ugc123", 9, 1)]);
		expect([...live]).toEqual([
			["pl_polar", { players: 9, rotation: 0, servers: 1 }],
		]);
	});

	test("servers with the map in rotation, counted once per server", () => {
		const live = liveByMap([view("cp_badlands", 5, 0)], [
			{
				groups: [
					{ maps: ["cp_badlands", "koth_viaduct"], name: "A" },
					{ maps: ["CP_Badlands"], name: "B" },
				],
			},
			{ groups: [{ maps: ["koth_viaduct"], name: "" }] },
		] as unknown as Parameters<typeof liveByMap>[1]);
		expect(live.get("cp_badlands")).toEqual({
			players: 5,
			rotation: 1,
			servers: 1,
		});
		expect(live.get("koth_viaduct")).toEqual({
			players: 0,
			rotation: 2,
			servers: 0,
		});
	});
});

describe("toSummary", () => {
	const map = {
		addedAt: new Date("2026-03-01T00:00:00Z"),
		id: "65f000000000000000000001",
		name: "pl_upward_rc2",
		thumbnailUrl: "https://media.example/upward.jpg",
	};

	test("a map with no record, play or live server", () => {
		const card = toSummary(map, undefined, undefined, undefined);
		expect(card.title).toBe("Upward");
		expect(card.mode).toBe("pl");
		expect(card.rating).toEqual(EMPTY_RATING);
		expect(card.last30).toEqual(NO_PLAY);
		expect(card.creators).toEqual([]);
		expect([card.playersNow, card.serversNow]).toEqual([0, 0]);
		expect(card.cover).toMatchObject({
			height: 0,
			kind: "upload",
			url: "https://media.example/upward.jpg",
			width: 0,
		});
	});

	test("a menu picture says what it is", () => {
		const menu = "https://media.example/maps/pl_upward_rc2/1a/menu.webp";
		const card = toSummary(
			{ ...map, thumbnailUrl: menu },
			undefined,
			undefined,
			undefined
		);
		expect(card.cover).toMatchObject({ kind: "menu", url: menu });
	});

	test("record facts, play numbers and live counts win", () => {
		const cover = {
			camera: "spawn",
			height: 1080,
			id: "shot-1",
			kind: "spectator" as const,
			takenAt: "2026-04-01T00:00:00.000Z",
			tint: "#334455",
			url: "https://media.example/shot.webp",
			width: 1920,
		};
		const card = toSummary(
			map,
			{
				cover,
				creators: [{ name: "Maker", profileUrl: null, steamId: null }],
				mode: "plr",
				rating: { average: 4, count: 1, distribution: [0, 0, 0, 1, 0] },
				title: "Upward Bound",
			},
			{ peakPlayers: 24, secondsPlayed: 7200, uniquePlayers: 31 },
			{ players: 12, servers: 1 }
		);
		expect(card).toMatchObject({
			cover,
			last30: { peakPlayers: 24, secondsPlayed: 7200, uniquePlayers: 31 },
			mode: "plr",
			playersNow: 12,
			serversNow: 1,
			title: "Upward Bound",
		});
		expect(card.rating.count).toBe(1);
	});
});
