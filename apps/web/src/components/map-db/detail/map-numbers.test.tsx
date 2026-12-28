import { describe, expect, test } from "bun:test";
import type { MapDetail, MapTotals } from "@hype/contracts/maps";
import { renderToStaticMarkup } from "react-dom/server";

import { MapNumbers } from "./map-numbers";

const totals = (rounds: number): MapTotals => ({
	captures: 0,
	deaths: 0,
	kills: 0,
	peakPlayers: 11,
	rounds,
	roundSecondsAvg: rounds > 0 ? 300 : 0,
	secondsPlayed: 36_000,
	sessions: 40,
	uniquePlayers: 25,
	wins: { blu: 0, red: rounds, stalemate: 0 },
});

const page = (
	rounds: number,
	mode: MapDetail["mode"] = "cp",
	records: MapDetail["records"] = []
) =>
	renderToStaticMarkup(
		<MapNumbers
			detail={{
				allTime: totals(rounds),
				last30Full: totals(rounds),
				mode,
				records,
			}}
		/>
	);

describe("the map in numbers", () => {
	test("a map with rounds shows them and their mean length", () => {
		const html = page(4);
		expect(html).toContain("Rounds");
		expect(html).toContain("Mean round");
		expect(html).not.toContain("Most players at once");
	});

	test("a mean shorter than the fastest round is not shown", () => {
		const fastest = (value: number): MapDetail["records"] => [
			{
				at: "2026-12-14T10:00:00.000Z",
				kind: "fastest-round",
				player: null,
				value,
			},
		];
		expect(page(4, "cp", fastest(301))).not.toContain("Mean round");
		expect(page(4, "cp", fastest(301))).toContain("Rounds");
		expect(page(4, "cp", fastest(300))).toContain("Mean round");
	});

	test("the sides of a Slender map are the survivors and the boss", () => {
		const html = page(4, "slender");
		expect(html).toContain("Survivors won 100%, The boss won 0%");
		expect(html).not.toContain("RED");
		expect(html).not.toContain("BLU");
		expect(page(4)).toContain("RED won 100%, BLU won 0%");
	});

	test("the sides of a Freak Fortress map are the players and the boss", () => {
		const html = page(4, "vsh");
		expect(html).toContain("Players won 100%, The boss won 0%");
		expect(html).not.toContain("RED");
		expect(html).not.toContain("BLU");
	});

	test("a map with joins only says how many players came", () => {
		const none = { ...totals(0), peakPlayers: 0, secondsPlayed: 0 };
		const joined = (uniquePlayers: number) =>
			renderToStaticMarkup(
				<MapNumbers
					detail={{
						allTime: { ...none, uniquePlayers },
						last30Full: { ...none, uniquePlayers: 0 },
						mode: "slender",
						records: [],
					}}
				/>
			);
		expect(joined(192)).toContain("192 players joined a server on this map.");
		expect(joined(1)).toContain("1 player joined a server on this map.");
		expect(joined(0)).not.toContain("joined");
		expect(joined(0)).toContain("No play time or rounds recorded");
	});

	test("a played map without recorded rounds never says 0 rounds", () => {
		const html = page(0);
		expect(html).not.toContain("Rounds");
		expect(html).not.toContain("Mean round");
		expect(html).toContain("Most players at once");
		expect(html).toContain("Hours played");
	});
});
