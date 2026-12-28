import { describe, expect, test } from "bun:test";
import type {
	DeathrunRecord,
	DeathrunRecordList,
} from "@hype/contracts/deathrun";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ProfileDeathrun } from "./profile-deathrun";

const ADA = "76561198700000001";

const times = (count: number): DeathrunRecordList => ({
	items: Array.from(
		{ length: count },
		(_, index): DeathrunRecord => ({
			date: "2026-12-28T12:00:00.000Z",
			finishes: 1,
			group: "normal",
			map: `dr_map_${index}`,
			ms: 60_000 + index,
			player: null,
			rank: 1,
			runs: "normal",
			server: null,
			steamId: ADA,
		})
	),
	maps: [],
	page: 1,
	pages: 1,
	servers: [],
	total: count,
});

const shown = (data: DeathrunRecordList | null) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<ProfileDeathrun data={data} steamId={ADA} />
		</QueryClientProvider>
	);

describe("the Deathrun records of a profile", () => {
	test("a shortened list leads to every time", () => {
		const html = shown(times(12));
		expect(html).toContain("10 of 12 times");
		expect(html).toContain(`/deathrun?q=${ADA}`);
	});

	test("a whole list has no such link", () => {
		const html = shown(times(2));
		expect(html).toContain("1:00.001");
		expect(html).not.toContain("See every time");
	});

	test("nothing for a player without a time", () => {
		expect(shown(null)).toBe("");
		expect(shown(times(0))).toBe("");
	});
});
