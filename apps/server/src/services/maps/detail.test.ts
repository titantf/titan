// Pure parts of a map's page (GET /api/maps/:name): the sums behind its
// numbers, the hour means, the days, the class rows, the people and the
// record parts. Nothing is made up where a source has nothing.
import { describe, expect, test } from "bun:test";
import { Types } from "mongoose";

import { recordRows, topPlayerRows } from "./detail-people";
import { recordParts } from "./detail-record";
import {
	classStats,
	dailyPlay,
	hourMeans,
	hourSlots,
	type MapDayRow,
	mapTotals,
	NO_JOINS,
	sumEvents,
	sumSamples,
} from "./detail-totals";
import type { ShotRow } from "./list-sources";

const rows: MapDayRow[] = [
	{
		captures: 4,
		classes: {
			medic: { deaths: 1, kills: 0, seconds: 600 },
			scout: { deaths: 2, kills: 5, seconds: 1200 },
		},
		day: "2026-10-01",
		deaths: 9,
		kills: 7,
		roundSeconds: 600,
		rounds: 2,
		wins: { blu: 1, red: 1 },
	},
	{
		classes: { scout: { kills: 1, seconds: 300 } },
		day: "2026-12-01",
		kills: 1,
		roundSeconds: 300,
		rounds: 1,
		wins: { stalemate: 1 },
	},
];

describe("sums and totals", () => {
	test("sumEvents adds every row, or the rows from a day on", () => {
		expect(sumEvents(rows)).toEqual({
			captures: 4,
			deaths: 9,
			kills: 8,
			roundSeconds: 900,
			rounds: 3,
			untimedRounds: 0,
			wins: { blu: 1, red: 1, stalemate: 1 },
		});
		expect(sumEvents(rows, "2026-11-07").rounds).toBe(1);
		expect(sumEvents([]).wins).toEqual({ blu: 0, red: 0, stalemate: 0 });
	});

	test("sumSamples keeps the highest sample and adds the seconds", () => {
		const days = [
			{ day: "2026-10-01", peak: 20, seconds: 3600 },
			{ day: "2026-12-01", peak: 8, seconds: 600 },
		];
		expect(sumSamples(days)).toEqual({ peak: 20, seconds: 4200 });
		expect(sumSamples(days, "2026-11-07")).toEqual({ peak: 8, seconds: 600 });
		expect(sumSamples([])).toEqual({ peak: 0, seconds: 0 });
	});

	test("mapTotals: mean round from recorded rounds only, 0 without", () => {
		const totals = mapTotals(
			sumEvents(rows),
			{ peak: 20, seconds: 4200 },
			{ players: 3, sessions: 5 }
		);
		expect(totals).toMatchObject({
			peakPlayers: 20,
			roundSecondsAvg: 300,
			rounds: 3,
			secondsPlayed: 4200,
			sessions: 5,
			uniquePlayers: 3,
		});
		expect(
			mapTotals(sumEvents([]), { peak: 0, seconds: 0 }, NO_JOINS)
				.roundSecondsAvg
		).toBe(0);
		// Three of these four rounds ended without a length.
		const some = [
			{ day: "2026-12-14", roundSeconds: 94, rounds: 4, untimedRounds: 3 },
		];
		expect(
			mapTotals(sumEvents(some), { peak: 0, seconds: 0 }, NO_JOINS)
				.roundSecondsAvg
		).toBe(94);
	});
});

describe("classStats", () => {
	test("all time, TF2's order, classes never seen left out", () => {
		expect(classStats(rows)).toEqual([
			{ class: "scout", deaths: 2, kills: 6, secondsPlayed: 1500 },
			{ class: "medic", deaths: 1, kills: 0, secondsPlayed: 600 },
		]);
		expect(classStats([{ day: "2026-12-01" }])).toEqual([]);
	});
});

describe("hour means", () => {
	const since = new Date("2026-11-08T00:00:00Z");
	const now = new Date("2026-12-07T10:12:00Z");

	test("slots: 29 whole days, then today's hours so far", () => {
		expect(hourSlots(3, since, now)).toBe(29 * 12 + 12);
		// 10:00, 10:05 and 10:10 have begun.
		expect(hourSlots(10, since, now)).toBe(29 * 12 + 3);
		expect(hourSlots(11, since, now)).toBe(29 * 12);
	});

	test("humans of an hour over its slots; 24 values, 0 without play", () => {
		const means = hourMeans(new Map([[3, 29 * 12 + 12]]), since, now);
		expect(means).toHaveLength(24);
		expect(means[3]).toBe(1);
		expect(means.filter((m) => m > 0)).toHaveLength(1);
	});
});

describe("dailyPlay", () => {
	test("one row per day, 0 on days nobody played", () => {
		expect(
			dailyPlay(
				["2026-12-05", "2026-12-06"],
				[{ day: "2026-12-06", peak: 9, seconds: 1800 }],
				new Map([["2026-12-06", 4]])
			)
		).toEqual([
			{ day: "2026-12-05", peakPlayers: 0, secondsPlayed: 0, uniquePlayers: 0 },
			{
				day: "2026-12-06",
				peakPlayers: 9,
				secondsPlayed: 1800,
				uniquePlayers: 4,
			},
		]);
	});
});

