// Enqueue calls for existing features, one helper per flow so the feature
// code changes by one line after its transaction commits. Every helper is
// fire and forget (never throws, never delays the response); the pipeline
// decides whether the player gets mail (address, preferences, suppression).
import { plainPlayerName, plainText } from "@hype/contracts/colour-codes";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import {
	PaymentOrderModel,
	ProfileModel,
	StoreItemModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";

import { trackPost } from "../../lib/discord-work";
import { inventoryCopies, withCopy } from "../inventory/item-copies";
import { hidesItem } from "../inventory/present-view";
import { amountsFor } from "../market/trade-tax";
import { type OfferLean, tradeRef } from "../market/trade-views";
import { banThatHolds } from "./ban-that-holds";
import { mailItem, type StoreItemLike } from "./mail-item";
import { queueEmail } from "./queue";
import type { EnqueueEmailInput } from "./types";

type Id = { toString: () => string } | string;

/** Pending enqueues, so tests can wait for them. */
const pending = new Set<Promise<unknown>>();

function fire(work: () => Promise<unknown>): void {
	const run = work().catch(() => undefined);
	pending.add(run);
	// Nothing else remembers this mail yet: a shutdown waits for it (#6677).
	trackPost(run);
	run.finally(() => pending.delete(run));
}

/** Wait for every enqueue started so far (tests). */
export async function settleEmailTriggers(): Promise<void> {
	await Promise.all([...pending]);
}

const send = (input: EnqueueEmailInput) => fire(() => queueEmail(input));

type ItemLean = StoreItemLike & { _id: Id };

async function storeItems(ids: readonly Id[]): Promise<Map<string, ItemLean>> {
	const rows = await StoreItemModel.find({ _id: { $in: ids.map(String) } })
		.select({ image: 1, name: 1, quality: 1, type: 1 })
		.lean<ItemLean[]>();
	return new Map(rows.map((r) => [String(r._id), r]));
}

/** Gift card values that have their own still (public/art/brand-cards). */
const GIFT_CARD_STILLS = new Set([1, 5, 10, 25, 50, 100, 200, 500, 1000]);

/**
 * The card still a receipt shows, from the payment's product slug: the Titan+
 * pass, or the gift card of the value bought (the plain gift card for any
 * other value). Null for anything else.
 */
export function receiptArt(
	slug: string | null | undefined,
	fulfilment: { creditsCents?: unknown } | null | undefined
): string | null {
	if (slug === "titan-plus") {
		return "titan-plus-pass";
	}
	if (slug !== "giftcard") {
		return null;
	}
	const dollars = Number(fulfilment?.creditsCents ?? 0) / 100;
	return Number.isInteger(dollars) && GIFT_CARD_STILLS.has(dollars)
		? `gift-card-${dollars}`
		: "gift-card";
}

/** Polar order fulfilled (commerce/polar.ts handleOrderPaid). */
export function emailReceipt(order: {
	amountCents: number;
	currency: string;
	paidAt: Date;
	polarOrderId: string;
	productName: string;
	userId: Id;
}): void {
	fire(async () => {
		const payment = await PaymentOrderModel.findOne({
			polarOrderId: order.polarOrderId,
		})
			.select({ fulfilment: 1, slug: 1 })
			.lean<{ fulfilment?: { creditsCents?: unknown }; slug?: string }>();
		await queueEmail({
			data: {
				amountCents: order.amountCents,
				currency: order.currency,
				orderId: order.polarOrderId,
				paidAt: order.paidAt.toISOString(),
				productArt: receiptArt(payment?.slug, payment?.fulfilment),
				productName: order.productName || "Titan order",
				waitsForStaff: payment?.slug === "exchange",
			},
			idempotencyKey: `receipt:${order.polarOrderId}`,
			kind: "receipt",
			userId: String(order.userId),
		});
	});
}

/** A player's name as mail shows it: without in-game colour codes and tags. */
const senderName = (name: string | undefined): string =>
	plainPlayerName(name).slice(0, 64);

/**
 * A shop gift (cart, gift card or Titan+ gift) reached another player. A
 * replayed purchase or a "gift" to oneself sends nothing.
 */
export function emailGift(
	buyerUserId: Id,
	result: {
		items: readonly { id: string; name: string; quality?: string }[];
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
			.select({ avatar: 1, name: 1 })
			.lean<{ avatar?: string; name?: string }>();
		const gifted = result.items.slice(0, 50);
		const store = await storeItems(gifted.map((i) => i.id));
		await queueEmail({
			data: {
				fromAvatarUrl: buyer?.avatar || null,
				fromName: senderName(buyer?.name),
				items: gifted.map((i) =>
					mailItem(store.get(i.id) ?? { name: i.name, quality: i.quality })
				),
			},
			idempotencyKey: `gift-received:${result.purchaseId}`,
			kind: "gift-received",
			userId: recipient.id,
		});
	});
}

