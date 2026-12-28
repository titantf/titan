// The rows of the Deathrun records (#4164).
import { describe, expect, test } from "bun:test";
import type { DeathrunRecord } from "@hype/contracts/deathrun";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DeathrunList } from "./deathrun-list";

const ADA = "76561198700000001";

const record = (over: Partial<DeathrunRecord> = {}): DeathrunRecord => ({
	date: "2026-12-28T12:00:00.000Z",
	finishes: 1,
	group: "normal",
	map: "dr_bank_v11",
	ms: 62_345,
	player: null,
	rank: 1,
	runs: "normal",
	server: null,
	steamId: ADA,
	...over,
});

/** The pictures of the maps ask for their address. */
const shown = (list: ReactElement): string =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>{list}</QueryClientProvider>
	);

describe("a Deathrun record", () => {
	test("shows its time, its place and its map", () => {
		const html = shown(<DeathrunList records={[record()]} />);
		expect(html).toContain("1:02.345");
		expect(html).toContain("World record");
		expect(html).toContain('href="/deathrun?map=dr_bank_v11"');
		expect(html).toContain(ADA);
		expect(html).not.toContain("Free run");
		expect(html).not.toContain(">You<");
	});

	test("says what was special about it", () => {
		const html = shown(
			<DeathrunList
				me={ADA}
				records={[
					record({
						finishes: 4,
						group: "x1000",
						rank: 3,
						runs: "free",
						server: { id: null, name: "Titan Deathrun" },
					}),
				]}
			/>
		);
		expect(html).toContain(
			"x1000 weapons, Free run, Titan Deathrun, Finished 4 times"
		);
		expect(html).toContain("Rank 3");
		expect(html).toContain(">You<");
	});

	test("leaves out the map or the player where the page has said it", () => {
		const html = shown(
			<DeathrunList records={[record()]} showMap={false} showPlayer={false} />
		);
		expect(html).toContain("1:02.345");
		expect(html).not.toContain("/deathrun?map=");
		expect(html).not.toContain(ADA);
	});
});
