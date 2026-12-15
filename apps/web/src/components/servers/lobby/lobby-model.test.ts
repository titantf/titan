import { describe, expect, test } from "bun:test";

import { places, toRows } from "../browser-model";
import { ids, ok, player, readings, server } from "../server-fixtures";
import {
	connectionSentence,
	FLANK_SLOTS,
	featuredRows,
	findSelf,
	flankPlace,
	flankSlots,
	liveCounts,
	MAX_FEATURED,
	noServer,
	scopeRows,
	stageDeck,
	topMode,
} from "./lobby-model";

describe("featured carousel", () => {
	const rows = toRows(
		[
			server(1, { people: 20 }),
			server(2, { featured: true, people: 2 }),
			server(3, { dailyRaid: true, people: 5 }),
			server(4, { featured: true, people: 9 }),
			server(5, { offline: true, featured: true }),
			server(6, { people: 0 }),
			server(7, { people: 12 }),
			server(8, { people: 1 }),
		],
		readings({ SG: ok(20) })
	);

	test("staff featured, then the daily raid, then the busiest", () => {
		expect(ids(featuredRows(rows))).toEqual(["4", "2", "3", "1", "7"]);
	});

	test("never an offline server, never more than five", () => {
		const many = toRows(
			Array.from({ length: 9 }, (_, i) => server(i + 1, { people: i })),
			new Map()
		);
		expect(featuredRows(many)).toHaveLength(MAX_FEATURED);
		expect(ids(featuredRows(rows))).not.toContain("5");
	});

	test("empty servers fill in when nobody plays anywhere", () => {
		const quiet = toRows([server(1), server(2)], new Map());
		expect(featuredRows(quiet)).toHaveLength(2);
	});

	test("nothing online: no carousel", () => {
		const down = toRows([server(1, { offline: true })], new Map());
		expect(featuredRows(down)).toEqual([]);
	});
});

describe("stage deck after a pick", () => {
	const rows = toRows(
		[1, 2, 3, 4, 5, 6].map((n) => server(n, { people: 10 - n })),
		new Map()
	);
	const featured = featuredRows(rows);

	test("no pick: the carousel as it is, from the start", () => {
		expect(stageDeck(featured, null)).toEqual({ at: 0, rows: featured });
	});

	test("a pick the carousel holds: it stops on it", () => {
		const picked = rows[2] ?? null;
		const deck = stageDeck(featured, picked);
		expect(deck.at).toBe(2);
		expect(ids(deck.rows)).toEqual(ids(featured));
	});

	test("a pick from outside leads, and the deck keeps its size", () => {
		const picked = rows[5] ?? null;
		const deck = stageDeck(featured, picked);
		expect(deck.at).toBe(0);
		expect(ids(deck.rows)).toEqual(["6", "1", "2", "3", "4"]);
	});
});

describe("you and your squad", () => {
	const me = player("me", { className: "medic", team: "blu" });
	const servers = [
		server(1, {
			players: [
				player("a", { sessionMinutes: 5 }),
				player("spec", { sessionMinutes: 99, team: "spectator" }),
				me,
				player("b", { sessionMinutes: 40 }),
				player("c", { sessionMinutes: 20 }),
			],
		}),
		server(2),
	];

	test("finds the server the player is on", () => {
		expect(findSelf(servers, "me")?.server.id).toBe("1");
		expect(findSelf(servers, "nobody")).toBeNull();
		expect(findSelf(servers, null)).toBeNull();
	});

	test("flanks: never you, teams before spectators, longest there first", () => {
		const [first = null] = servers;
		const slots = flankSlots(first, "me");
		expect(slots).toHaveLength(FLANK_SLOTS);
		expect(slots.map((p) => p?.steamId)).toEqual(["b", "c", "a", "spec"]);
	});

	test("fewer people: the rest are open slots", () => {
		const slots = flankSlots(server(3, { players: [player("solo")] }), "me");
		expect(slots.map((p) => p?.steamId ?? null)).toEqual([
			"solo",
			null,
			null,
			null,
		]);
		expect(flankSlots(null, "me")).toEqual([null, null, null, null]);
	});

	test("slots alternate sides, inner pair first", () => {
		expect([0, 1, 2, 3].map(flankPlace)).toEqual([
			{ outer: false, side: "left" },
			{ outer: false, side: "right" },
			{ outer: true, side: "left" },
			{ outer: true, side: "right" },
		]);
	});
});

describe("scope", () => {
	const rows = toRows(
		[
			server(1),
			server(2, { code: "DE", region: "EU" }),
			server(3, { code: "FR", region: "EU" }),
		],
		new Map()
	);
	const none = { place: "", region: "", sections: [] };

	test("every server, a legacy region page, a picked place", () => {
		expect(ids(scopeRows(rows, none))).toEqual(["1", "2", "3"]);
		expect(ids(scopeRows(rows, { ...none, region: "eu" }))).toEqual(["2", "3"]);
		expect(ids(scopeRows(rows, { ...none, place: "DE" }))).toEqual(["2"]);
	});

	test("dev: the servers the API lists behind the newest version", () => {
		const sections = [
			{ key: "dev", serverIds: [rows[2]?.server.serverId ?? ""], title: "" },
		];
		expect(ids(scopeRows(rows, { ...none, region: "dev", sections }))).toEqual([
			"3",
		]);
	});
});

describe("the ping line", () => {
	test("names the nearest place and its grade once timed", () => {
		const timed = places(
			toRows(
				[server(1), server(2, { code: "DE" })],
				readings({ DE: ok(180), SG: ok(38) })
			)
		);
		expect(connectionSentence(timed)).toBe(
			"Your connection to Singapore is great, 38 ms."
		);
		const untimed = places(toRows([server(1)], new Map()));
		expect(connectionSentence(untimed)).toBeNull();
		expect(connectionSentence([])).toBeNull();
	});
});

describe("nothing online", () => {
	test("the stage shows the cover of the mode most servers run", () => {
		const rows = toRows(
			[
				server(1, { offline: true, tags: ["Dodgeball"] }),
				server(2, { offline: true, tags: ["Dodgeball"] }),
				server(3, { offline: true, tags: ["VSH"] }),
			],
			new Map()
		);
		expect(topMode(rows)).toBe("dodgeball");
		expect(topMode([])).toBe("classic");
	});

	test("live numbers count people on servers that are up", () => {
		const rows = toRows(
			[
				server(1, { connecting: 1, people: 4 }),
				server(2, { offline: true }),
				server(3),
			],
			new Map()
		);
		expect(liveCounts(rows)).toEqual({ players: 5, servers: 2 });
	});
});

describe("noServer", () => {
	const rows = toRows(
		[
			server(1, { code: "HK", region: "HK" }),
			server(2, { code: "SG", offline: true }),
		],
		new Map()
	);
	const known = { statusKnown: true };

	test("a region page speaks for its region and counts the others", () => {
		expect(noServer(rows, { ...known, region: "asia" })).toEqual({
			elsewhere: 1,
			line: "No server is up in Southeast Asia right now",
			statusKnown: true,
		});
		expect(noServer(rows, { ...known, region: "uk" }).line).toBe(
			"No server is up in the United Kingdom right now"
		);
	});

	test("the main page speaks for all of Titan", () => {
		expect(noServer([], { ...known, region: "" })).toMatchObject({
			elsewhere: 0,
			line: "No server is up right now",
		});
	});

	test("a stopped status check never says that servers are down", () => {
		for (const region of ["", "hk", "dev"]) {
			expect(noServer([], { region, statusKnown: false }).line).toBe(
				"Server status is not updating right now"
			);
		}
	});
});
