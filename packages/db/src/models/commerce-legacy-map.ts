// Work package: commerce — legacy table map (migration tooling). Moved out of
// ./commerce, which re-exports it, so the model file has room for its schemas.
interface LegacyTableMapEntry {
	collection: string;
	fields: Record<string, string | null>;
	model: string;
	notes?: string;
	refs: Record<string, string>;
}

export const commerceLegacyTableMap: Record<string, LegacyTableMapEntry> = {
	cart: {
		collection: "cart_items",
		fields: {
			date: "addedAt", // unix ts → Date
			id: "legacyId",
			item_id: "itemId",
			steamid: "userId", // Steam3 → User; also copied to steamId (SteamID64)
		},
		model: "CartItem",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
	coupon: {
		collection: "coupons",
		fields: {
			code: "code",
			comments: "comments",
			date: "validFrom", // unix ts → Date
			id: "legacyId",
			// "<n> Gems" → gems/n, "$<n>" → credits/n×100 cents, "<n> Month(s) Titan Plus" → plus/n;
			// raw text kept in rewardText.
			reward: "rewardText",
			uses: "uses",
			uses_remaining: "usesRemaining",
			valid: "validSeconds", // also expiresAt = date + valid (null when 0)
		},
		model: "Coupon",
		notes:
			"Derived fields: rewardType/rewardAmount parsed from reward (see parseCouponReward in apps/server/src/services/commerce/coupons.ts); expiresAt = date + valid (valid 0 → null); kind = 'promo'.",
		refs: {},
	},
	coupon_claim: {
		collection: "coupon_claims",
		fields: {
			coupon: "couponId",
			date: "claimedAt",
			id: "legacyId",
			steamid: "userId", // + steamId
		},
		model: "CouponClaim",
		notes:
			"Unique (couponId, userId): legacy duplicate claims (race) collapse to the first row.",
		refs: { coupon: "Coupon", steamid: "User" },
	},
	donation: {
		collection: "donations",
		fields: {
			date: "date", // 0 → null (unknown payment date)
			id: "legacyId",
			steamid: "userId", // + steamId
			type: "type",
			value: "amountCents", // SGD DECIMAL × 100; currency = "SGD"
		},
		model: "Donation",
		refs: { steamid: "User" },
	},
	orders: {
		collection: "exchange_orders",
		fields: {
			// Units preserved per type except 'Buy Credits' (dollars → cents ×100).
			amount: "amount",
			date: "date",
			id: "legacyId",
			status: "status", // 0 pending, 1 delivered, 2 failed, else refunded
			steamid: "userId", // Steam3 (sometimes 64) → User; + steamId
			type: "type",
		},
		model: "ExchangeOrder",
		notes:
			"Withdraw Gems: gemsSpent = amount / 9 × 1000; Sell Gems: gemsSpent = amount.",
		refs: { steamid: "User" },
	},
	promotion_claim: {
		collection: "promotion_claims",
		fields: {
			date: "date",
			id: "legacyId",
			promotionid: "promotionId",
			remarks: "remarks",
			steamid: "userId", // + steamId
		},
		model: "PromotionClaim",
		refs: { steamid: "User" },
	},
	stock: {
		collection: "stock",
		fields: {
			price: "priceCents", // USD DECIMAL × 100
			quantity: "quantity",
			type: "type", // natural key (no legacy id column)
		},
		model: "Stock",
		refs: {},
	},
};
