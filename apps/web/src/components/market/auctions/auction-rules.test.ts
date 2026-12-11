/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { clockText, timeLeftText, timeLeftWords } from "./auction-clock";
import type { AuctionFacts, BidLadder } from "./auction-rules";
import {
	AUCTION_RULES,
	auctionPhase,
	bidderLabel,
	bidProblem,
	bidSuggestions,
	chargedBid,
	closingShare,
	DAY_MS,
	endAfterBid,
	feeOf,
	HOUR_MS,
	holdForBid,
	MINUTE_MS,
	minIncrement,
	msLeft,
	nextMinBid,
	payoutOf,
	startProblems,
	toCents,
	toInput,
	viewerState,
} from "./auction-rules";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const at = (ms: number) => new Date(NOW + ms).toISOString();

const ladder = (over: Partial<BidLadder> = {}): BidLadder => ({
	buyout: null,
	currentBid: 1000,
	startPrice: 500,
	...over,
});

const facts = (over: Partial<AuctionFacts> = {}): AuctionFacts => ({
	bidCount: 3,
	endsAt: at(HOUR_MS),
	status: "active",
	viewer: { isSeller: false, leading: false, myBid: null },
	...over,
});

describe("next bid", () => {
	test("the step is 5%, rounded up, and 10 cents at least", () => {
		expect(minIncrement(1000)).toBe(50);
		expect(minIncrement(1001)).toBe(51);
		expect(minIncrement(100)).toBe(10);
		expect(minIncrement(10)).toBe(10);
	});

	test("the first bid is the start price", () => {
		expect(nextMinBid(ladder({ currentBid: null }))).toBe(500);
	});

	test("later bids add the step to the leading bid", () => {
		expect(nextMinBid(ladder())).toBe(1050);
		expect(nextMinBid(ladder({ currentBid: 120 }))).toBe(130);
	});

	test("never above the buyout", () => {
		expect(nextMinBid(ladder({ buyout: 1020 }))).toBe(1020);
		expect(nextMinBid(ladder({ buyout: 2500 }))).toBe(1050);
	});

	test("a bid at or above the buyout is charged the buyout", () => {
		expect(chargedBid(9900, 2500)).toBe(2500);
		expect(chargedBid(2400, 2500)).toBe(2400);
		expect(chargedBid(9900, null)).toBe(9900);
	});

	test("quick picks climb by one step and stop at the buyout", () => {
		expect(bidSuggestions(ladder())).toEqual([1050, 1103, 1159]);
		expect(bidSuggestions(ladder({ buyout: 1100 }))).toEqual([1050, 1100]);
		expect(bidSuggestions(ladder({ buyout: 1020 }))).toEqual([1020]);
	});
});

describe("late bids", () => {
	const end = NOW + HOUR_MS;

	test("a bid before the last 5 minutes leaves the end alone", () => {
		expect(endAfterBid(end, end - 6 * MINUTE_MS)).toBe(end);
	});

	test("a bid in the last 5 minutes moves the end to 5 minutes after it", () => {
		const bidAt = end - 20_000;
		expect(endAfterBid(end, bidAt)).toBe(bidAt + AUCTION_RULES.extensionMs);
		expect(endAfterBid(end, end - 5 * MINUTE_MS)).toBe(end);
	});

	test("the end never moves back", () => {
		for (const before of [1, 1000, 299_999, 300_000, 300_001, DAY_MS]) {
			expect(endAfterBid(end, end - before)).toBeGreaterThanOrEqual(end);
		}
	});
});

describe("fee", () => {
	test("5% of the sale, one cent at least", () => {
		expect(feeOf(1246)).toBe(62);
		expect(payoutOf(1246)).toBe(1184);
		expect(feeOf(10)).toBe(1);
	});
});

describe("price input", () => {
	test("reads dollars with up to two decimals", () => {
		expect(toCents("12.5")).toBe(1250);
		expect(toCents(" 0.07 ")).toBe(7);
		expect(toCents("19.99")).toBe(1999);
		expect(toInput(1250)).toBe("12.50");
	});

	test("refuses the rest", () => {
		for (const bad of ["", "abc", "-1", "1.234", "1e3", "12,50", "."]) {
			expect(toCents(bad)).toBeNull();
		}
	});
});

