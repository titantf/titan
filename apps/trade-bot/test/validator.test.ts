import { describe, expect, test } from "bun:test";
import type { Decision } from "../src/validator";
import {
	checkEscrow,
	evaluateOffer,
	extractOrderCodes,
	OfferState,
	precheckOffer,
} from "../src/validator";
import { CODE, key, keys, OTHER, offer, PARTNER } from "./fixtures";

const matched = (keysRequired = 2, steamId = PARTNER) =>
	({
		ok: true,
		order: { id: "o1", keysRequired, steamId },
	}) as const;
const noEscrow = { me: 0, them: 0 };

const decide = (
	o: ReturnType<typeof offer>,
	ctx: Partial<Parameters<typeof evaluateOffer>[1]> = {}
): Decision =>
	evaluateOffer(o, {
		escrow: noEscrow,
		match: matched(),
		policy: "decline",
		...ctx,
	});

const reasonOf = (d: Decision) => ("reason" in d ? d.reason : null);

describe("offer validator", () => {
	test("valid offer → accept with its asset ids", () => {
		const o = offer();
		expect(decide(o)).toEqual({
			action: "accept",
			assetIds: o.itemsToReceive.map((i) => i.assetid),
			orderId: "o1",
		});
	});

	test("asks for bot items → decline (even alongside correct keys)", () => {
		const d = decide(offer({ itemsToGive: [key()] }));
		expect(d.action).toBe("decline");
		expect(reasonOf(d)).toBe("GIVES_ITEMS");
		// a pure "gift request" (bot gives, receives nothing) too
		expect(
			reasonOf(decide(offer({ itemsToGive: [key()], itemsToReceive: [] })))
		).toBe("GIVES_ITEMS");
	});

	test("wrong items → decline", () => {
		const cases = [
			key({ market_hash_name: "Mann Co. Supply Crate Key " }),
			key({ market_hash_name: "Refined Metal" }),
			key({ market_hash_name: "Mann Co. Supply Munition Key" }),
			key({ appid: 730 }), // CS key with the TF2 name
			key({ contextid: "6" }),
			key({ amount: 2 }),
		];
		for (const bad of cases) {
			const d = decide(offer({ itemsToReceive: [key(), bad] }));
			expect(d.action).toBe("decline");
			expect(reasonOf(d)).toBe("INVALID_ITEM");
		}
	});

	test("item name in the message is irrelevant (descriptions only)", () => {
		const d = decide(
			offer({
				itemsToReceive: [key(), key({ market_hash_name: "Scrap Metal" })],
				message: `${CODE} 2x Mann Co. Supply Crate Key`,
			})
		);
		expect(reasonOf(d)).toBe("INVALID_ITEM");
	});

	test("non-tradable key → decline", () => {
		expect(
			reasonOf(
				decide(offer({ itemsToReceive: [key(), key({ tradable: false })] }))
			)
		).toBe("NOT_TRADABLE");
		expect(
			reasonOf(
				decide(offer({ itemsToReceive: [key(), key({ tradable: undefined })] }))
			)
		).toBe("NOT_TRADABLE");
	});

	test("wrong count (under and over payment) → decline", () => {
		for (const n of [1, 3]) {
			const d = decide(offer({ itemsToReceive: keys(n) }));
			expect(d.action).toBe("decline");
			expect(reasonOf(d)).toBe("WRONG_COUNT");
		}
	});

	test("wrong partner → decline", () => {
		expect(
			reasonOf(
				decide(offer(), { match: { ok: false, reason: "PARTNER_MISMATCH" } })
			)
		).toBe("PARTNER_MISMATCH");
		// defence in depth: backend returned someone else's order
		expect(reasonOf(decide(offer(), { match: matched(2, OTHER) }))).toBe(
			"PARTNER_MISMATCH"
		);
	});

	test("missing code → decline; unknown/expired order → decline", () => {
		expect(reasonOf(decide(offer({ message: "" })))).toBe("MISSING_CODE");
		expect(reasonOf(decide(offer({ message: "HYPE-0000-0000 hi" })))).toBe(
			"MISSING_CODE"
		);
		expect(
			reasonOf(
				decide(offer(), { match: { ok: false, reason: "ORDER_EXPIRED" } })
			)
		).toBe("ORDER_EXPIRED");
		expect(
			reasonOf(decide(offer(), { match: { ok: false, reason: "WEIRD" } }))
		).toBe("ORDER_NOT_FOUND");
	});

	test("escrow on either side → decline (or hold by policy)", () => {
		expect(reasonOf(decide(offer(), { escrow: { me: 0, them: 15 } }))).toBe(
			"ESCROW"
		);
		expect(decide(offer(), { escrow: { me: 3, them: 0 } }).action).toBe(
			"decline"
		);
		expect(
			decide(offer(), { escrow: { me: 0, them: 1 }, policy: "hold" }).action
		).toBe("hold");
		expect(checkEscrow(noEscrow, "decline")).toBeNull();
	});

	test("our own offers and non-active offers are ignored", () => {
		expect(decide(offer({ isOurOffer: true })).action).toBe("ignore");
		for (const state of [
			OfferState.Accepted,
			OfferState.Declined,
			OfferState.InEscrow,
		]) {
			expect(decide(offer({ state })).action).toBe("ignore");
		}
	});

	test("uncraftable / non-marketable / other-variant keys with the key name → decline (offer-3)", () => {
		const cases = [
			key({ craftable: false }),
			key({ marketable: false }),
			key({ marketable: undefined }),
			key({ defIndex: "5049" }),
			key({ quality: "3" }),
		];
		for (const bad of cases) {
			const d = decide(offer({ itemsToReceive: [key(), bad] }));
			expect(d.action).toBe("decline");
			expect(reasonOf(d)).toBe("INVALID_ITEM");
		}
		expect(
			decide(
				offer({
					itemsToReceive: [
						key({ defIndex: "5021", quality: "6" }),
						key({ defIndex: "5021", quality: "6" }),
					],
				})
			).action
		).toBe("accept");
	});

	test("non-TF2 items are declined without waiting for descriptions (offer-5)", () => {
		const d = decide(
			offer({
				itemsToReceive: [
					key(),
					key({ appid: 753, contextid: "6", market_hash_name: undefined }),
				],
			})
		);
		expect(reasonOf(d)).toBe("INVALID_ITEM");
		const old = offer({
			createdAt: Date.now() - 31 * 60_000,
			itemsToReceive: [key(), key({ market_hash_name: undefined })],
		});
		expect(reasonOf(decide(old))).toBe("DESCRIPTIONS_UNAVAILABLE");
	});

	test("precheck failures keep the order codes (decline feedback)", () => {
		const pre = precheckOffer(offer({ itemsToGive: [key()] }));
		expect(!pre.ok && pre.codes).toEqual([CODE]);
	});

	test("missing descriptions / glitched offer → retry later, never accept", () => {
		expect(
			decide(offer({ itemsToReceive: [key({ market_hash_name: undefined })] }))
				.action
		).toBe("retry");
		expect(decide(offer({ glitched: true })).action).toBe("retry");
	});

	test("empty offer, real-time trade and duplicate assets → decline", () => {
		expect(reasonOf(decide(offer({ itemsToReceive: [] })))).toBe("NO_ITEMS");
		expect(reasonOf(decide(offer({ fromRealTimeTrade: true })))).toBe(
			"REAL_TIME_TRADE"
		);
		const k = key();
		expect(reasonOf(decide(offer({ itemsToReceive: [k, { ...k }] })))).toBe(
			"INVALID_ITEM"
		);
	});

	test("code extraction tolerates case/spacing and caps the number of codes", () => {
		expect(extractOrderCodes("pay hype k7q2 m9xa")).toEqual([CODE]);
		expect(extractOrderCodes("HYPEK7Q2M9XA")).toEqual([CODE]);
		expect(
			extractOrderCodes(
				"HYPE-2222-2222 HYPE-3333-3333 HYPE-4444-4444 HYPE-5555-5555"
			)
		).toHaveLength(3);
		const pre = precheckOffer(offer({ message: `x ${CODE} y` }));
		expect(pre.ok && pre.codes).toEqual([CODE]);
	});
});
