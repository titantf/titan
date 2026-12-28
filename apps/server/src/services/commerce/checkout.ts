// Real-money checkouts (Polar). The client only says *what* it wants (a
// product slug, optionally a gift card recipient); the server picks the Polar
// product, price, metadata and return URL, disables discount codes and
// trials, and records a CheckoutIntent keyed by the Polar checkout id.
// Fulfilment (./polar) trusts the intent, never client-supplied metadata.
import type { CheckoutSlug } from "@hype/contracts/commerce";
import { CheckoutIntentModel } from "@hype/db";
import { logEvent } from "../../lib/request-log";
import { assertMayTrade } from "../core/trade-bans";
import { blockRefusal } from "../social/block-checks";
import { CommerceError } from "./errors";
import { dropUnstartedOrder } from "./exchange-tf2";
import { isLifetime } from "./plus";
import type { PolarProductIds } from "./polar";
import { hasRenewingPlus } from "./staff-perk";
import type { ObjectId } from "./types";
import { getProfileByUserId, getRecipient } from "./users";

type IntentSlug = CheckoutSlug | "exchange";

/** What the Polar API is asked for (a subset of its CheckoutCreate). */
export interface PolarCheckoutParams {
	allowDiscountCodes: false;
	allowTrial: false;
	/** Only for pay-what-you-want products (TF2 orders): server-set price. */
	amount?: number;
	externalCustomerId: string;
	metadata: Record<string, string>;
	products: [string];
}

/** Creates the checkout at Polar; injected so tests need no network. */
export type CreatePolarCheckout = (
	params: PolarCheckoutParams
) => Promise<{ id: string; url: string }>;

const PRODUCT_KEY: Record<IntentSlug, keyof PolarProductIds> = {
	exchange: "exchange",
	"exp-pack": "expPack",
	"gem-pack": "gems",
	giftcard: "giftcard",
	"titan-plus": "titanPlus",
};

function productFor(slug: IntentSlug, ids: PolarProductIds): string {
	const productId = ids[PRODUCT_KEY[slug]];
	if (!productId) {
		throw new CommerceError(
			503,
			"NOT_CONFIGURED",
			"Card payments for this product are not available right now"
		);
	}
	return productId;
}

interface IntentInput {
	exchangeOrderId?: string;
	expectedCents?: number;
	recipientId?: ObjectId | string;
	slug: IntentSlug;
	userId: string;
}

async function createWithIntent(
	input: IntentInput,
	ids: PolarProductIds,
	create: CreatePolarCheckout
): Promise<{ url: string }> {
	const checkout = await create({
		allowDiscountCodes: false,
		allowTrial: false,
		...(input.expectedCents === undefined
			? {}
			: { amount: input.expectedCents }),
		externalCustomerId: input.userId,
		// Informational only (shown in the Polar dashboard).
		metadata: {
			slug: input.slug,
			...(input.exchangeOrderId
				? { exchangeOrderId: input.exchangeOrderId }
				: {}),
		},
		products: [productFor(input.slug, ids)],
	});
	await CheckoutIntentModel.create({
		exchangeOrderId: input.exchangeOrderId,
		expectedCents: input.expectedCents,
		polarCheckoutId: checkout.id,
		recipientId: input.recipientId,
		slug: input.slug,
		userId: input.userId,
	});
	return { url: checkout.url };
}

/** POST /checkout: Titan+, gift card (optionally for a friend), EXP or gem pack. */
export async function startCheckout(
	input: { recipientId?: string | null; slug: CheckoutSlug; userId: string },
	ids: PolarProductIds,
	create: CreatePolarCheckout
): Promise<{ url: string }> {
	const profile = await getProfileByUserId(input.userId);
	let recipientId: ObjectId | undefined;
	if (input.recipientId) {
		if (input.slug !== "giftcard") {
			throw new CommerceError(
				400,
				"INVALID_RECIPIENT",
				"Only gift cards can be sent to someone else"
			);
		}
		const recipient = await getRecipient(input.recipientId);
		if (String(recipient.userId) !== input.userId) {
			// Before anything is paid: the rules of a gift in the shop.
			const blocked = await blockRefusal(input.userId, recipient.userId);
			if (blocked) {
				throw new CommerceError(403, "BLOCKED", blocked);
			}
			await assertMayTrade(
				{ userId: input.userId },
				[{ steamId: recipient.steamId, userId: recipient.userId }],
				new Date()
			);
			recipientId = recipient.userId;
		}
	}
	// It would renew every month and add nothing (the same rule as for keys).
	if (input.slug === "titan-plus" && isLifetime(profile.plusUntil)) {
		throw new CommerceError(
			409,
			"PLUS_LIFETIME",
			"You already have lifetime Titan+, so there is nothing to pay for."
		);
	}
	if (input.slug === "titan-plus" && (await hasRenewingPlus(input.userId))) {
		throw new CommerceError(
			409,
			"PLUS_SUBSCRIBED",
			"You already pay for Titan+ by card every month. See it in Billing."
		);
	}
	return createWithIntent(
		{ recipientId, slug: input.slug, userId: input.userId },
		ids,
		create
	);
}

/**
 * Checkout for an awaiting-payment TF2 order, priced by the server. When it
 * cannot be made, the buyer never gets a payment page, so the order goes too:
 * otherwise every retry would leave one more "Awaiting payment" order.
 */
export async function startExchangeCheckout(
	order: { id: string; priceCents: number },
	userId: string,
	ids: PolarProductIds,
	create: CreatePolarCheckout
): Promise<{ url: string }> {
	try {
		return await createWithIntent(
			{
				exchangeOrderId: order.id,
				expectedCents: order.priceCents,
				slug: "exchange",
				userId,
			},
			ids,
			create
		);
	} catch (error) {
		// The buyer needs the checkout's own error; commerce-expire-checkouts
		// removes the order later if this fails.
		await dropUnstartedOrder(order.id, userId).catch((dropError: unknown) => {
			logEvent("warn", { action: "exchange.checkout.not-dropped" }, dropError);
		});
		throw error;
	}
}
