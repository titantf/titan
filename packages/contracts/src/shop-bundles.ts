/**
 * Shop bundles (#1850, #314): several shop items sold together for less than
 * one by one. Every profile theme has one, with the theme and its five pieces;
 * staff make others. Prices are credits in cents.
 *
 * What a player already has and needs only once (a look for the website) comes
 * off the price and is not given again: `GET /shop/bundles/:slug/mine`.
 */
import { z } from "zod";

import { centsSchema, itemRefSchema, shopItemSchema } from "./commerce";

export { bundlePath } from "./shop-paths";

export const BUNDLE_LIMITS = {
	description: 300,
	/** Different items in one bundle. */
	items: 20,
	name: 60,
	/** Copies one bundle gives, all items together. */
	units: 100,
} as const;

/** The page of a bundle, and its name in the API: "theme-titan". */
export const bundleSlugSchema = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "Invalid bundle")
	.max(80);

export const shopBundleSchema = z.object({
	description: z.string(),
	/** What all of it costs one by one today. */
	fullPrice: z.number().int(),
	id: z.string(),
	items: z.array(shopItemSchema.extend({ quantity: z.number().int() })),
	name: z.string(),
	/** What it costs a player who has none of it. */
	price: z.number().int(),
	slug: z.string(),
	/** Id of the profile theme whose set this is ("theme-titan"), else null. */
	theme: z.string().nullable(),
});
export type ShopBundle = z.infer<typeof shopBundleSchema>;

/** GET /api/commerce/shop/bundles: every bundle on sale. */
export const shopBundlesSchema = z.object({
	bundles: z.array(shopBundleSchema),
});
export type ShopBundles = z.infer<typeof shopBundlesSchema>;

/** GET /api/commerce/shop/bundles/:slug/mine: the bundle for this player. */
export const myShopBundleSchema = z.object({
	/** Item ids that are left out: the player has them. */
	owned: z.array(z.string()),
	/** What the rest costs. 0 when nothing is left to buy. */
	price: z.number().int(),
});
export type MyShopBundle = z.infer<typeof myShopBundleSchema>;

/** POST /api/commerce/shop/bundles/:slug/buy. */
export const buyBundleRequestSchema = z.object({
	/** The price the buyer saw, checked like `expectedPrice` of a buy-now. */
	expectedPrice: z.number().int().nonnegative().optional(),
	/**
	 * All the items the buyer saw in the bundle, also those they own. Any other
	 * contents by now refuse the purchase: 409 BUNDLE_CHANGED (#5848).
	 */
	expectedItems: z
		.array(z.object({ itemId: z.string(), quantity: z.number().int() }))
		.max(BUNDLE_LIMITS.items)
		.optional(),
});
export type BuyBundleRequest = z.infer<typeof buyBundleRequestSchema>;

/** `details` of 409 BUNDLE_CHANGED: the bundle as it is sold now. */
export interface BundleChangedDetails {
	bundle: ShopBundle;
	/** The bundle for this player, as `GET …/mine` answers it. */
	mine: MyShopBundle;
}

/** A bundle as an item's page links to it. */
export const bundleLinkSchema = z.object({
	name: z.string(),
	price: z.number().int(),
	slug: z.string(),
});
export type BundleLink = z.infer<typeof bundleLinkSchema>;

/* --------------------------------- staff ---------------------------------- */

/** POST /api/commerce/admin/bundles (root). */
export const bundleInputSchema = z
	.object({
		/** Off: not in the shop, and nobody can buy it. */
		active: z.boolean(),
		description: z.string().trim().max(BUNDLE_LIMITS.description),
		items: z
			.array(
				z.object({
					itemId: itemRefSchema,
					quantity: z.number().int().min(1).max(BUNDLE_LIMITS.units),
				})
			)
			.min(1)
			.max(BUNDLE_LIMITS.items),
		name: z.string().trim().min(3).max(BUNDLE_LIMITS.name),
		price: centsSchema,
	})
	.strict();
export type BundleInput = z.infer<typeof bundleInputSchema>;

/** PUT /api/commerce/admin/bundles/:id (root): only what changes. */
export const bundleEditSchema = bundleInputSchema.partial().extend({
	/**
	 * What the changed fields had when the form opened. Any other stored value
	 * refuses the save: 409 CHANGED_MEANWHILE (#5850). Not checked like new
	 * values: a bundle can be left with no item at all.
	 */
	seen: z
		.object({
			active: z.boolean(),
			description: z.string(),
			items: z.array(
				z.object({ itemId: z.string(), quantity: z.number().int() })
			),
			name: z.string(),
			price: z.number().int(),
		})
		.partial()
		.strict()
		.optional(),
});
export type BundleEdit = z.infer<typeof bundleEditSchema>;

/** An item as the staff editor lists it. */
const bundleItemRowSchema = z.object({
	id: z.string(),
	image: z.string(),
	name: z.string(),
	/** Shop price today, or null when the shop does not sell it. */
	price: z.number().int().nullable(),
	quality: z.string(),
	type: z.string(),
});
export type BundleItemRow = z.infer<typeof bundleItemRowSchema>;

/** GET /api/commerce/admin/bundles/items?q=: items a bundle can hold. */
export const bundleItemSearchSchema = z.object({
	items: z.array(bundleItemRowSchema),
});
export type BundleItemSearch = z.infer<typeof bundleItemSearchSchema>;

export const adminBundleSchema = z.object({
	active: z.boolean(),
	description: z.string(),
	fullPrice: z.number().int(),
	id: z.string(),
	items: z.array(bundleItemRowSchema.extend({ quantity: z.number().int() })),
	name: z.string(),
	price: z.number().int(),
	/** Why the shop hides it although it is on, in one sentence, else null. */
	problem: z.string().nullable(),
	slug: z.string(),
	/** A theme's set: its items follow the theme and are not edited. */
	theme: z.string().nullable(),
});
export type AdminBundle = z.infer<typeof adminBundleSchema>;

export const adminBundlesSchema = z.object({
	bundles: z.array(adminBundleSchema),
});
export type AdminBundles = z.infer<typeof adminBundlesSchema>;
