/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { KeyOrder } from "@/components/tradebot/types";

import { shownOrder, tradePairs } from "./open-trade";
import { findPair } from "./pairs";

const order = (status: KeyOrder["status"]): KeyOrder => ({
	acceptedAt: null,
	bonusMonth: false,
	botOffer: null,
	botSteamId: "76561198000000001",
	code: "TITAN-K7Q2-M9XA",
	createdAt: new Date().toISOString(),
	expiresAt: new Date().toISOString(),
	failureReason: null,
	fulfilledAt: null,
	give: "refined",
	id: "o1",
	itemCount: 5,
	lastDecline: null,
	months: 0,
	payout: 4500,
	plusUntil: null,
	product: "gems",
	refundedAt: null,
	status,
	stuck: false,
	tradeOfferId: null,
	tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
});

const GEMS = findPair("refined", "gems");
const CREDITS = findPair("refined", "credits");

describe("the trade on the Exchange page", () => {
	test("an open one is on screen and waits", () => {
		const shown = shownOrder(order("pending"));
		expect(tradePairs(shown, null)).toEqual({
			orderPair: GEMS,
			waitingPair: GEMS,
		});
	});

	test("a paid one stays on screen, but is never called unfinished", () => {
		const shown = shownOrder(order("fulfilled"));
		expect(tradePairs(shown, null)).toEqual({
			orderPair: GEMS,
			waitingPair: null,
		});
	});

	test("one that staff check waits, also next to a paid one", () => {
		const desk = { want: "credits" } as const;
		expect(tradePairs(null, desk)).toEqual({
			orderPair: CREDITS,
			waitingPair: CREDITS,
		});
		expect(tradePairs(shownOrder(order("fulfilled")), desk)).toEqual({
			orderPair: GEMS,
			waitingPair: CREDITS,
		});
	});

	test("a closed one is not on screen", () => {
		expect(shownOrder(order("expired"))).toBeNull();
		expect(tradePairs(null, null)).toEqual({
			orderPair: null,
			waitingPair: null,
		});
	});
});
