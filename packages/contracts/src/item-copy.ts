// What one copy of an item has besides its definition (#1621): its Unusual
// effect, the Shiny mark, level, paint, title size, wear, serial, gift, styles, whose head it is,
// the pet it is and its Gift Wrap. Every place that shows a copy sends these fields next to the
// item's own, under the same names, so the one tile and the one preview card
// draw the same copy the same way everywhere. The server builds them in
// apps/server/src/services/inventory/copy-marks.ts.
import { z } from "zod";

import { bountyHeadSchema } from "./bounty-head";
import type { ItemWrapView } from "./gift-wrap";
import { itemGiftSchema } from "./item-gift-schemas";
import type { ItemPaintView } from "./item-paint";
import { ITEM_STYLES, type ItemStylesView } from "./item-styles";
import { petCopySchema } from "./pets/copy-schema";
import type { StrangeView } from "./strange";
import type { TitleSizeView } from "./title-size";
import { unusualEffectSchema } from "./unusual-schemas";
import { weaponWearSchema } from "./weapon-wear-schema";

export const paintSchema = z.object({
	at: z.string(),
	key: z.string(),
	spec: z.string(),
}) satisfies z.ZodType<ItemPaintView>;

const strangeSchema = z.object({
	kills: z.number().int(),
}) satisfies z.ZodType<StrangeView>;

const stylesSchema = z.object({
	level: z.number().nullable(),
	offered: z.array(z.enum(ITEM_STYLES)),
	picked: z.array(z.enum(ITEM_STYLES)),
}) satisfies z.ZodType<ItemStylesView>;

const titleSizeSchema = z.object({
	at: z.string(),
	percent: z.number(),
}) satisfies z.ZodType<TitleSizeView>;

const wrapSchema = z.object({
	at: z.string(),
	by: itemGiftSchema.shape.giver,
	self: z.boolean(),
}) satisfies z.ZodType<ItemWrapView>;

export const itemCopySchema = z.object({
	/** The name its owner gave it, without the quotes (#1358). */
	customName: z.string().nullable().optional(),
	/** The line its owner wrote on it, without the quotes (#1358). */
	customText: z.string().nullable().optional(),
	/** How this copy was given (#1053). */
	gift: itemGiftSchema.nullable().optional(),
	/** Whose head a Bounty Head is (#52). */
	head: bountyHeadSchema.nullable().optional(),
	/** The level this copy rolled (#851). */
	level: z.number().int().nullable().optional(),
	/** When a Time Capsule can be opened (#935). */
	opensAt: z.string().nullable().optional(),
	/** A Paint Can's colour on a name tag or title (#1357). */
	paint: paintSchema.nullable().optional(),
	/** What makes a pet this one pet (#1608, ./pets/copy-view). */
	pet: petCopySchema.nullable().optional(),
	/** Its history page, `/item/<serial>` (#1402). */
	serial: z.number().int().nullable().optional(),
	/** True on a Shiny copy (#313, ./shiny); absent on any other. */
	shiny: z.boolean().optional(),
	/** The kills of a Strange copy (#316, ./strange). */
	strange: strangeSchema.nullable().optional(),
	/** The styles it offers its owner and the ones that are on (#1678). */
	styles: stylesSchema.nullable().optional(),
	/** The registry key of a role or result title, for its gradient (#1678). */
	titleKey: z.string().optional(),
	/** The size of a resized title (#1676). */
	titleSize: titleSizeSchema.nullable().optional(),
	/** The effect of an Unusual title (#1449). */
	unusual: unusualEffectSchema.nullable().optional(),
	/** The name a weapon with random stats was rolled (#1838): the name it shows. */
	weaponName: z.string().nullable().optional(),
	/** Wear of a kept robot or giant weapon (#1599). */
	wear: weaponWearSchema.nullable().optional(),
	/** A Gift Wrap present (#1351). */
	wrap: wrapSchema.nullable().optional(),
});
export type ItemCopyView = z.infer<typeof itemCopySchema>;