describe("people", () => {
	const cards = new Map([
		[
			"76561198000000001",
			{ avatar: "https://avatars.example/a.jpg", name: "Ann" },
		],
		["76561198000000002", { avatar: "", name: "Bob" }],
	]);

	test("top players carry the profile's name and avatar when there is one", () => {
		const top = topPlayerRows(
			[
				{
					kills: 9,
					rounds: 4,
					seconds: 3600,
					steamId: "76561198000000001",
					wins: 2,
				},
				{
					kills: 1,
					rounds: 0,
					seconds: 60,
					steamId: "76561198000000003",
					wins: 0,
				},
			],
			cards
		);
		expect(top[0]).toEqual({
			avatarUrl: "https://avatars.example/a.jpg",
			kills: 9,
			name: "Ann",
			rounds: 4,
			secondsPlayed: 3600,
			steamId: "76561198000000001",
			wins: 2,
		});
		// No profile: no name or avatar is made up.
		expect(top[1]).toMatchObject({ avatarUrl: null, name: "" });
	});

	test("records: team records have no player", () => {
		const at = new Date("2026-12-01T12:00:00Z");
		expect(
			recordRows(
				[
					{ at, kind: "fastest-round", steamId: null, value: 95 },
					{
						at,
						kind: "most-kills-life",
						steamId: "76561198000000002",
						value: 14,
					},
				],
				cards
			)
		).toEqual([
			{ at: at.toISOString(), kind: "fastest-round", player: null, value: 95 },
			{
				at: at.toISOString(),
				kind: "most-kills-life",
				player: { avatarUrl: null, name: "Bob", steamId: "76561198000000002" },
				value: 14,
			},
		]);
	});
});

describe("recordParts", () => {
	const map = {
		addedAt: new Date("2026-03-01T00:00:00Z"),
		id: "65f000000000000000000001",
		name: "koth_lakeside_final",
		thumbnailUrl: "https://media.example/lakeside.jpg",
	};
	const shot = (kind: ShotRow["kind"]): ShotRow => ({
		_id: new Types.ObjectId(),
		camera: null,
		height: 1080,
		kind,
		mapName: "koth_lakeside_final",
		takenAt: new Date("2026-04-01T00:00:00Z"),
		tint: "#334455",
		url: `https://media.example/${kind}.webp`,
		width: 1920,
	});

	test("a map without record or pictures: the thumbnail, nothing else", () => {
		const parts = recordParts({
			entry: null,
			fastDlBaseUrl: "",
			library: true,
			map,
			shots: [],
		});
		expect(parts).toMatchObject({
			description: null,
			downloadUrl: null,
			overview: null,
			workshopId: null,
		});
		expect(parts.shots).toHaveLength(1);
		expect(parts.shots[0]?.url).toBe(map.thumbnailUrl);
	});

	test("approved pictures replace the thumbnail; the overview needs its picture", () => {
		const overview = shot("overview");
		const spectator = shot("spectator");
		const parts = recordParts({
			entry: {
				description: "  King of the hill by the lake. ",
				overview: {
					posX: -2048,
					posY: 2048,
					scale: 4,
					shotId: overview._id,
				},
				workshopId: " ",
			},
			fastDlBaseUrl: "https://fastdl.example/maps/",
			library: true,
			map,
			shots: [spectator, overview],
		});
		expect(parts.shots.map((s) => s.kind)).toEqual(["spectator", "overview"]);
		expect(parts.overview).toMatchObject({
			posX: -2048,
			posY: 2048,
			rotate: false,
			scale: 4,
			shot: { id: String(overview._id) },
		});
		expect(parts.description).toBe("King of the hill by the lake.");
		expect(parts.workshopId).toBeNull();
		expect(parts.downloadUrl).toBe(
			"https://fastdl.example/maps/koth_lakeside_final.bsp.bz2"
		);
		// Placement of a picture that is not approved: no overview.
		const hidden = recordParts({
			entry: {
				overview: { posX: 0, posY: 0, scale: 1, shotId: new Types.ObjectId() },
			},
			fastDlBaseUrl: "",
			library: false,
			map,
			shots: [spectator],
		});
		expect(hidden.overview).toBeNull();
	});

	test("pictures come in cover order, the chosen one first", () => {
		const pictures = [shot("scraped"), shot("spectator"), shot("upload")];
		const kinds = (coverId: Types.ObjectId | null) =>
			recordParts({
				entry: { coverId },
				fastDlBaseUrl: "",
				library: true,
				map,
				shots: pictures,
			}).shots.map((s) => s.kind);
		expect(kinds(null)).toEqual(["upload", "spectator", "scraped"]);
		expect(kinds(pictures[0]?._id ?? null)).toEqual([
			"scraped",
			"upload",
			"spectator",
		]);
	});

	test("only library maps link a download", () => {
		expect(
			recordParts({
				entry: null,
				fastDlBaseUrl: "https://fastdl.example/maps",
				library: false,
				map: { ...map, thumbnailUrl: "" },
				shots: [],
			})
		).toMatchObject({ downloadUrl: null, shots: [] });
	});
});
