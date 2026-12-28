// Where a card checkout stands, for the page Polar sends the buyer back to
// and for Billing. The CheckoutIntent written when the checkout was made
// (./checkout) names its owner, and the payment that came in for it is noted
// on it by ./payment-outcome.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import type { CheckoutState, CheckoutStatus } from "@hype/contracts/commerce";
import {
	CheckoutIntentModel,
	ExchangeOrderModel,
	PaymentOrderModel,
	type PaymentOrderStatus,
	ProfileModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { CommerceError } from "./errors";
import type { ObjectId } from "./types";

type Slug = CheckoutStatus["slug"];

interface IntentRow {
	_id: ObjectId;
	createdAt?: Date | null;
	exchangeOrderId?: ObjectId | null;
	paymentOrderId?: ObjectId | null;
	polarCheckoutId: string;
	/** Gift cards: the friend picked at the checkout. */
	recipientId?: ObjectId | null;
	slug: Slug;
}

const STATE_OF: Record<PaymentOrderStatus, CheckoutState> = {
	failed: "failed",
	fulfilled: "delivered",
	partially_refunded: "delivered",
	processing: "waiting",
	refunded: "refunded",
};

/** A paid TF2 order is "paid" until staff closed it one way or another. */
const TF2_STATE_OF: Record<string, CheckoutState | undefined> = {
	cancelled: "refunded",
	delivered: "delivered",
	failed: "failed",
	refunded: "refunded",
};

async function stateOf(intent: IntentRow): Promise<CheckoutState> {
	if (!intent.paymentOrderId) {
		return "waiting";
	}
	const payment = await PaymentOrderModel.findById(intent.paymentOrderId, {
		status: 1,
	}).lean<{ status: PaymentOrderStatus }>();
	const state = payment ? STATE_OF[payment.status] : "waiting";
	if (state !== "delivered" || !intent.exchangeOrderId) {
		return state;
	}
	const order = await ExchangeOrderModel.findById(intent.exchangeOrderId, {
		status: 1,
	}).lean<{ status: string }>();
	return TF2_STATE_OF[order?.status ?? ""] ?? "paid";
}

/** The friend a delivered gift card was for, and whether they got the code. */
async function friendOf(intent: IntentRow): Promise<CheckoutStatus["friend"]> {
	if (!intent.recipientId) {
		return;
	}
	const [payment, profile] = await Promise.all([
		PaymentOrderModel.findById(intent.paymentOrderId, {
			fulfilment: 1,
		}).lean<{ fulfilment?: { recipientId?: unknown } | null }>(),
		ProfileModel.findOne({ userId: intent.recipientId }, "name").lean<{
			name?: string | null;
		}>(),
	]);
	return {
		name: plainPlayerName(profile?.name),
		// Only noted when the code went to the friend (./polar-fulfil).
		sent: Boolean(payment?.fulfilment?.recipientId),
	};
}

/**
 * The state of the player's own checkout. Someone else's checkout is "not
 * found", like one that does not exist.
 */
export async function checkoutStatus(
	userId: string,
	polarCheckoutId: string
): Promise<CheckoutStatus> {
	const intent = await CheckoutIntentModel.findOne({
		polarCheckoutId,
		userId,
	}).lean<IntentRow>();
	if (!intent) {
		throw new CommerceError(
			404,
			"CHECKOUT_NOT_FOUND",
			"This checkout is not on your account"
		);
	}
	const state = await stateOf(intent);
	const friend = state === "delivered" ? await friendOf(intent) : undefined;
	return { ...(friend ? { friend } : {}), slug: intent.slug, state };
}

/**
 * How long Billing lists a checkout as waiting. A payment normally arrives in
 * seconds, and commerce-recover-card-orders fetches a missed one within about
 * an hour; after this the checkout was most likely never paid.
 */
export const WAITING_SHOWN_MS = 3 * 60 * 60 * 1000;

/** The player's newest checkouts without a payment, for Billing. */
export async function waitingCheckouts(
	userId: ObjectId | string,
	now = new Date()
): Promise<{ checkoutId: string; createdAt: string; slug: Slug }[]> {
	const intents = await CheckoutIntentModel.find({
		createdAt: { $gte: new Date(now.getTime() - WAITING_SHOWN_MS) },
		paymentOrderId: null,
		userId,
	})
		.sort({ createdAt: -1 })
		.limit(5)
		.lean<IntentRow[]>();
	return intents.map((intent) => ({
		checkoutId: intent.polarCheckoutId,
		createdAt: createdIsoOf(intent),
		slug: intent.slug,
	}));
}
