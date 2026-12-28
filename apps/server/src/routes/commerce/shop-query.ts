import { CONSUMABLE_KIND_TYPES } from "@hype/contracts/consumable-kinds";
import { z } from "zod";

import { SHOP_KINDS } from "../../services/commerce/catalog";
import { SHOP_CATEGORIES } from "../../services/commerce/constants";

/** The query of `GET /api/commerce/shop/items`. */
export const shopItemsQuerySchema = z.object({
	// The old names of tools and Paint Cans still work (#1829).
	category: z
		.enum([...SHOP_CATEGORIES, ...CONSUMABLE_KIND_TYPES])
		.default("Any"),
	kind: z
		.enum(SHOP_KINDS)
		.optional()
		.describe(
			"One kind of Site Look or Consumable. Works with that category or with Any; other categories ignore it"
		),
	limit: z.coerce.number().int().min(1).max(100).default(60),
	order: z.coerce
		.number()
		.int()
		.min(1)
		.max(10)
		.default(1)
		.describe(
			"1 name A-Z, 2 name Z-A, 3 newest, 4 oldest, 5 highest price, 6 lowest price, 7 rarest, 8 least rare, 9 best selling in 7 days, 10 best selling ever"
		),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	search: z.string().max(100).default(""),
});
