// The numbers at the top of a run's page.
import { expect, test } from "bun:test";
import type { MissionRunDetail } from "@hype/contracts/mission-runs";
import { renderToStaticMarkup } from "react-dom/server";

import { RunFacts } from "./mission-run-facts";

const run: MissionRunDetail = {
	completedAt: "2026-12-20T12:00:00.000Z",
	id: "a".repeat(24),
	lostTries: 0,
	mission: { id: "mvm_x", map: "mvm_x", name: "X", tier: "normal" },
	mode: "normal",
	players: [],
	seconds: 300,
	stats: [],
	status: "ranked",
	teamSize: 2,
	tries: [],
};

test("a run says its place on the board, as the lists do", () => {
	const html = renderToStaticMarkup(<RunFacts run={{ ...run, rank: 3 }} />);
	expect(html).toContain("Rank");
	expect(html).toContain("#3");
});

test("a run without a place says nothing of it", () => {
	expect(renderToStaticMarkup(<RunFacts run={run} />)).not.toContain("Rank");
});

test("no fact is alone in the last row of a tablet", () => {
	// Time, Finished, Mode, Team; then Rank makes five.
	expect(renderToStaticMarkup(<RunFacts run={run} />)).toContain(
		"sm:grid-cols-4"
	);
	expect(
		renderToStaticMarkup(<RunFacts run={{ ...run, rank: 3 }} />)
	).toContain("sm:grid-cols-3");
});