/**
 * A wrapped present one player sent another (inventory/gift-send.ts). The mail
 * says a present came, never what is inside. `noticeId` is the notification of
 * this one gift, so the same present sent on or back later is a new mail.
 */
export function emailPresent(gift: {
	fromUserId: Id;
	noticeId: Id;
	toUserId: Id;
}): void {
	fire(async () => {
		const sender = await ProfileModel.findOne({
			userId: String(gift.fromUserId),
		})
			.select({ avatar: 1, name: 1 })
			.lean<{ avatar?: string; name?: string }>();
		await queueEmail({
			data: {
				fromAvatarUrl: sender?.avatar || null,
				fromName: senderName(sender?.name),
				items: [PRESENT_NAME],
			},
			idempotencyKey: `gift-received:${String(gift.noticeId)}`,
			kind: "gift-received",
			userId: String(gift.toUserId),
		});
	});
}

interface TradeItemLean {
	inventoryItemId: Id;
	itemId: Id;
	ownerId: Id;
	serial?: number | null;
}

/** One traded item; a present somebody else wrapped does not say its item. */
function tradedItem(
	row: TradeItemLean,
	item: ItemLean,
	copy: ItemCopyView | undefined
) {
	const serial = row.serial && row.serial > 0 ? row.serial : null;
	return {
		...mailItem(withCopy(item, copy)),
		serial: hidesItem(copy?.wrap) ? null : serial,
	};
}

/** One side of a trade: its items (with their serials), then credits and gems. */
function tradeSide(
	rows: readonly TradeItemLean[],
	store: Map<string, ItemLean>,
	copies: ReadonlyMap<string, ItemCopyView>,
	{ credits, gems }: { credits: number; gems: number }
) {
	return [
		...rows.flatMap((r) => {
			const item = store.get(String(r.itemId));
			const copy = copies.get(String(r.inventoryItemId));
			return item ? [tradedItem(r, item, copy)] : [];
		}),
		...(credits > 0 ? [{ amount: credits, currency: "credits" as const }] : []),
		...(gems > 0 ? [{ amount: gems, currency: "gems" as const }] : []),
	].slice(0, 100);
}

type OfferRecord = Pick<
	OfferLean,
	| "_id"
	| "createdAt"
	| "endedAt"
	| "expiresAt"
	| "gems"
	| "legacyId"
	| "money"
	| "partnerGems"
	| "partnerId"
	| "partnerMoney"
	| "senderId"
	| "taxPercent"
>;

const STEAM_ID64 = /^\d{17}$/;

/**
 * A trade as the mail shows it, from the offer record: both sides seen by
 * `viewer` (sender or partner), the other player's name, avatar and profile,
 * the short reference and the dates. Null when the offer is gone.
 */
async function loadTrade(offerId: Id, viewer: "partner" | "sender") {
	const offer = await TradeOfferModel.findById(String(offerId))
		.select({
			createdAt: 1,
			endedAt: 1,
			expiresAt: 1,
			gems: 1,
			legacyId: 1,
			money: 1,
			partnerGems: 1,
			partnerId: 1,
			partnerMoney: 1,
			senderId: 1,
			taxPercent: 1,
		})
		.lean<OfferRecord>();
	if (!offer) {
		return null;
	}
	const rows = await TradeItemModel.find({ tradeId: offer._id })
		.select({ inventoryItemId: 1, itemId: 1, ownerId: 1, serial: 1 })
		.lean<TradeItemLean[]>();
	const to = String(viewer === "sender" ? offer.senderId : offer.partnerId);
	const [store, copies, other] = await Promise.all([
		storeItems(rows.map((r) => r.itemId)),
		inventoryCopies(
			rows.map((r) => r.inventoryItemId),
			to
		),
		ProfileModel.findOne({
			userId: viewer === "sender" ? offer.partnerId : offer.senderId,
		})
			.select({ avatar: 1, name: 1, steamId: 1 })
			.lean<{ avatar?: string; name?: string; steamId?: string }>(),
	]);
	const bySender = (r: TradeItemLean) =>
		String(r.ownerId) === String(offer.senderId);
	const amounts = amountsFor(offer, viewer);
	const senderSide = tradeSide(
		rows.filter(bySender),
		store,
		copies,
		amounts.sender
	);
	const partnerSide = tradeSide(
		rows.filter((r) => !bySender(r)),
		store,
		copies,
		amounts.partner
	);
	const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
	return {
		data: {
			offerId: String(offer._id),
			partnerAvatarUrl: other?.avatar || null,
			partnerName: senderName(other?.name),
			partnerSteamId:
				other?.steamId && STEAM_ID64.test(other.steamId) ? other.steamId : null,
			sentAt: iso(offer.createdAt),
			tradeRef: tradeRef(offer),
		},
		/** The other player's user id. */
		from: String(viewer === "sender" ? offer.partnerId : offer.senderId),
		iso,
		offer,
		partnerSide,
		senderSide,
		/** The user the mail goes to. */
		to,
	};
}

