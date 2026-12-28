/// <reference types="bun" />
// The waves of an opened MvM run.
import { expect, test } from "bun:test";
import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { RunWaveList } from "./mission-run-waves";

const steamId = "76561198000000001";

const run: Pick<MissionRunDetail, "players" | "stats" | "tries"> = {
	players: [{ finished: true, player: null, stats: { damage: 1234 }, steamId }],
	stats: ["damage"],
	tries: [
		{
			playedAt: "2026-12-20T12:00:00.000Z",
			players: [{ stats: { damage: 1234 }, steamId }],
			seconds: 61,
			wave: 1,
			won: true,
		},
	],
};

test("a closed wave says who was there, and draws no player lines", () => {
	const html = renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<RunWaveList run={run} />
		</QueryClientProvider>
	);
	expect(html).toContain("Wave 1");
	expect(html).toContain(steamId);
	expect(html).toContain("1:01");
	expect(html).not.toContain("Damage");
});
