// Pure rules of the trade bot admin (unit-tested in admin-rules.test.ts).
import type { BotPayoutRow } from "@hype/contracts/bot-exchange";

import { productLabel } from "../panel/view";
import type { AdminKeyPayment, KeyOrderStatus } from "../types";

/** Every admin query of the trade bot; one invalidation refreshes every tab. */
export const ADMIN_KEY = ["tradebot", "admin"] as const;

/** The status filters, in display order (after "All", before "stuck"). */
export const ORDER_STATUSES: KeyOrderStatus[] = [
	"pending",
	"held",
	"accepted",
	"fulfilled",
	"expired",
	"cancelled",
	"failed",
];

/** A status filter, the "stuck" flag, or "" for all orders. */
export type OrderFilter = KeyOrderStatus | "stuck" | "";

/** The status chips of the orders tab. */
export const ORDER_FILTERS: { label: string; value: OrderFilter }[] = [
	{ label: "All", value: "" },
	...[...ORDER_STATUSES, "stuck" as const].map((value) => ({
		label: value.charAt(0).toUpperCase() + value.slice(1),
		value,
	})),
];

/** Both tabs list newest first unless asked for oldest first. */
export type ListSort = "newest" | "oldest";

export const LIST_SORTS: { label: string; value: ListSort }[] = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
];

/** The value if it is one of the choices, else the first choice. */
export function oneOf<T extends string>(
	choices: readonly { value: T }[],
	value: string | undefined
): T {
	const hit = choices.find((c) => c.value === value) ?? choices[0];
	return hit?.value as T;
}

/** Query of /api/tradebot/admin/orders: "stuck" is a flag, not a status. */
export function ordersQuery(
	view: { filter: OrderFilter; q: string; sort: ListSort },
	page: number
) {
	return {
		limit: 50,
		page,
		q: view.q.trim() || undefined,
		sort: view.sort === "oldest" ? view.sort : undefined,
		status: view.filter && view.filter !== "stuck" ? view.filter : undefined,
		stuck: view.filter === "stuck" ? "true" : undefined,
	};
}

export type PaymentSource = "all" | "bot" | "manual";
export type RefundFilter = "" | "clean" | "flagged";

export const PAYMENT_SOURCES: { label: string; value: PaymentSource }[] = [
	{ label: "Any source", value: "all" },
	{ label: "Trade bot", value: "bot" },
	{ label: "Fulfilled by staff", value: "manual" },
];

export const REFUND_FILTERS: { label: string; value: RefundFilter }[] = [
	{ label: "All", value: "" },
	{ label: "Counted", value: "clean" },
	{ label: "Refunded or reversed", value: "flagged" },
];

/** Query of /api/tradebot/admin/payments; empty filters are left out. */
export function paymentsQuery(
	view: {
		q: string;
		refund: RefundFilter;
		sort: ListSort;
		source: PaymentSource;
	},
	page: number
) {
	return {
		limit: 50,
		page,
		q: view.q.trim() || undefined,
		refund: view.refund || undefined,
		sort: view.sort === "oldest" ? view.sort : undefined,
		source: view.source === "all" ? undefined : view.source,
	};
}

/** Held orders are never fulfilled by hand: the bot fulfils them once the trade is Complete. */
const FULFILLABLE: KeyOrderStatus[] = [
	"pending",
	"accepted",
	"expired",
	"cancelled",
	"failed",
];
/** Orders staff can close when the items never arrived. */
const FAILABLE: KeyOrderStatus[] = ["pending", "held", "accepted"];

export const canFulfil = (status: KeyOrderStatus) =>
	FULFILLABLE.includes(status);

export const canClose = (status: KeyOrderStatus) => FAILABLE.includes(status);

const OFFER_ID = /^\d{1,20}$/;

/** The optional Steam trade offer id of a manual fulfil: empty or 1 to 20 digits. */
export const isOfferIdValid = (offerId: string) =>
	offerId === "" || OFFER_ID.test(offerId);

export const STATUS_VARIANT: Record<
	KeyOrderStatus,
	"default" | "destructive" | "secondary" | "outline"
> = {
	accepted: "secondary",
	cancelled: "outline",
	expired: "outline",
	failed: "destructive",
	fulfilled: "default",
	held: "secondary",
	pending: "secondary",
};

const DAY_MS = 86_400_000;

/** What a flagged payment lost again: Titan+ days, gems or credits. */
function revokedLabel({ product, refund }: AdminKeyPayment): string {
	if (refund?.revokedMs) {
		return `Titan+ revoked (${Math.round(refund.revokedMs / DAY_MS)}d)`;
	}
	const taken = refund?.revokedAmount
		? `${productLabel(product, refund.revokedAmount, 0)} taken back`
		: "nothing revoked";
	return refund?.owedAmount
		? `${taken}, ${productLabel(product, refund.owedAmount, 0)} already spent`
		: taken;
}

/** Badge and "taken back" line of a flagged payment. */
export function refundSummary(payment: AdminKeyPayment): {
	badge: string;
	revoked: string;
} {
	return {
		badge:
			payment.refund?.reason === "STEAM_ROLLBACK"
				? "reversed on Steam"
				: "flagged",
		revoked: revokedLabel(payment),
	};
}

/**
 * Flagged without taking back what it paid: that stays possible once. With
 * everything already spent it was tried too, and the server refuses a second.
 */
export const canRevoke = ({ grantedMs, payout, refund }: AdminKeyPayment) =>
	Boolean(
		refund &&
			!(refund.revokedMs || refund.revokedAmount || refund.owedAmount) &&
			(grantedMs > 0 || payout > 0)
	);

/** A withdrawal this viewer may hand to the bot (the server decides, and checks it again). */
export const canApprove = (row: BotPayoutRow, enabled: boolean) =>
	enabled && row.canApprove;

/** The bot has it and has made no offer that is known, or Steam never ends the trade. */
export const canTakeBack = (row: BotPayoutRow) =>
	row.state === "approved" ||
	row.state === "sending" ||
	row.noEndSince !== null;
