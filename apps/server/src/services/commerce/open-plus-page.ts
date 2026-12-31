// One open Titan+ payment page per player (#5890). Two could both be paid, for
// two monthly subscriptions, and Polar has no call that closes a page. So a
// player whose page is still open goes back to it, and gets a new one only
// when it is gone. Which pages a player has is in CheckoutIntent; whether one
// is still open is asked at Polar each time.
//
// A player who wants to pay is never locked out: when Polar does not answer
// for an old page, a new one is made, and ./second-subscription tells staff if
// both are paid after all.
import { CheatCodeLockModel, CheckoutIntentModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { CommerceError } from "./errors";

/** Polar closes a page this long after it was made. */
const PAGE_LIFE_MS = 24 * 60 * 60 * 1000;
/** Most pages asked for, newest first; normally there is one. */
const MAX_ASKED = 10;
/** Can be paid, or is being paid: that one opens again when the card fails. */
const IN_USE = new Set(["confirmed", "open"]);

/** A page just made at Polar. */
export interface OpenedPage {
	id: string;
	url: string;
}

/** What Polar says about a checkout (a subset of its Checkout). */
export interface PolarCheckoutPage {
	expiresAt: Date;
	productId: string | null;
	/** Polar's CheckoutStatus: open, confirmed, succeeded, failed or expired. */
	status: string;
	url: string;
}

/** Reads one checkout at Polar; injected so tests need no network. */
export type GetPolarCheckout = (id: string) => Promise<PolarCheckoutPage>;

/** The player's Titan+ pages that may still be open and have no payment here. */
const unpaidPages = (userId: string) => ({
	createdAt: { $gte: new Date(Date.now() - PAGE_LIFE_MS) },
	paymentOrderId: null,
	slug: "titan-plus" as const,
	userId,
});

/** The page at Polar; null when Polar does not say. */
async function read(
	id: string,
	get: GetPolarCheckout
): Promise<PolarCheckoutPage | null> {
	try {
		return await get(id);
	} catch (error) {
		logEvent("warn", { action: "plus.checkout.not-read" }, error);
		return null;
	}
}

/**
 * The address of the page to go back to, null without one, and the checkouts
 * that were looked at. Throws when one of them was just paid: its subscription
 * is on its way to us.
 */
async function openPage(
	userId: string,
	productId: string,
	get: GetPolarCheckout | undefined
): Promise<{ asked: string[]; url: string | null }> {
	const intents = await CheckoutIntentModel.find(unpaidPages(userId), {
		polarCheckoutId: 1,
	})
		.sort({ createdAt: -1 })
		.limit(MAX_ASKED)
		.lean<{ polarCheckoutId: string }[]>();
	const asked = intents.map((intent) => intent.polarCheckoutId);
	const pages = get ? await Promise.all(asked.map((id) => read(id, get))) : [];
	if (pages.some((page) => page?.status === "succeeded")) {
		throw new CommerceError(
			409,
			"PLUS_PAYMENT_ARRIVING",
			"You already paid for Titan+. The payment is on its way to us; see it in Billing."
		);
	}
	const now = Date.now();
	const open = pages.find(
		(page) =>
			page &&
			IN_USE.has(page.status) &&
			page.productId === productId &&
			page.expiresAt.getTime() > now
	);
	return { asked, url: open?.url ?? null };
}

/**
 * Note the new page, unless another request noted one after this one looked.
 * Two requests of one player write the same lock row first, so one of them
 * retries (WriteConflict) and sees the other's page.
 */
function noteFirst(
	userId: string,
	polarCheckoutId: string,
	asked: string[]
): Promise<boolean> {
	return withTransaction(async (session) => {
		await CheatCodeLockModel.updateOne(
			{ key: `plus-checkout:${userId}` },
			{ $inc: { n: 1 } },
			{ session, upsert: true }
		);
		const other = await CheckoutIntentModel.findOne(
			{ ...unpaidPages(userId), polarCheckoutId: { $nin: asked } },
			{ _id: 1 },
			{ session }
		).lean();
		if (other) {
			return false;
		}
		await CheckoutIntentModel.create(
			[{ polarCheckoutId, slug: "titan-plus", userId }],
			{ session }
		);
		return true;
	});
}

/** The Titan+ payment page of this player: the open one, else a new one. */
export async function plusPaymentPage(
	userId: string,
	productId: string,
	create: () => Promise<OpenedPage>,
	get?: GetPolarCheckout
): Promise<{ url: string }> {
	const before = await openPage(userId, productId, get);
	if (before.url) {
		return { url: before.url };
	}
	const page = await create();
	if (await noteFirst(userId, page.id, before.asked)) {
		return { url: page.url };
	}
	// Another request was faster. Nobody has seen our page: use theirs.
	const theirs = await openPage(userId, productId, get);
	if (theirs.url) {
		return { url: theirs.url };
	}
	await CheckoutIntentModel.create({
		polarCheckoutId: page.id,
		slug: "titan-plus",
		userId,
	});
	return { url: page.url };
}
