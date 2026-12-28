import { describe, expect, test } from "bun:test";
import type { MapSort } from "@hype/contracts/maps-limits";
import { renderToStaticMarkup } from "react-dom/server";

import { MapCard } from "./map-card";

const card = (
	{
		total,
		month = 0,
		week = 0,
	}: { total: number; month?: number; week?: number },
	sort?: MapSort
) =>
	renderToStaticMarkup(
		<MapCard
			map={{
				addedAt: null,
				allTimeSeconds: total,
				cover: null,
				creators: [],
				last30: { peakPlayers: 0, secondsPlayed: month, uniquePlayers: 0 },
				mode: "slender",
				name: "slender_hellfire_b1c",
				playersNow: 0,
				rating: { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] },
				rotationServers: 0,
				serversNow: 0,
				title: "Hellfire",
				updatedAt: null,
				versions: [],
				weekSeconds: week,
			}}
			sort={sort}
		/>
	);

describe("the play time on a map's card", () => {
	test("a map without any says so in every order", () => {
		for (const sort of [undefined, "week", "alltime"] as const) {
			const html = card({ total: 0 }, sort);
			expect(html).toContain("No play recorded yet");
			expect(html).not.toContain("0 h");
		}
	});

	test("a map not played lately names the time", () => {
		expect(card({ total: 7200 })).toContain("No play in 30 days");
		expect(card({ total: 7200 }, "week")).toContain("No play in 7 days");
		expect(card({ total: 7200 }, "alltime")).toContain("2 h");
	});

	test("a played map shows its hours", () => {
		const html = card({ month: 3600, total: 7200 });
		expect(html).toContain("1 h");
		expect(html).toContain("in 30 days");
		expect(html).not.toContain("No play");
	});
});
