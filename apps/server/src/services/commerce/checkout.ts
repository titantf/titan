// Real-money checkouts (Polar). The client only says *what* it wants (a
// product slug, optionally a gift card recipient); the server picks the Polar
// product, price, metadata and return URL, disables discount codes and
// trials, and records a CheckoutIntent keyed by the Polar checkout id.
// Fulfilment (./polar) trusts the intent, never client-supplied metadata.
import type { CheckoutSlug } from "@hype/contracts/commerce";
import { CheckoutIntentModel } from "@hype/db";
import { CommerceError } from "./errors";
import type { PolarProductIds } from "./polar";
import type { ObjectId } from "./types";
import { getProfileByUserId, getRecipient } from "./users";

type IntentSlug = CheckoutSlug | "exchange";

/** What the Polar API is asked for (a subset of its CheckoutCreate, sent as snake_case by routes/commerce/integrations). */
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

/** POST /checkout: Titan+, gift card (optionally for a friend) or EXP pack. */
export async function startCheckout(
	input: { recipientId?: string | null; slug: CheckoutSlug; userId: string },
	ids: PolarProductIds,
	create: CreatePolarCheckout
): Promise<{ url: string }> {
	await getProfileByUserId(input.userId);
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
			recipientId = recipient.userId;
		}
	}
	return createWithIntent(
		{ recipientId, slug: input.slug, userId: input.userId },
		ids,
		create
	);
}

/** Checkout for an awaiting-payment TF2 order, priced by the server. */
export function startExchangeCheckout(
	order: { id: string; priceCents: number },
	userId: string,
	ids: PolarProductIds,
	create: CreatePolarCheckout
): Promise<{ url: string }> {
	return createWithIntent(
		{
			exchangeOrderId: order.id,
			expectedCents: order.priceCents,
			slug: "exchange",
			userId,
		},
		ids,
		create
	);
}
