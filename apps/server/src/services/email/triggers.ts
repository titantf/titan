// Enqueue calls for existing features, one helper per flow so the feature
// code changes by one line after its transaction commits. Every helper is
// fire and forget (never throws, never delays the response); the pipeline
// decides whether the player gets mail (address, preferences, suppression).
import { ProfileModel } from "@hype/db";

import { queueEmail } from "./queue";
import type { EnqueueEmailInput } from "./types";

type Id = { toString: () => string } | string;

/** Pending enqueues, so tests (and shutdown) can wait for them. */
const pending = new Set<Promise<unknown>>();

function fire(work: () => Promise<unknown>): void {
	const run = work().catch(() => undefined);
	pending.add(run);
	run.finally(() => pending.delete(run));
}

/** Wait for every enqueue started so far (tests). */
export async function settleEmailTriggers(): Promise<void> {
	await Promise.all([...pending]);
}

const send = (input: EnqueueEmailInput) => fire(() => queueEmail(input));

/** Polar order fulfilled (commerce/polar.ts handleOrderPaid). */
export function emailReceipt(order: {
	amountCents: number;
	currency: string;
	paidAt: Date;
	polarOrderId: string;
	productName: string;
	userId: Id;
}): void {
	send({
		data: {
			amountCents: order.amountCents,
			currency: order.currency,
			orderId: order.polarOrderId,
			paidAt: order.paidAt.toISOString(),
			productName: order.productName || "TITAN order",
		},
		idempotencyKey: `receipt:${order.polarOrderId}`,
		kind: "receipt",
		userId: String(order.userId),
	});
}

/**
 * A shop gift (cart, gift card or Titan+ gift) reached another player. A
 * replayed purchase or a "gift" to oneself sends nothing.
 */
export function emailGift(
	buyerUserId: Id,
	result: {
		items: readonly { name: string }[];
		purchaseId: string;
		recipient: { id: string } | null;
		replayed: boolean;
	}
): void {
	const { recipient } = result;
	if (
		result.replayed ||
		!recipient ||
		recipient.id === String(buyerUserId) ||
		result.items.length === 0
	) {
		return;
	}
	fire(async () => {
		const buyer = await ProfileModel.findOne({ userId: String(buyerUserId) })
			.select({ name: 1 })
			.lean<{ name?: string }>();
		await queueEmail({
			data: {
				fromName: (buyer?.name ?? "").slice(0, 64),
				items: result.items.slice(0, 50).map((i) => i.name.slice(0, 200)),
			},
			idempotencyKey: `gift-received:${result.purchaseId}`,
			kind: "gift-received",
			userId: recipient.id,
		});
	});
}

/** The partner accepted a trade offer: tell the sender (market/trades.ts). */
export function emailTradeAccepted(trade: {
	offerId: Id;
	partnerName: string;
	senderId: Id;
}): void {
	send({
		data: {
			offerId: String(trade.offerId),
			partnerName: trade.partnerName.slice(0, 64),
		},
		idempotencyKey: `trade-completed:${String(trade.offerId)}`,
		kind: "trade-completed",
		userId: String(trade.senderId),
	});
}

/** A Black Market listing sold: tell the seller (market/listings.ts). */
export function emailListingSold(sale: {
	itemLabel: string;
	listingId: Id;
	priceCents: number;
	sellerId: Id;
}): void {
	send({
		data: {
			itemLabel: sale.itemLabel.slice(0, 200) || "item",
			listingId: String(sale.listingId),
			priceCents: sale.priceCents,
		},
		idempotencyKey: `market-sold:${String(sale.listingId)}`,
		kind: "market-sold",
		userId: String(sale.sellerId),
	});
}

/** A ban was issued on the website or in game (admin/bans.ts, game server-admin). */
export function emailBanNotice(ban: {
	banId: Id;
	expiresAt: Date | null;
	reason: string;
	userId: Id;
}): void {
	send({
		data: {
			expiresAt: ban.expiresAt ? ban.expiresAt.toISOString() : null,
			reason: ban.reason.slice(0, 500) || "No reason given",
		},
		idempotencyKey: `ban-notice:${String(ban.banId)}`,
		kind: "ban-notice",
		userId: String(ban.userId),
	});
}

/**
 * Staff replied to a ticket (support/tickets.ts). A ban appeal closed by
 * staff is an appeal result (required mail); any other staff reply is a
 * ticket reply.
 */
export function emailTicketReply(reply: {
	appeal: boolean;
	closed: boolean;
	ownerId: Id;
	replyId: string;
	subject: string;
	ticketNumber: number;
}): void {
	if (reply.appeal && reply.closed) {
		send({
			data: { ticketNumber: reply.ticketNumber },
			idempotencyKey: `appeal-result:${reply.ticketNumber}:${reply.replyId}`,
			kind: "appeal-result",
			userId: String(reply.ownerId),
		});
		return;
	}
	send({
		data: {
			appeal: reply.appeal,
			closed: reply.closed,
			subject: reply.subject.slice(0, 200),
			ticketNumber: reply.ticketNumber,
		},
		idempotencyKey: `ticket-reply:${reply.replyId}`,
		kind: "ticket-reply",
		userId: String(reply.ownerId),
	});
}
