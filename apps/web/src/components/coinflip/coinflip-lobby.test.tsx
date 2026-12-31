/// <reference types="bun" />
// Open and closed coinflips are two cards with their own header and count
// (#5174); no row says Open or Closed itself.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { LobbyCards } from "./coinflip-lobby";
import type { CoinflipLobby, CoinflipSummary } from "./types";

const flip = (
	number: number,
	name: string,
	ended: boolean
): CoinflipSummary => ({
	coins: 50,
	commentCount: 0,
	createdAt: "2026-01-01T00:00:00.000Z",
	ended,
	endedAt: ended ? "2026-01-02T00:00:00.000Z" : null,
	hash: "hash",
	host: {
		avatar: "",
		name,
		nameColor: "",
		steamId: `7656119800000000${number}`,
		userId: `host-${number}`,
	},
	hostItems: [],
	hostSide: 1,
	hostSum: 0,
	id: `flip-${number}`,
	number,
	participant: null,
	participantSide: 2,
	participantSum: 0,
	total: 0,
	winner: null,
	winningSide: ended ? 1 : null,
});

const OPEN = flip(9, "Scout", false);
const CLOSED = [flip(7, "Medic", true), flip(8, "Heavy", true)];
const HEADERS = /<h2[^>]*>([^<]+)<\/h2>(?:<span[^>]*>(\d+)<\/span>)?/g;

function cards(
	lobby: CoinflipLobby | undefined,
	{ error = null as unknown, pending = false, query = "" } = {}
) {
	const html = renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<LobbyCards
				error={error}
				lobby={lobby}
				onRetry={() => undefined}
				pending={pending}
				play="PLAY"
				query={query}
				viewerId="viewer"
			/>
		</QueryClientProvider>
	);
	return {
		headers: [...html.matchAll(HEADERS)].map(([, name, count]) =>
			count === undefined ? name : `${name} ${count}`
		),
		html,
	};
}

test("open flips come first, closed ones in a card of their own", () => {
	const { headers, html } = cards({ latest: 9, open: [OPEN], recent: CLOSED });
	expect(headers).toEqual(["Open 1", "Closed 2"]);
	expect(html.indexOf("Join coinflip #9")).toBeLessThan(
		html.indexOf("View coinflip #7")
	);
	expect(html).toContain('href="/arcade/coinflips/history"');
	expect(html).not.toContain("Join coinflip #7");
	expect(html).not.toContain("PLAY");
	expect(html).not.toContain(">Closed</span>");
	expect(html).not.toContain(">Open</span>");
});

test("without an open flip the card offers to start one", () => {
	const { headers, html } = cards({ latest: 8, open: [], recent: CLOSED });
	expect(headers).toEqual(["Open 0", "Closed 2"]);
	expect(html).toContain("No open coinflips");
	expect(html).toContain("PLAY");
});

test("without a closed flip there is no Closed card", () => {
	expect(cards({ latest: 9, open: [OPEN], recent: [] }).headers).toEqual([
		"Open 1",
	]);
});

test("a search counts the matches of each card", () => {
	const lobby = { latest: 9, open: [OPEN], recent: CLOSED };
	const closed = cards(lobby, { query: "medic" });
	expect(closed.headers).toEqual(["Open 0", "Closed 1"]);
	expect(closed.html).toContain("No open coinflip matches your search.");
	expect(closed.html).not.toContain("PLAY");
	expect(cards(lobby, { query: "scout" }).headers).toEqual(["Open 1"]);
});

test("loading and a failed load show in the Open card, without a count", () => {
	expect(cards(undefined, { pending: true }).headers).toEqual(["Open"]);
	const failed = cards(undefined, { error: new Error("down") });
	expect(failed.headers).toEqual(["Open"]);
	expect(failed.html).toContain("load the coinflips");
	expect(failed.html).not.toContain("No open coinflips");
	// Loaded before: a failed refresh leaves the empty lobby as it was (#5588).
	const stale = cards(
		{ latest: 9, open: [], recent: CLOSED },
		{ error: new Error("down") }
	);
	expect(stale.html).toContain("No open coinflips");
	expect(stale.html).not.toContain("load the coinflips");
});
