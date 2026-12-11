/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { bidCopy, bidProblemText, startProblemText } from "./auction-copy";
import { auctionPhase, viewerState } from "./auction-rules";
import { sampleAuctions } from "./sample-auctions";

const BIDDER_LEADS_RE = /Bidder \d+ leads/u;

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const byId = (id: string) => {
	const found = sampleAuctions(NOW).find((a) => a.id === id);
	if (!found) {
		throw new Error(`no sample auction ${id}`);
	}
	return found;
};
const copyOf = (id: string) =>
	bidCopy(byId(id), viewerState(byId(id), NOW), auctionPhase(byId(id), NOW));

describe("words around the big price", () => {
	test("who leads, who won", () => {
		expect(copyOf("leading").note).toContain("you lead");
		expect(copyOf("closing").note).toMatch(BIDDER_LEADS_RE);
		expect(copyOf("sold").label).toBe("Sold for");
		expect(copyOf("won").label).toBe("Winning bid");
	});

	test("no bids", () => {
		expect(copyOf("no-bids")).toEqual({
			label: "Starting price",
			note: "No bids yet",
		});
		expect(copyOf("unsold").note).toBe("No bids");
	});
});

describe("problems", () => {
	const numbers = { credits: 420, hold: 1250, min: 1050 };

	test("a bid", () => {
		expect(bidProblemText("low", numbers)).toBe("Bid $10.50 or more.");
		expect(bidProblemText("funds", numbers)).toBe(
			"You have $4.20. This bid needs $12.50."
		);
		expect(bidProblemText("own", numbers)).toContain("your own auction");
	});

	test("a new auction", () => {
		expect(startProblemText("start-low", null, null)).toContain("$0.10");
		expect(startProblemText("buyout-low", 1000, null)).toContain("$10.50");
		expect(startProblemText("buyout-cap", 1000, 3000)).toBe(
			"This item can go for $30.00 at most."
		);
	});
});
