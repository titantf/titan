/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	browseAuctions,
	myAuctions,
	myBids,
	outbidCount,
	resultText,
	rowNote,
} from "./auction-list";
import {
	AUCTION_RULES,
	HOUR_MS,
	MINUTE_MS,
	nextMinBid,
	viewerState,
} from "./auction-rules";
import { settled, viewerNumber, withBid, withRivalBid } from "./auction-sim";
import { sampleAuctions } from "./sample-auctions";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const all = sampleAuctions(NOW);
const byId = (id: string) => {
	const found = all.find((a) => a.id === id);
	if (!found) {
		throw new Error(`no sample auction ${id}`);
	}
	return found;
};
const ids = (list: { id: string }[]) => list.map((a) => a.id);

describe("sample auctions follow the rules", () => {
	test("every bid beats the one before by the minimum step", () => {
		for (const auction of all) {
			const amounts = auction.bids.map((b) => b.amount).reverse();
			expect(amounts[0] ?? auction.startPrice).toBe(auction.startPrice);
			for (let i = 1; i < amounts.length; i += 1) {
				const before = amounts[i - 1] ?? 0;
				expect(amounts[i]).toBeGreaterThanOrEqual(
					nextMinBid({
						buyout: null,
						currentBid: before,
						startPrice: auction.startPrice,
					})
				);
			}
			if (auction.buyout !== null) {
				expect(auction.currentBid ?? 0).toBeLessThan(auction.buyout);
			}
		}
	});

	test("nobody bids twice in a row, and the seller never bids", () => {
		for (const auction of all) {
			for (const [i, bid] of auction.bids.entries()) {
				expect(bid.bidder).not.toBe(auction.bids[i + 1]?.bidder);
				expect(bid.mine && auction.viewer?.isSeller).toBeFalsy();
			}
		}
	});

	test("the sample states are what their ids say", () => {
		for (const id of ["leading", "seller", "won", "lost", "sold", "unsold"]) {
			expect(viewerState(byId(id), NOW)).toBe(id as never);
		}
		expect(viewerState(byId("closing"), NOW)).toBe("outbid");
		expect(viewerState(byId("watching"), NOW)).toBe("watching");
	});
});

describe("browse", () => {
	test("running auctions only, the soonest end first", () => {
		const shown = browseAuctions(all, {}, NOW);
		expect(ids(shown).slice(0, 3)).toEqual(["closing", "closing-2", "leading"]);
		expect(ids(shown)).not.toContain("won");
		const ends = shown.map((a) => Date.parse(a.endsAt));
		expect(ends).toEqual([...ends].sort((a, b) => a - b));
	});

	test("filters", () => {
		expect(ids(browseAuctions(all, { filter: "ending" }, NOW))).toEqual([
			"closing",
			"closing-2",
			"leading",
			"buyout",
		]);
		for (const a of browseAuctions(all, { filter: "no-bids" }, NOW)) {
			expect(a.bidCount).toBe(0);
		}
		for (const a of browseAuctions(all, { filter: "buyout" }, NOW)) {
			expect(a.buyout).not.toBeNull();
		}
	});

	test("search and quality", () => {
		expect(ids(browseAuctions(all, { search: " lost wail" }, NOW))).toEqual([
			"closing",
		]);
		expect(
			ids(browseAuctions(all, { quality: "Legendary" }, NOW)).sort()
		).toEqual(["leading", "watching"]);
	});

	test("orders", () => {
		const low = browseAuctions(all, { sort: "price-low" }, NOW);
		expect(low[0]?.id).toBe("tag");
		const busy = browseAuctions(all, { sort: "bids" }, NOW);
		expect(busy[0]?.id).toBe("closing");
	});
});

describe("my bids and my auctions", () => {
	test("running first, then ended, newest end on top", () => {
		expect(ids(myBids(all, NOW))).toEqual([
			"closing",
			"leading",
			"bucket",
			"won",
			"lost",
		]);
		expect(ids(myAuctions(all, NOW))).toEqual([
			"seller",
			"seller-fresh",
			"sold",
			"unsold",
		]);
		expect(outbidCount(all, NOW)).toBe(2);
	});

	test("the note says where the credits are", () => {
		const note = (id: string) => rowNote(byId(id), viewerState(byId(id), NOW));
		expect(note("leading")).toContain("is held");
		expect(note("closing")).toContain("came back");
		expect(note("sold")).toContain("after the fee");
		expect(note("unsold")).toContain("back in your inventory");
	});

	test("the result says where the item and the credits went", () => {
		const result = (id: string) =>
			resultText(byId(id), viewerState(byId(id), NOW));
		expect(result("won")).toContain("in your inventory");
		expect(result("lost")).toContain("came back");
		expect(result("sold")).toContain(`${AUCTION_RULES.feePct}% fee`);
		expect(result("unsold")).toContain("no fee");
	});
});

describe("the preview's stand-in for the server", () => {
	test("a bid in the last 5 minutes moves the end and leads", () => {
		const before = byId("closing");
		const mine = viewerNumber(before);
		const after = withBid(before, {
			amount: nextMinBid(before),
			at: NOW,
			bidder: mine,
			mine: true,
		});
		expect(Date.parse(after.endsAt)).toBe(NOW + AUCTION_RULES.extensionMs);
		expect(after.extensions).toBe(before.extensions + 1);
		expect(after.bids[0]?.extendedTo).toBe(after.endsAt);
		expect(viewerState(after, NOW)).toBe("leading");
		expect(viewerState(withRivalBid(after, NOW + 1000), NOW + 1000)).toBe(
			"outbid"
		);
	});

	test("an early bid leaves the end alone", () => {
		const before = byId("watching");
		const after = withBid(before, {
			amount: nextMinBid(before),
			at: NOW,
			bidder: viewerNumber(before),
			mine: true,
		});
		expect(after.endsAt).toBe(before.endsAt);
		expect(after.bidderCount).toBe(before.bidderCount + 1);
	});

	test("the buyout ends the auction at once, at the buyout price", () => {
		const before = byId("leading");
		const after = withBid(before, {
			amount: 99_999,
			at: NOW,
			bidder: viewerNumber(before),
			mine: true,
		});
		expect(after.currentBid).toBe(before.buyout);
		expect(after.status).toBe("sold");
		expect(viewerState(after, NOW)).toBe("won");
	});

	test("the clock settles an auction", () => {
		const later = NOW + 40 * MINUTE_MS;
		expect(settled(byId("leading"), later).status).toBe("sold");
		expect(settled(byId("no-bids"), NOW + 30 * HOUR_MS).status).toBe("unsold");
		expect(settled(byId("watching"), later).status).toBe("active");
	});
});
