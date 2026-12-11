/// <reference types="bun" />
// The leaderboard scope in the URL (?region= / ?country=).
//   cd apps/web && bun test src/components/stats/board-scope.test.ts
import { describe, expect, test } from "bun:test";

import type { BoardScope, PlayerStanding } from "@hype/contracts/stats-regions";

import {
	boardHref,
	filterCountries,
	placeCountries,
	readBoardScope,
	scopeName,
	scopeSuffix,
	standingOnBoard,
} from "./board-scope";

describe("readBoardScope", () => {
	test("no params is the Global board", () => {
		expect(readBoardScope({})).toEqual({});
		expect(readBoardScope({ country: "", region: "" })).toEqual({});
	});

	test("a region id, in any case", () => {
		expect(readBoardScope({ region: "sea" })).toEqual({ region: "sea" });
		expect(readBoardScope({ region: " EU " })).toEqual({ region: "eu" });
		expect(readBoardScope({ region: ["na", "eu"] })).toEqual({ region: "na" });
	});

	test("a country code, in any case", () => {
		expect(readBoardScope({ country: "SG" })).toEqual({ country: "SG" });
		expect(readBoardScope({ country: "sg" })).toEqual({ country: "SG" });
		expect(readBoardScope({ country: ["de"] })).toEqual({ country: "DE" });
	});

	test("a valid country wins over a region", () => {
		expect(readBoardScope({ country: "SG", region: "eu" })).toEqual({
			country: "SG",
		});
		expect(readBoardScope({ country: "ZZ", region: "eu" })).toEqual({
			region: "eu",
		});
	});

	test("unknown values fall back to Global", () => {
		expect(readBoardScope({ region: "us" })).toEqual({});
		expect(readBoardScope({ region: "europe" })).toEqual({});
		expect(readBoardScope({ country: "ZZ" })).toEqual({});
		expect(readBoardScope({ country: "Singapore" })).toEqual({});
		expect(readBoardScope({ country: "<script>" })).toEqual({});
	});
});

describe("boardHref", () => {
	test("builds shareable links", () => {
		expect(boardHref("/leaderboards", {})).toBe("/leaderboards");
		expect(boardHref("/leaderboards", { region: "sea" })).toBe(
			"/leaderboards?region=sea"
		);
		expect(boardHref("/leaderboards/casino", { country: "SG" })).toBe(
			"/leaderboards/casino?country=SG"
		);
	});

	test("round-trips through readBoardScope", () => {
		for (const scope of [{}, { region: "oce" as const }, { country: "BR" }]) {
			const url = new URL(boardHref("/leaderboards", scope), "http://x");
			expect(
				readBoardScope({
					country: url.searchParams.get("country") ?? undefined,
					region: url.searchParams.get("region") ?? undefined,
				})
			).toEqual(scope);
		}
	});
});

describe("scope names", () => {
	const global: BoardScope = { kind: "global", players: 10 };
	const region: BoardScope = {
		kind: "region",
		players: 4,
		region: { id: "sea", name: "Southeast Asia" },
	};
	const country: BoardScope = {
		country: { code: "SG", name: "Singapore" },
		kind: "country",
		players: 2,
		region: { id: "sea", name: "Southeast Asia" },
	};

	test("name and suffix", () => {
		expect(scopeName(global)).toBe("Global");
		expect(scopeName(region)).toBe("Southeast Asia");
		expect(scopeName(country)).toBe("Singapore");
		expect(scopeSuffix(global)).toBe("");
		expect(scopeSuffix(region)).toBe(" in Southeast Asia");
		expect(scopeSuffix(country)).toBe(" in Singapore");
	});

	const standing = (
		over: Partial<Pick<PlayerStanding, "country" | "region">> = {}
	): PlayerStanding => {
		const at: Pick<PlayerStanding, "country" | "region"> = {
			country: { code: "SG", name: "Singapore" },
			region: { id: "sea", name: "Southeast Asia" },
			...over,
		};
		return {
			...at,
			ranking: {
				country: at.country ? { rank: 2, total: 20 } : null,
				overall: { rank: 300, total: 9000 },
				region: at.region ? { rank: 12, total: 400 } : null,
			},
			score: 1234,
			steamId: "76561198000000001",
		};
	};

	test("the viewer's rank on the board they belong to", () => {
		expect(standingOnBoard(global, standing())).toEqual({
			elsewhere: null,
			rank: { rank: 300, total: 9000 },
		});
		expect(standingOnBoard(region, standing()).rank).toEqual({
			rank: 12,
			total: 400,
		});
		expect(standingOnBoard(country, standing()).rank).toEqual({
			rank: 2,
			total: 20,
		});
	});

	test("on another region's or country's board: where they are ranked instead", () => {
		const european = standing({
			country: { code: "DE", name: "Germany" },
			region: { id: "eu", name: "Europe" },
		});
		expect(standingOnBoard(region, european)).toEqual({
			elsewhere: {
				label: "Europe",
				scope: { region: "eu" },
				text: "You are ranked in Europe, not on this board.",
			},
			rank: null,
		});
		expect(standingOnBoard(country, european)).toEqual({
			elsewhere: {
				label: "Germany",
				scope: { country: "DE" },
				text: "You are ranked in Germany, not on this board.",
			},
			rank: null,
		});
	});

	test("no country on the profile: the Global board only", () => {
		const nobody = standing({ country: null, region: null });
		expect(standingOnBoard(global, nobody).rank).toEqual({
			rank: 300,
			total: 9000,
		});
		for (const scope of [region, country]) {
			const view = standingOnBoard(scope, nobody);
			expect(view.rank).toBeNull();
			expect(view.elsewhere?.scope).toEqual({});
			expect(view.elsewhere?.label).toBe("Global");
		}
	});
});

describe("country picker and standings helpers", () => {
	const countries = [
		{ code: "SG", name: "Singapore", players: 40 },
		{ code: "DE", name: "Germany", players: 25 },
		{ code: "GE", name: "Georgia", players: 3 },
	];

	test("filters by name, or by the exact code", () => {
		expect(filterCountries(countries, "")).toEqual(countries);
		expect(filterCountries(countries, "  ").length).toBe(3);
		expect(filterCountries(countries, "ger").map((c) => c.code)).toEqual([
			"DE",
		]);
		expect(filterCountries(countries, "GE").map((c) => c.code)).toEqual([
			"DE",
			"GE",
		]);
		expect(filterCountries(countries, "sg").map((c) => c.code)).toEqual(["SG"]);
		expect(filterCountries(countries, "atlantis")).toEqual([]);
	});

	test("ranks countries by total XP, players or average XP", () => {
		const rows = [
			{ averageScore: 10, name: "Big", players: 100, score: 1000 },
			{ averageScore: 400, name: "Small", players: 2, score: 800 },
			{ averageScore: 10, name: "Also", players: 50, score: 500 },
		];
		const order = (by: "score" | "players" | "averageScore") =>
			placeCountries(rows, by).map((r) => `${r.place} ${r.name}`);
		expect(order("score")).toEqual(["1 Big", "2 Small", "3 Also"]);
		expect(order("players")).toEqual(["1 Big", "2 Also", "3 Small"]);
		// Level on average XP: by name.
		expect(order("averageScore")).toEqual(["1 Small", "2 Also", "3 Big"]);
		// The input order is left alone.
		expect(rows.map((r) => r.name)).toEqual(["Big", "Small", "Also"]);
	});
});
