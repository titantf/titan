// What GET /api/inventory/users/:user/items can be asked: the filters, the order
// and the page of an inventory list (./items.ts).
import { PET_GENDERS } from "@hype/contracts/pets/gender";
import { SHINY_FILTERS } from "@hype/contracts/shiny";
import { BROKEN_FILTERS } from "@hype/contracts/weapon-wear";
import { z } from "zod";

import { INVENTORY_MODES } from "../../services/inventory";
import { TOOL_FILTERS } from "../../services/inventory/page-filters";

export const listItemsQuery = z.object({
	// In your collection book, or not in it yet (your own items, #1619).
	book: z.enum(["in", "missing"]).optional(),
	// Weapons that broke in game (#1599): none, or only them.
	broken: z.enum(BROKEN_FILTERS).optional(),
	category: z.string().max(64).optional(),
	// Pets of one gender only (#2017).
	gender: z.enum(PET_GENDERS).optional(),
	// Copies of one item: its id or its legacy number.
	item: z
		.string()
		.regex(/^(?:[a-f0-9]{24}|\d{1,9})$/i)
		.optional(),
	limit: z.coerce.number().int().min(1).max(500).default(200),
	// Kept weapons of one map, by its readable name (#1652).
	map: z.string().max(80).optional(),
	mode: z.enum(INVENTORY_MODES).default("inspect"),
	order: z.coerce.number().int().min(1).max(9).default(1),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	// Grouped: presents from others too, each on its own (#1624).
	presents: z.enum(["1"]).optional(),
	quality: z.string().max(32).optional(),
	search: z.string().max(100).optional(),
	// Shiny copies only, or none of them (#313).
	shiny: z.enum(SHINY_FILTERS).optional(),
	// Only what this tool item can be used on (#4639).
	tool: z.enum(TOOL_FILTERS).optional(),
	// Only what may be listed or traded.
	tradable: z.enum(["1"]).optional(),
	// Only the copies you have not looked at yet (#226).
	unseen: z.enum(["1"]).optional(),
	// Unusual copies: any effect, none, or one effect by its id (#1724).
	unusual: z
		.string()
		.regex(/^(?:any|none|\d{1,6})$/)
		.optional(),
});
