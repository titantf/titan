/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { AdminKeyPayment } from "../types";
import {
	canClose,
	canFulfil,
	canRevoke,
	isOfferIdValid,
	ORDER_STATUSES,
	ordersQuery,
	refundSummary,
} from "./admin-rules";

const DAY_MS = 86_400_000;

const payment = (p: Partial<AdminKeyPayment> = {}): AdminKeyPayment => ({
	assetIds: [],
	bonusMonth: false,
	createdAt: new Date(0).toISOString(),
	grantedMs: 30 * DAY_MS,
	id: "p1",
	keys: 1,
	months: 1,
	note: "",
	orderId: "o1",
	plusUntil: null,
	receivedAt: new Date(0).toISOString(),
	refund: null,
	source: "bot",
	steamId: "76561198000000001",
	tradeId: null,
	tradeOfferId: "123",
	tradeStatus: null,
	user: { avatar: "", name: "Player" },
	userId: "u1",
	verifiedAt: null,
	...p,
});

const refund = (
	r: Partial<NonNullable<AdminKeyPayment["refund"]>> = {}
): NonNullable<AdminKeyPayment["refund"]> => ({
	automatic: false,
	flaggedAt: null,
	flaggedById: null,
	note: "",
	reason: "CHARGEBACK",
	revokedMs: 0,
	...r,
});

describe("key payments admin rules", () => {
	test("held orders are never fulfilled by hand, finished ones never closed", () => {
		expect(ORDER_STATUSES.filter(canFulfil)).toEqual([
			"pending",
			"accepted",
			"expired",
			"failed",
		]);
		expect(ORDER_STATUSES.filter(canClose)).toEqual([
			"pending",
			"held",
			"accepted",
		]);
	});

	test("the orders query sends stuck as a flag and drops empty values", () => {
		expect(ordersQuery("", "", 1)).toEqual({
			limit: 50,
			page: 1,
			q: undefined,
			status: undefined,
			stuck: undefined,
		});
		expect(ordersQuery("held", "HYPE-1", 3)).toMatchObject({
			page: 3,
			q: "HYPE-1",
			status: "held",
			stuck: undefined,
		});
		expect(ordersQuery("stuck", "", 1)).toMatchObject({
			status: undefined,
			stuck: "true",
		});
	});

	test("a trade offer id is optional and numeric", () => {
		expect(isOfferIdValid("")).toBe(true);
		expect(isOfferIdValid("1234567890")).toBe(true);
		expect(isOfferIdValid("12a")).toBe(false);
		expect(isOfferIdValid("1".repeat(21))).toBe(false);
	});

	test("refund summary names the reason and the revoked days", () => {
		expect(refundSummary(refund({ reason: "STEAM_ROLLBACK" }))).toEqual({
			badge: "reversed on Steam",
			revoked: "nothing revoked",
		});
		expect(refundSummary(refund({ revokedMs: 30 * DAY_MS }))).toEqual({
			badge: "flagged",
			revoked: "Titan+ revoked (30d)",
		});
	});

	test("Titan+ can be revoked once, only after a flag that revoked nothing", () => {
		expect(canRevoke(payment())).toBe(false);
		expect(canRevoke(payment({ refund: refund() }))).toBe(true);
		expect(
			canRevoke(payment({ refund: refund({ revokedMs: 30 * DAY_MS }) }))
		).toBe(false);
		expect(canRevoke(payment({ grantedMs: 0, refund: refund() }))).toBe(false);
	});
});
