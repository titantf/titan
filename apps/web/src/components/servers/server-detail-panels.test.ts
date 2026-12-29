/// <reference types="bun" />
import { expect, test } from "bun:test";

import { statsPoints } from "./server-detail-panels";

test("a chart's days read as dates, its hours as times", () => {
	const points = statsPoints(
		{
			allTime: [{ day: "2026-12-18", players: 24 }],
			last24h: [{ date: "2026-12-18T15:04:00Z", players: 12 }],
		},
		false
	);
	expect(points.allTime).toEqual([{ label: "Dec 18, 2026", value: 24 }]);
	expect(points.last24h).toEqual([{ label: "15:04 UTC", value: 12 }]);
});
