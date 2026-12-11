// Pure rules of the key payments admin (unit-tested in admin-rules.test.ts).
import type { AdminKeyPayment, KeyOrderStatus } from "../types";

/** Every admin query of the trade bot; one invalidation refreshes both tabs. */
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

/** Query of /api/tradebot/admin/orders: "stuck" is a flag, not a status. */
export function ordersQuery(filter: OrderFilter, search: string, page: number) {
	return {
		limit: 50,
		page,
		q: search || undefined,
		status: filter && filter !== "stuck" ? filter : undefined,
		stuck: filter === "stuck" ? "true" : undefined,
	};
}

/** Held orders are never fulfilled by hand: the bot fulfils them once the trade is Complete. */
const FULFILLABLE: KeyOrderStatus[] = [
	"pending",
	"accepted",
	"expired",
	"failed",
];
/** Orders staff can close when the keys never arrived. */
const FAILABLE: KeyOrderStatus[] = ["pending", "held", "accepted"];

export const canFulfil = (status: KeyOrderStatus) =>
	FULFILLABLE.includes(status);

export const canClose = (status: KeyOrderStatus) => FAILABLE.includes(status);

const OFFER_ID = /^\d{1,20}$/u;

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

/** Badge and Titan+ line of a flagged payment. */
export function refundSummary(refund: NonNullable<AdminKeyPayment["refund"]>): {
	badge: string;
	revoked: string;
} {
	return {
		badge: refund.reason === "STEAM_ROLLBACK" ? "reversed on Steam" : "flagged",
		revoked: refund.revokedMs
			? `Titan+ revoked (${Math.round(refund.revokedMs / DAY_MS)}d)`
			: "nothing revoked",
	};
}

/** Flagged without removing Titan+: revoking stays possible once. */
export const canRevoke = (payment: AdminKeyPayment) =>
	Boolean(payment.refund && !payment.refund.revokedMs && payment.grantedMs > 0);