describe("phase and clock", () => {
	test("open, closing in the last 5 minutes, then ended", () => {
		expect(auctionPhase(facts(), NOW)).toBe("open");
		expect(auctionPhase(facts({ endsAt: at(5 * MINUTE_MS) }), NOW)).toBe(
			"closing"
		);
		expect(auctionPhase(facts({ endsAt: at(0) }), NOW)).toBe("ended");
	});

	test("a settled auction is over whatever the clock says", () => {
		expect(auctionPhase(facts({ status: "sold" }), NOW)).toBe("ended");
		expect(msLeft(facts({ status: "unsold" }), NOW)).toBe(0);
	});

	test("the closing bar drains from 1 to 0", () => {
		expect(closingShare(10 * MINUTE_MS)).toBe(1);
		expect(closingShare(150_000)).toBe(0.5);
		expect(closingShare(-5)).toBe(0);
	});

	test("big clock", () => {
		expect(clockText(2 * DAY_MS + 4 * HOUR_MS)).toBe("2d 04h");
		expect(clockText(4 * HOUR_MS + 12 * MINUTE_MS + 33_000)).toBe("4:12:33");
		expect(clockText(12 * MINUTE_MS + 5000)).toBe("12:05");
		expect(clockText(400)).toBe("0:01");
		expect(clockText(0)).toBe("0:00");
		expect(clockText(-900)).toBe("0:00");
	});

	test("short text for cards", () => {
		expect(timeLeftText(2 * DAY_MS + 4 * HOUR_MS + 5000)).toBe("2d 4h");
		expect(timeLeftText(3 * DAY_MS)).toBe("3d");
		expect(timeLeftText(4 * HOUR_MS + 12 * MINUTE_MS)).toBe("4h 12m");
		expect(timeLeftText(12 * MINUTE_MS + 5000)).toBe("12m 05s");
		expect(timeLeftText(42_000)).toBe("42s");
		expect(timeLeftText(0)).toBe("Ended");
	});

	test("words for screen readers", () => {
		expect(timeLeftWords(DAY_MS + HOUR_MS)).toBe("1 day 1 hour left");
		expect(timeLeftWords(2 * HOUR_MS)).toBe("2 hours left");
		expect(timeLeftWords(3 * MINUTE_MS + 4000)).toBe("3 minutes left");
		expect(timeLeftWords(1000)).toBe("1 second left");
		expect(timeLeftWords(0)).toBe("Ended");
	});
});

describe("viewer state", () => {
	const stake = (leading: boolean, myBid: number | null) => ({
		isSeller: false,
		leading,
		myBid,
	});

	test("while it runs", () => {
		expect(viewerState(facts({ viewer: null }), NOW)).toBe("guest");
		expect(viewerState(facts(), NOW)).toBe("watching");
		expect(viewerState(facts({ viewer: stake(true, 1000) }), NOW)).toBe(
			"leading"
		);
		expect(viewerState(facts({ viewer: stake(false, 900) }), NOW)).toBe(
			"outbid"
		);
		expect(
			viewerState(
				facts({ viewer: { isSeller: true, leading: false, myBid: null } }),
				NOW
			)
		).toBe("seller");
	});

	test("after the end", () => {
		const over = { endsAt: at(-1000) };
		expect(viewerState(facts({ ...over, viewer: null }), NOW)).toBe("over");
		expect(viewerState(facts(over), NOW)).toBe("over");
		expect(
			viewerState(facts({ ...over, viewer: stake(true, 1000) }), NOW)
		).toBe("won");
		expect(
			viewerState(facts({ ...over, viewer: stake(false, 900) }), NOW)
		).toBe("lost");
		const seller = { isSeller: true, leading: false, myBid: null };
		expect(viewerState(facts({ ...over, viewer: seller }), NOW)).toBe("sold");
		expect(
			viewerState(facts({ ...over, bidCount: 0, viewer: seller }), NOW)
		).toBe("unsold");
		expect(viewerState(facts({ status: "cancelled" }), NOW)).toBe("cancelled");
	});
});

describe("placing a bid", () => {
	const auction = { ...facts(), ...ladder() };

	test("a new bidder holds the whole bid, the leader only the raise", () => {
		expect(holdForBid(1050, auction.viewer)).toBe(1050);
		expect(
			holdForBid(1200, { isSeller: false, leading: true, myBid: 1000 })
		).toBe(200);
		expect(
			holdForBid(1200, { isSeller: false, leading: false, myBid: 900 })
		).toBe(1200);
	});

	test("refused: too low, not a price, not enough credits", () => {
		const check = (amount: number | null, credits = 5000) =>
			bidProblem({ amount, auction, credits, now: NOW });
		expect(check(1050)).toBeNull();
		expect(check(1049)).toBe("low");
		expect(check(null)).toBe("invalid");
		expect(check(1050, 1049)).toBe("funds");
	});

	test("refused: own auction and after the end", () => {
		const own = {
			...auction,
			viewer: { isSeller: true, leading: false, myBid: null },
		};
		expect(
			bidProblem({ amount: 1050, auction: own, credits: 5000, now: NOW })
		).toBe("own");
		expect(
			bidProblem({
				amount: 1050,
				auction,
				credits: 5000,
				now: NOW + 2 * HOUR_MS,
			})
		).toBe("ended");
	});

	test("above the buyout only the buyout is needed", () => {
		const capped = { ...auction, buyout: 1500 };
		expect(
			bidProblem({ amount: 9000, auction: capped, credits: 1500, now: NOW })
		).toBeNull();
	});
});

describe("starting an auction", () => {
	test("start price: 10 cents at least, the cap at most", () => {
		const start = (startPrice: number | null, cap: number | null = null) =>
			startProblems({ buyout: null, cap, startPrice }).startPrice;
		expect(start(500)).toBeNull();
		expect(start(null)).toBe("start-low");
		expect(start(9)).toBe("start-low");
		expect(start(3001, 3000)).toBe("start-cap");
		expect(start(3000, 3000)).toBeNull();
	});

	test("buyout: one step above the start price, the cap at most", () => {
		const buyout = (value: number | null, cap: number | null = null) =>
			startProblems({ buyout: value, cap, startPrice: 1000 }).buyout;
		expect(buyout(null)).toBeNull();
		expect(buyout(1050)).toBeNull();
		expect(buyout(1049)).toBe("buyout-low");
		expect(buyout(3001, 3000)).toBe("buyout-cap");
	});
});

test("bidders have a number, the viewer reads You", () => {
	expect(bidderLabel(3, false)).toBe("Bidder 3");
	expect(bidderLabel(3, true)).toBe("You");
});
