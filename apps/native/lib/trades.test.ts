/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { OfferSide, TradeOffer } from "@hype/contracts/market";

import { describeSide, STATUS_AFTER, sidesOf, tradeActions } from "./trades";

const user = (name: string) => ({
	avatar: "",
	legacyId: null,
	name,
	nameColor: "",
	steamId: "1",
	userId: name,
});
const side = (name: string, over: Partial<OfferSide> = {}): OfferSide => ({
	credits: 0,
	gems: 0,
	items: [],
	user: user(name),
	...over,
});

describe("tradeActions", () => {
	test("partner may accept/decline, sender may cancel, only while pending", () => {
		expect(tradeActions({ role: "partner", status: "pending" })).toEqual([
			"accept",
			"decline",
		]);
		expect(tradeActions({ role: "sender", status: "pending" })).toEqual([
			"cancel",
		]);
		expect(tradeActions({ role: "partner", status: "accepted" })).toEqual([]);
		expect(STATUS_AFTER.decline).toBe("declined");
	});
});

describe("sidesOf / describeSide", () => {
	const offer = {
		partner: side("bob", { gems: 1 }),
		role: "sender" as TradeOffer["role"],
		sender: side("ann", {
			credits: 150,
			items: [
				{ inventoryItemId: "a", item: null },
				{ inventoryItemId: "b", item: null },
			],
		}),
	};

	test("the viewer's side depends on the role", () => {
		expect(sidesOf(offer).mine.user.name).toBe("ann");
		expect(sidesOf({ ...offer, role: "partner" }).mine.user.name).toBe("bob");
	});

	test("summaries", () => {
		expect(describeSide(offer.sender)).toBe("2 items · $1.50");
		expect(describeSide(offer.partner)).toBe("1 gem");
		expect(describeSide(side("x"))).toBe("nothing");
	});
});
