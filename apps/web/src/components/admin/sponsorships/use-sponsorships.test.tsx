/// <reference types="bun" />
// An edit of a creator video reaches the approve panel beside it: approving
// gives the YouTuber tag to the handle that panel shows.
import { afterEach, expect, test } from "bun:test";
import type { SponsorshipDetail } from "@hype/contracts/admin-sponsorships";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { memoryOf } from "@/components/admin/kit/filter-memory";

import {
	SPONSORSHIP_DEFAULTS,
	sponsorshipReviewKey,
	useUpdateSponsorship,
} from "./use-sponsorships";

const SAVED: SponsorshipDetail = {
	addedBy: null,
	approvedAt: null,
	approvedBy: null,
	createdAt: "2026-12-01T00:00:00.000Z",
	description: "Payload on Titan",
	id: "65f000000000000000000001",
	link: "https://www.youtube.com/watch?v=abcdefghijk",
	period: "2026-12",
	rewardGems: null,
	server: "",
	sponsor: {
		avatar: null,
		id: "65f000000000000000000002",
		name: "Scout",
		steamId: "76561198000000001",
	},
	sponsoredServers: [],
	status: "pending",
	ticketNumber: 7,
	ticketStatus: 1,
	youtubeHandle: "RightChannel",
};

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a typed sponsor or server is not on again at the next visit", () => {
	const { choices } = memoryOf("/admin/sponsorships", SPONSORSHIP_DEFAULTS);
	expect(Object.keys(choices).sort()).toEqual(["amount", "period", "status"]);
});

test("a saved edit makes the approve panel read the request again", async () => {
	globalThis.fetch = (() =>
		Promise.resolve(Response.json(SAVED))) as unknown as typeof fetch;
	const client = new QueryClient();
	const mine = sponsorshipReviewKey(7);
	const other = sponsorshipReviewKey(8);
	client.setQueryData(mine, { youtubeHandle: "WrongChannel" });
	client.setQueryData(other, { youtubeHandle: "Another" });
	const got: ReturnType<typeof useUpdateSponsorship>[] = [];
	const Page = () => {
		got.push(useUpdateSponsorship(SAVED.id, () => undefined));
		return null;
	};
	renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<Page />
		</QueryClientProvider>
	);
	await got[0]?.mutateAsync({ youtubeHandle: "RightChannel" });
	expect(client.getQueryState(mine)?.isInvalidated).toBe(true);
	expect(client.getQueryState(other)?.isInvalidated).toBe(false);
});
