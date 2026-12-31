// Reads a Polar order: which product it is, its metadata and whose it is.
import type { PolarOrder } from "@hype/auth/lib/polar-hooks";
import { mongoose, PLUS_MONTH_MS } from "@hype/db";

export interface PolarProductIds {
	exchange?: string | undefined;
	expPack?: string | undefined;
	gems?: string | undefined;
	giftcard?: string | undefined;
	titanPlus?: string | undefined;
}

export type PolarSlug =
	"titan-plus" | "giftcard" | "exp-pack" | "gem-pack" | "exchange" | "unknown";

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
	if (productId === ids.gems) {
		return "gem-pack";
	}
	if (productId === ids.exchange) {
		return "exchange";
	}
	return "unknown";
}

export const metaNumber = (
	meta: Record<string, unknown> | null | undefined,
	key: string
): number | null => {
	const raw = meta?.[key];
	const n = typeof raw === "number" ? raw : Number(raw);
	return Number.isFinite(n) && n > 0 ? n : null;
};

/** Gems in a pack: `gems` in the product's metadata, a whole number. */
export const gemsOf = (
	meta: Record<string, unknown> | null | undefined
): number | null => {
	const gems = metaNumber(meta, "gems");
	return gems && Number.isSafeInteger(gems) ? gems : null;
};

export const metaString = (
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
		const count = Math.max(1, sub.recurringIntervalCount ?? 1);
		switch (sub.recurringInterval) {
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
	customer: { externalId?: string | null };
}) => {
	const id = order.customer.externalId;
	return id && mongoose.Types.ObjectId.isValid(id) ? id : null;
};
