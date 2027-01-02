/// <reference types="bun" />
// "Claim all" collects the weekly rewards too: a press on one of them meanwhile
// would claim it twice, and the second answer is an error.
import { expect, test } from "bun:test";
import type { DailiesState } from "@hype/contracts/progression";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { WeeklyPlaytime } from "./weekly-playtime";

const TIER: DailiesState["weekly"][number] = {
	claimable: true,
	claimed: false,
	hours: 10,
	items: [],
	key: "w10",
	reward: "Legendary Chest",
};

/** A disabled button keeps the keyboard focus, so it says so in aria. */
const OFF = 'aria-disabled="true"';
const BUTTON = /<button[^>]*>/;
const render = (tiers: DailiesState["weekly"], busy = false) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<WeeklyPlaytime
				busy={busy}
				onClaim={() => undefined}
				tiers={tiers}
				weeklyHours={12}
			/>
		</QueryClientProvider>
	);
const claimButton = (busy: boolean) =>
	render([TIER], busy).match(BUTTON)?.[0] ?? "";

test("a weekly reward has no second press while Claim all runs", () => {
	expect(claimButton(false)).not.toContain(OFF);
	expect(claimButton(true)).toContain(OFF);
});

const AHEAD = [
	{ ...TIER, claimable: false, hours: 25, key: "w25" },
	{ ...TIER, claimable: false, hours: 50, key: "w50" },
];

test("the tiers are one timeline, with the hours at the next one", () => {
	const html = render([TIER, ...AHEAD]);
	expect(html).toContain("Tier 1 of 3, done, you are here.");
	expect(html).toContain("Tier 2 of 3, not started.");
	expect(html).toContain("12 / 25 h");
	expect(html).not.toContain("12 / 50 h");
});

test("a collected tier stays reached when the rolling week drops", () => {
	const html = render([
		TIER,
		{ ...TIER, claimable: false, claimed: true, hours: 25, key: "w25" },
		{ ...TIER, claimable: false, hours: 50, key: "w50" },
	]);
	expect(html).toContain("Tier 2 of 3, done, you are here.");
	expect(html).toContain("Collected");
	expect(html).toContain("12 / 50 h");
});