/**
 * A new trade offer: show the partner both sides, who sent it and when it
 * expires (market/trade-send.ts). At most one mail per sender and partner an
 * hour, so a burst of offers is one email (the site notification shows them
 * all).
 */
export function emailTradeOffer(offerId: Id): void {
	fire(async () => {
		const trade = await loadTrade(offerId, "partner");
		if (!trade) {
			return;
		}
		const hour = Math.floor(trade.offer.createdAt.getTime() / 3_600_000);
		await queueEmail({
			data: {
				...trade.data,
				asked: trade.partnerSide,
				expiresAt: trade.iso(trade.offer.expiresAt),
				offered: trade.senderSide,
			},
			idempotencyKey: `trade-offer:${trade.to}:${trade.from}:${hour}`,
			kind: "trade-offer",
			userId: trade.to,
		});
	});
}

/**
 * The partner accepted a trade offer: tell the sender (market/trades.ts) what
 * they gave and got, who with and when, read from the trade record.
 */
export function emailTradeAccepted(trade: { offerId: Id }): void {
	fire(async () => {
		const loaded = await loadTrade(trade.offerId, "sender");
		if (!loaded) {
			return;
		}
		await queueEmail({
			data: {
				...loaded.data,
				acceptedAt: loaded.iso(loaded.offer.endedAt),
				gave: loaded.senderSide,
				got: loaded.partnerSide,
			},
			idempotencyKey: `trade-completed:${loaded.data.offerId}`,
			kind: "trade-completed",
			userId: loaded.to,
		});
	});
}

/** A Market listing sold: tell the seller (market/listings.ts, listing-trade.ts). */
export function emailListingSold(sale: {
	feeCents: number;
	/** The sold copy (market ItemView); null when it could not be loaded. */
	item: StoreItemLike | null;
	itemLabel: string;
	/** How many items the buyer gave for it (a listing that asks for items). */
	itemsReceived?: number;
	listingId: Id;
	netCents: number;
	priceCents: number;
	sellerId: Id;
	soldAt: Date;
}): void {
	const item = sale.item ? mailItem(sale.item) : null;
	send({
		data: {
			detail: item?.detail ?? null,
			feeCents: sale.feeCents,
			imageUrl: item?.imageUrl ?? null,
			itemLabel: item?.name ?? (sale.itemLabel.slice(0, 200) || "item"),
			itemsReceived: sale.itemsReceived ?? 0,
			listingId: String(sale.listingId),
			netCents: sale.netCents,
			priceCents: sale.priceCents,
			quality: item?.quality ?? null,
			soldAt: sale.soldAt.toISOString(),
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
	fire(async () => {
		const { expiresAt, reason } = await banThatHolds(ban);
		await queueEmail({
			data: {
				expiresAt: expiresAt ? expiresAt.toISOString() : null,
				reason: reason.slice(0, 500) || "No reason given",
			},
			idempotencyKey: `ban-notice:${String(ban.banId)}`,
			kind: "ban-notice",
			userId: String(ban.userId),
		});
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
	/** The staff reply (ticket markdown); its start is quoted in the mail. */
	message?: string;
	ownerId: Id;
	replyId: string;
	/** Display name of the staff member who replied. */
	staffName?: string;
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
			excerpt: replyExcerpt(reply.message ?? ""),
			staffName: (reply.staffName ?? "").slice(0, 64),
			subject: reply.subject.slice(0, 200),
			ticketNumber: reply.ticketNumber,
		},
		idempotencyKey: `ticket-reply:${reply.replyId}`,
		kind: "ticket-reply",
		userId: String(reply.ownerId),
	});
}

const EXCERPT_MAX = 300;
const MD_LINK = /!?\[([^\]]*)\]\([^)]*\)/g;
const MD_MARKS = /(\*\*|__|`|^#{1,6}\s+|^>\s?)/gm;
const BLANK_LINES = /\n{3,}/g;

/** The first 300 characters of a ticket reply as plain text (no markdown marks). */
export function replyExcerpt(message: string): string {
	const text = plainText(message)
		.replace(MD_LINK, "$1")
		.replace(MD_MARKS, "")
		.replace(BLANK_LINES, "\n\n")
		.trim();
	if (text.length <= EXCERPT_MAX) {
		return text;
	}
	return `${text.slice(0, EXCERPT_MAX - 1).trimEnd()}\u2026`;
}
