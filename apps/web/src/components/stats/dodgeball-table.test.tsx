import { expect, test } from "bun:test";
import type { DodgeballRow } from "@hype/contracts/stats";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { DodgeballTable } from "./leaderboard-tables";

const page = (s1: DodgeballRow["s1"], s2: DodgeballRow["s2"]) =>
	renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<DodgeballTable
				rows={[
					{
						player: {
							avatar: "",
							flair: null,
							level: 1,
							name: "Ana",
							steamId: "76561198000000001",
						} as unknown as DodgeballRow["player"],
						rank: 1,
						s1,
						s2,
					},
				]}
			/>
		</QueryClientProvider>
	);

test("a season without a rated kill has no rating, a speed stays", () => {
	const html = page(
		{ skillRating: 2345, topSpeed: 0 },
		{ seasonHigh: 0, skillRating: 1600, topSpeed: 320 }
	);
	expect(html).toContain("2,345");
	expect(html).toContain("320 MPH");
	expect(html).toContain(">None<");
	expect(html).not.toContain("—");
	expect(html).not.toContain("1,600");
	expect(html).not.toContain(">0 MPH");
});

test("a season that was played shows its rating and its best", () => {
	const html = page(
		{ skillRating: 2345, topSpeed: 210 },
		{ seasonHigh: 1712, skillRating: 1600, topSpeed: 95 }
	);
	expect(html).toContain("1,600");
	expect(html).toContain("1,712");
	expect(html).toContain("95 MPH");
});
