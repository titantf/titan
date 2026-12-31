/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { BotPayoutRow } from "@hype/contracts/bot-exchange";

import type { AdminKeyPayment } from "../types";
import {
	canApprove,
	canClose,
	canFulfil,
	canRevoke,
	canTakeBack,
	isOfferIdValid,
	LIST_SORTS,
	ORDER_FILTERS,
	ORDER_STATUSES,
	oneOf,
	ordersQuery,
	paymentsQuery,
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
	payout: 0,
	plusUntil: null,
	product: "plus",
	receivedAt: new Date(0).toISOString(),
	refined: 0,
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
	owedAmount: 0,
	reason: "CHARGEBACK",
	revokedAmount: 0,
	revokedMs: 0,
	...r,
});

describe("trade bot admin rules", () => {
	test("held orders are never fulfilled by hand, finished ones never closed", () => {
		expect(ORDER_STATUSES.filter(canFulfil)).toEqual([
			"pending",
			"accepted",
			"expired",
			"cancelled",
			"failed",
		]);
		expect(ORDER_STATUSES.filter(canClose)).toEqual([
			"pending",
			"held",
			"accepted",
		]);
	});

	test("the orders query sends stuck as a flag and drops empty values", () => {
		const all = { filter: "", q: "", sort: "newest" } as const;
		expect(ordersQuery(all, 1)).toEqual({
			limit: 50,
			page: 1,
			q: undefined,
			sort: undefined,
			status: undefined,
			stuck: undefined,
		});
		expect(
			ordersQuery({ filter: "held", q: " HYPE-1 ", sort: "oldest" }, 3)
		).toMatchObject({
			page: 3,
			q: "HYPE-1",
			sort: "oldest",
			status: "held",
			stuck: undefined,
		});
		expect(ordersQuery({ ...all, filter: "stuck" }, 1)).toMatchObject({
			status: undefined,
			stuck: "true",
		});
	});

	test("the payments query sends only the filters in use", () => {
		const all = { q: "", refund: "", sort: "newest", source: "all" } as const;
		expect(paymentsQuery(all, 2)).toEqual({
			limit: 50,
			page: 2,
			q: undefined,
			refund: undefined,
			sort: undefined,
			source: undefined,
		});
		expect(
			paymentsQuery(
				{ q: "7000", refund: "flagged", sort: "oldest", source: "manual" },
				1
			)
		).toMatchObject({
			q: "7000",
			refund: "flagged",
			sort: "oldest",
			source: "manual",
		});
	});

	test("a value from the address bar is kept only when it is a choice", () => {
		expect(oneOf(LIST_SORTS, "oldest")).toBe("oldest");
		expect(oneOf(LIST_SORTS, "sideways")).toBe("newest");
		expect(oneOf(ORDER_FILTERS, "stuck")).toBe("stuck");
		expect(oneOf(ORDER_FILTERS, undefined)).toBe("");
	});

	test("a trade offer id is optional and numeric", () => {
		expect(isOfferIdValid("")).toBe(true);
		expect(isOfferIdValid("1234567890")).toBe(true);
		expect(isOfferIdValid("12a")).toBe(false);
		expect(isOfferIdValid("1".repeat(21))).toBe(false);
	});

	test("refund summary names the reason and what was taken back", () => {
		expect(
			refundSummary(payment({ refund: refund({ reason: "STEAM_ROLLBACK" }) }))
		).toEqual({
			badge: "reversed on Steam",
			revoked: "nothing revoked",
		});
		expect(
			refundSummary(payment({ refund: refund({ revokedMs: 30 * DAY_MS }) }))
		).toEqual({ badge: "flagged", revoked: "Titan+ revoked (30d)" });
		expect(
			refundSummary(
				payment({
					payout: 12_500,
					product: "gems",
					refund: refund({ revokedAmount: 12_500 }),
				})
			).revoked
		).toBe("12,500 gems taken back");
	});

	test("what was already spent is named, and is not taken back again", () => {
		const reversed = (r: Parameters<typeof refund>[0]) =>
			payment({
				grantedMs: 0,
				payout: 12_500,
				product: "gems",
				refund: refund(r),
			});
		const allSpent = reversed({ owedAmount: 12_500 });
		expect(refundSummary(allSpent).revoked).toBe(
			"nothing revoked, 12,500 gems already spent"
		);
		expect(canRevoke(allSpent)).toBe(false);
		const partSpent = reversed({ owedAmount: 2500, revokedAmount: 10_000 });
		expect(refundSummary(partSpent).revoked).toBe(
			"10,000 gems taken back, 2,500 gems already spent"
		);
		expect(canRevoke(partSpent)).toBe(false);
	});

	test("a payment is taken back once, only after a flag that took nothing", () => {
		expect(canRevoke(payment())).toBe(false);
		expect(canRevoke(payment({ refund: refund() }))).toBe(true);
		expect(
			canRevoke(payment({ refund: refund({ revokedMs: 30 * DAY_MS }) }))
		).toBe(false);
		expect(canRevoke(payment({ grantedMs: 0, refund: refund() }))).toBe(false);
		const gems = payment({ grantedMs: 0, payout: 500, product: "gems" });
		expect(canRevoke({ ...gems, refund: refund() })).toBe(true);
		expect(canRevoke({ ...gems, refund: refund({ revokedAmount: 500 }) })).toBe(
			false
		);
	});

	test("while the bot does not send, no withdrawal can be handed to it", () => {
		const row = (r: Partial<BotPayoutRow> = {}): BotPayoutRow => ({
			approvedAt: null,
			banned: false,
			canApprove: true,
			date: new Date(0).toISOString(),
			id: "w1",
			items: [],
			metalTrades: [],
			missing: [],
			name: "Player",
			noEndSince: null,
			offerIds: [],
			owed: { credits: 0, gems: 0 },
			reason: null,
			refined: 5,
			state: null,
			steamCheck: false,
			steamCheckedAt: null,
			steamId: "76561198000000001",
			steamWaitSince: null,
			tradeOfferId: null,
			userId: "u1",
			...r,
		});
		expect(canApprove(row(), false)).toBe(false);
		expect(canApprove(row(), true)).toBe(true);
		expect(canApprove(row({ canApprove: false }), true)).toBe(false);
		expect(canTakeBack(row({ state: "approved" }))).toBe(true);
		expect(canTakeBack(row({ state: "sent" }))).toBe(false);
		const noEndSince = new Date(0).toISOString();
		expect(canTakeBack(row({ noEndSince, state: "sent" }))).toBe(true);
		expect(canTakeBack(row())).toBe(false);
	});
});
