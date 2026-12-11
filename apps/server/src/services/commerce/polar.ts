// Polar fulfilment (registered into @hype/auth/lib/polar-hooks at startup).
//
// Products (ids from env):
//   POLAR_PRODUCT_TITAN_PLUS  "titan-plus"  subscription (or one-time with metadata.months)
//   POLAR_PRODUCT_GIFTCARD    "giftcard"    one-time; metadata.credits = site credits ($) per unit
//   POLAR_PRODUCT_EXP_PACK    "exp-pack"    one-time; metadata.itemId = StoreItem id / legacy item_id
//   POLAR_PRODUCT_EXCHANGE    (optional, pay-what-you-want) TF2 keys / refined orders
//
// Every order is fulfilled exactly once: a PaymentOrder keyed by the Polar
// order id is written in the same transaction as the grant.
//
// Checkouts are created by the server only (./checkout), which records a
// CheckoutIntent. Order metadata is never trusted for who receives a gift
// card, and an order whose net amount is $0, discounted or below the
// server-set price is recorded as failed ("amount mismatch") instead of
// being fulfilled. Refunds live in ./polar-refund.
import type {
	PolarFailure,
	PolarFulfilment,
	PolarOrder,
	PolarSubscription,
	SubscriptionEvent,
} from "@hype/auth/lib/polar-hooks";
import {
	ActivityModel,
	CheckoutIntentModel,
	DonationModel,
	mongoose,
	PaymentOrderModel,
	PLUS_MONTH_MS,
	PlusSubscriptionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { logEvent } from "../../lib/request-log";
import { createCoupon, generateGiftCode } from "./coupons";
import { CommerceError } from "./errors";
import { markTf2OrderPaid } from "./exchange-tf2";
import { getStoreItem } from "./items";
import { grantPaid } from "./paid-items";
import {
	broadcastPlusContribution,
	extendPlus,
	hasHadPlus,
	notifyPlusRenewed,
	shortenPlus,
} from "./plus";
// biome-ignore lint/suspicious/noImportCycles: polar.ts and polar-refund.ts only call each other inside webhook handlers, never at module load
import { handleOrderRefunded } from "./polar-refund";
import type { ClientSession, ObjectId } from "./types";
import type { CommerceProfile } from "./users";
import { getProfileByUserId, notify } from "./users";

export interface PolarProductIds {
	exchange?: string | undefined;
	expPack?: string | undefined;
	giftcard?: string | undefined;
	titanPlus?: string | undefined;
}

export type PolarSlug =
	| "titan-plus"
	| "giftcard"
	| "exp-pack"
	| "exchange"
	| "unknown";

const DAY_MS = 86_400_000;
/** Fallback when a gift card product has no `credits` metadata: $1 paid → $100 credits. */
export const GIFTCARD_CREDIT_CENTS_PER_USD_CENT = 100;

export function slugFor(
	productId: string | null | undefined,
	ids: PolarProductIds
): PolarSlug {
	if (!productId) {
		return "unknown";
	}
	if (productId === ids.titanPlus) {
		return "titan-plus";
	}
	if (productId === ids.giftcard) {
		return "giftcard";
	}
	if (productId === ids.expPack) {
		return "exp-pack";
	}
	if (productId === ids.exchange) {
		return "exchange";
	}
	return "unknown";
}

const metaNumber = (
	meta: Record<string, unknown> | null | undefined,
	key: string
): number | null => {
	const raw = meta?.[key];
	const n = typeof raw === "number" ? raw : Number(raw);
	return Number.isFinite(n) && n > 0 ? n : null;
};

const metaString = (
	meta: Record<string, unknown> | null | undefined,
	key: string
): string | null => {
	const raw = meta?.[key];
	return typeof raw === "string" && raw ? raw : null;
};

/** Titan+ duration bought by an order. */
export function plusDurationMs(order: PolarOrder): number {
	const months = metaNumber(order.product?.metadata, "months");
	if (months) {
		return Math.round(months) * PLUS_MONTH_MS;
	}
	const sub = order.subscription;
	if (sub) {
		const count = Math.max(1, sub.recurring_interval_count ?? 1);
		switch (sub.recurring_interval) {
			case "year":
				return 12 * count * PLUS_MONTH_MS;
			case "week":
				return 7 * count * DAY_MS;
			case "day":
				return count * DAY_MS;
			default:
				return count * PLUS_MONTH_MS;
		}
	}
	return PLUS_MONTH_MS;
}

export const userIdOf = (order: {
	customer: { external_id?: string | null };
}) => {
	const id = order.customer.external_id;
	return id && mongoose.Types.ObjectId.isValid(id) ? id : null;
};

export type Fulfilled = Record<string, unknown>;

/** What the server recorded when it created the checkout (see ./checkout). */
interface Intent {
	exchangeOrderId?: ObjectId | null;
	expectedCents?: number | null;
	recipientId?: ObjectId | null;
	slug: string;
}

function findIntent(
	order: PolarOrder,
	userId: string,
	session: ClientSession
): Promise<Intent | null> {
	if (!order.checkout_id) {
		return Promise.resolve(null);
	}
	return CheckoutIntentModel.findOne(
		{ polarCheckoutId: order.checkout_id, userId },
		null,
		{ session }
	).lean<Intent>();
}

/**
 * Why an order must not be fulfilled at face value, or null. No discount is
 * honoured (server checkouts disable codes), $0 orders (trials, 100% codes)
 * grant nothing, and server-priced orders must be paid in full.
 */
export function amountProblem(
	order: Pick<PolarOrder, "discount_amount" | "discount_id" | "net_amount">,
	expectedCents?: number | null
): string | null {
	if ((order.discount_amount ?? 0) > 0 || order.discount_id) {
		return "amount mismatch: discount applied";
	}
	if (!(order.net_amount > 0)) {
		return "amount mismatch: nothing paid";
	}
	if (typeof expectedCents === "number" && order.net_amount < expectedCents) {
		return "amount mismatch: paid below price";
	}
	return null;
}

export interface PlusPurchaseGrant {
	/** Amount paid in cents of `currency` (donation ledger / monthly goal). */
	amountCents: number;
	currency: string;
	/** Duration bought, before the first-time bonus month. */
	durationMs: number;
	/** Purchase is eligible for the one-time first-subscription bonus month. */
	firstTimeEligible: boolean;
	/** Staff member who recorded the payment (manual fulfilment). */
	grantedById?: ObjectId | string | undefined;
	/** PaymentOrder this grant belongs to (Donation link + activity ref). */
	paymentOrderId: ObjectId;
}

/**
 * Titan+ grant for a paid purchase (Polar order, TF2 key payment, ...):
 * extends Titan+ (+1 bonus month for first-time subscribers), records the
 * Donation, sends the welcome notification and the feed activity. Callers
 * provide idempotency (a unique PaymentOrder) and the transaction `session`.
 */
export async function grantPlusPurchase(
	profile: CommerceProfile,
	grant: PlusPurchaseGrant,
	session: ClientSession
): Promise<{ bonusMonth: boolean; grantedMs: number; plusUntil: string }> {
	const firstTime =
		grant.firstTimeEligible && !(await hasHadPlus(profile, session));
	const grantedMs = grant.durationMs + (firstTime ? PLUS_MONTH_MS : 0);
	const until = await extendPlus(profile.userId, grantedMs, session);
	await DonationModel.create(
		[
			{
				amountCents: grant.amountCents,
				currency: grant.currency,
				...(grant.grantedById ? { grantedById: grant.grantedById } : {}),
				months: Math.round(grantedMs / PLUS_MONTH_MS),
				paymentOrderId: grant.paymentOrderId,
				steamId: profile.steamId,
				type: "plus",
				userId: profile.userId,
			},
		],
		{ session }
	);
	await notifyPlusRenewed(profile.userId, until, session);
	await broadcastPlusContribution(
		{
			amountCents: grant.amountCents,
			currency: grant.currency,
			months: Math.round(grantedMs / PLUS_MONTH_MS),
			name: profile.name ?? "",
		},
		session
	);
	await ActivityModel.create(
		[
			{
				actorId: profile.userId,
				payload: {
					amountCents: grant.amountCents,
					currency: grant.currency,
					months: Math.round(grantedMs / PLUS_MONTH_MS),
				},
				refId: String(grant.paymentOrderId),
				refType: "PaymentOrder",
				type: "plus.purchase",
			},
		],
		{ session }
	);
	return { bonusMonth: firstTime, grantedMs, plusUntil: until.toISOString() };
}

function fulfilPlus(
	order: PolarOrder,
	profile: CommerceProfile,
	paymentOrderId: ObjectId,
	session: ClientSession
): Promise<Fulfilled> {
	return grantPlusPurchase(
		profile,
		{
			amountCents: order.total_amount,
			currency: order.currency.toUpperCase(),
			durationMs: plusDurationMs(order),
			firstTimeEligible: ["purchase", "subscription_create"].includes(
				order.billing_reason
			),
			paymentOrderId,
		},
		session
	);
}

async function fulfilGiftCard(
	order: PolarOrder,
	profile: CommerceProfile,
	paymentOrderId: ObjectId,
	intent: Intent | null,
	session: ClientSession
): Promise<Fulfilled> {
	const perUnit = metaNumber(order.product?.metadata, "credits");
	const creditsCents = perUnit
		? Math.round(perUnit * 100)
		: order.net_amount * GIFTCARD_CREDIT_CENTS_PER_USD_CENT;
	const code = generateGiftCode();
	const coupon = await createCoupon(
		{
			code,
			comments: `Gift card (${order.product?.name ?? "Polar"})`,
			kind: "giftcard",
			paymentOrderId,
			purchasedById: profile.userId,
			reward: { amount: creditsCents, type: "credits" },
			uses: 1,
			validSeconds: 0,
		},
		session
	);
	// Optional recipient picked when the server created the checkout (never
	// read from order metadata, which a third party could have set).
	const recipientId = intent?.recipientId ? String(intent.recipientId) : null;
	const valid = Boolean(recipientId);
	await notify(
		{
			message: valid
				? `${profile.name ?? "Someone"} sent you a gift card worth $${(creditsCents / 100).toFixed(2)} credits. Redeem code ${code} on the Promotions page.`
				: `Your gift card worth $${(creditsCents / 100).toFixed(2)} credits is ready. Code: ${code} — redeem it on the Promotions page or share it with a friend.`,
			payload: { code, couponId: String(coupon?._id) },
			recipientId: recipientId ?? profile.userId,
			senderId: valid ? profile.userId : undefined,
			title: valid ? "New Gift" : "Gift Card Ready",
			type: "giftcard.issued",
		},
		session
	);
	return {
		code,
		couponId: String(coupon?._id),
		creditsCents,
		...(recipientId ? { recipientId } : {}),
	};
}

async function fulfilExpPack(
	order: PolarOrder,
	profile: CommerceProfile,
	session: ClientSession
): Promise<Fulfilled> {
	const meta = order.product?.metadata;
	const itemRef =
		metaString(meta, "itemId") ?? String(metaNumber(meta, "itemId") ?? "");
	if (!itemRef) {
		throw new Error("exp-pack product has no metadata.itemId");
	}
	const item = await getStoreItem(itemRef, session);
	const quantity = Math.min(100, Math.round(metaNumber(meta, "quantity") ?? 1));
	const ids = await grantPaid(order, profile, item._id, quantity, session);
	await notify(
		{
			message: `Your purchase of ${quantity}× ${item.name} has been delivered to your inventory.`,
			payload: { itemId: String(item._id) },
			recipientId: profile.userId,
			title: "Order Delivered",
			type: "exppack.delivered",
		},
		session
	);
	return {
		inventoryIds: ids.map(String),
		itemId: String(item._id),
	};
}

/** order.paid → fulfil once. */
export async function handleOrderPaid(
	order: PolarOrder,
	ids: PolarProductIds
): Promise<void> {
	const slug = slugFor(order.product_id, ids);
	const userId = userIdOf(order);
	await withTransaction(async (session) => {
		const existing = await PaymentOrderModel.findOne(
			{ polarOrderId: order.id },
			null,
			{ session }
		);
		if (existing && existing.status !== "processing") {
			return; // already fulfilled / refunded / failed
		}
		const payment =
			existing ??
			(
				await PaymentOrderModel.create(
					[
						{
							amountCents: order.total_amount,
							billingReason: order.billing_reason,
							currency: order.currency,
							polarCustomerId: order.customer_id,
							polarOrderId: order.id,
							polarProductId: order.product_id ?? "",
							polarSubscriptionId: order.subscription_id ?? undefined,
							productName: order.product?.name ?? order.description,
							slug,
							userId: userId ?? undefined,
						},
					],
					{ session }
				)
			)[0];
		if (!payment) {
			throw new Error("payment order insert failed");
		}
		const outcome = await fulfilOrder(
			order,
			slug,
			userId,
			payment._id,
			session
		);
		await PaymentOrderModel.updateOne(
			{ _id: payment._id },
			{
				$set: {
					fulfilledAt: new Date(),
					fulfilment: outcome.fulfilment,
					status: outcome.status,
				},
			},
			{ session }
		);
	});
}

interface Outcome {
	fulfilment: Fulfilled;
	status: "fulfilled" | "failed";
}

const failed = (reason: string): Outcome => ({
	fulfilment: { reason },
	status: "failed",
});

async function fulfilOrder(
	order: PolarOrder,
	slug: PolarSlug,
	userId: string | null,
	paymentId: ObjectId,
	session: ClientSession
): Promise<Outcome> {
	if (!userId) {
		return failed("customer has no externalId");
	}
	// Only a missing profile is a permanent failure. Anything else (a
	// transient database error) must abort the transaction so the webhook
	// answers non-2xx and Polar redelivers, instead of recording a paid order
	// as failed for good.
	const profile = await getProfileByUserId(userId, session).catch(
		(error: unknown) => {
			if (
				error instanceof CommerceError &&
				error.code === "PROFILE_NOT_FOUND"
			) {
				return null;
			}
			throw error;
		}
	);
	if (!profile) {
		return failed("no profile for customer");
	}
	const intent = await findIntent(order, userId, session);
	const problem = amountProblem(order, intent?.expectedCents);
	if (problem) {
		return failed(problem);
	}
	switch (slug) {
		case "titan-plus":
			return {
				fulfilment: await fulfilPlus(order, profile, paymentId, session),
				status: "fulfilled",
			};
		case "giftcard":
			return {
				fulfilment: await fulfilGiftCard(
					order,
					profile,
					paymentId,
					intent,
					session
				),
				status: "fulfilled",
			};
		case "exp-pack":
			return {
				fulfilment: await fulfilExpPack(order, profile, session),
				status: "fulfilled",
			};
		case "exchange": {
			const exchangeOrderId = intent?.exchangeOrderId
				? String(intent.exchangeOrderId)
				: metaString(order.metadata, "exchangeOrderId");
			if (!exchangeOrderId) {
				return failed("no exchangeOrderId");
			}
			const result = await markTf2OrderPaid(
				exchangeOrderId,
				userId,
				order.net_amount,
				paymentId,
				session
			);
			return {
				fulfilment: { exchangeOrderId, ...result },
				status: result.ok ? "fulfilled" : "failed",
			};
		}
		default:
			return failed("unknown product");
	}
}

/** subscription.active / canceled / revoked → PlusSubscription state. */
export async function handleSubscription(
	sub: PolarSubscription,
	event: SubscriptionEvent,
	ids: PolarProductIds
): Promise<void> {
	if (slugFor(sub.product_id, ids) !== "titan-plus") {
		return;
	}
	const userId = userIdOf(sub);
	if (!userId) {
		return;
	}
	await withTransaction(async (session) => {
		const before = await PlusSubscriptionModel.findOneAndUpdate(
			{ polarSubscriptionId: sub.id },
			{
				$set: {
					cancelAtPeriodEnd: sub.cancel_at_period_end,
					currentPeriodEnd: new Date(sub.current_period_end),
					status: event === "revoked" ? "revoked" : sub.status,
					userId,
					...(event === "revoked" ? { revokedAt: new Date() } : {}),
				},
			},
			{ returnDocument: "before", session, upsert: true }
		).lean<{ revokedAt?: Date | null }>();
		// Revocation ends access now: take back the unused part of the period, once.
		if (event === "revoked" && !before?.revokedAt) {
			const remaining = new Date(sub.current_period_end).getTime() - Date.now();
			if (remaining > 0) {
				await shortenPlus(userId, remaining, session);
			}
		}
	});
}

/**
 * A failed fulfilment (Polar redelivers it): an error-level event with the
 * Polar event, object id and stack, on the webhook request's wide event.
 */
export function reportPolarFailure(failure: PolarFailure, error: unknown) {
	logEvent(
		"error",
		{
			action: "polar.fulfilment_failed",
			polar: { event: failure.event, id: failure.id },
		},
		error
	);
}

export function createPolarFulfilment(ids: PolarProductIds): PolarFulfilment {
	return {
		onFailure: reportPolarFailure,
		orderPaid: (order) => handleOrderPaid(order, ids),
		orderRefunded: (order) => handleOrderRefunded(order),
		subscriptionChanged: (sub, event) => handleSubscription(sub, event, ids),
	};
}
