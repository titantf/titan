/// <reference types="bun" />
// A link to one boss (?boss=5): the server draws the waiting box. The fight
// news above reads the same stats, so they can be there before the boss stats
// hydrate; the first draw must still be the waiting box (React #418).
import { describe, expect, test } from "bun:test";
import type { LegendBossStats } from "@hype/contracts/legends-stats";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { BossShown, LegendsBossStats } from "./legends-boss-stats";

test("stats already read do not change the first draw", () => {
	const client = createQueryClient({ me: null, switches: undefined });
	const draw = () =>
		renderToStaticMarkup(
			<AppRouterContext.Provider value={{} as AppRouterInstance}>
				<SearchParamsContext.Provider value={new URLSearchParams("boss=5")}>
					<QueryClientProvider client={client}>
						<LegendsBossStats
							defaultSlot={5}
							legends={[
								{ name: "Legend Five", numeral: "V", slot: 5, team: "red" },
							]}
						/>
					</QueryClientProvider>
				</SearchParamsContext.Provider>
			</AppRouterContext.Provider>
		);
	const server = draw();
	expect(server).toContain("rotl-boss-wait");
	client.setQueryData(["legends", "stats", 5], { participants: 0 });
	expect(draw()).toBe(server);
});

describe("a read that failed", () => {
	const draw = (data?: LegendBossStats) =>
		renderToStaticMarkup(
			<BossShown
				data={data}
				failed
				legend={{ name: "Legend Five", numeral: "V", slot: 5, team: "red" }}
				onRetry={() => undefined}
				set={() => undefined}
				state={{ order: "desc", slot: 5, sort: "damage", view: "players" }}
			/>
		);

	test("says so, with another go", () => {
		const html = draw();
		expect(html).toContain("The stats did not load.");
		expect(html).toContain("Try again");
	});

	test("keeps the stats that were there", () => {
		const html = draw({ participants: 0 } as LegendBossStats);
		expect(html).toContain("No hits on Legend Five yet.");
		expect(html).not.toContain("did not load");
	});
});
