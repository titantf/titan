// One item of a saved TF2 loadout and the rules a list of them follows
// without the item catalog: one item per weapon slot, at most three
// cosmetics, each item once, Australium and Festive only on weapons. The
// builder checks these before sending; the server adds the catalog checks
// (the item exists for the class, in its slot, with real styles and effects).

import { z } from "zod";

/** Item slots as the item catalog names them. A class wears up to three cosmetics. */
export const LOADOUT_SLOTS = [
	"primary",
	"secondary",
	"melee",
	"pda",
	"pda2",
	"building",
	"cosmetic",
] as const;
export const loadoutSlotSchema = z.enum(LOADOUT_SLOTS);
export type LoadoutSlot = z.infer<typeof loadoutSlotSchema>;

/** Slots that can hold an Australium or Festive weapon. */
export const WEAPON_SLOTS: readonly LoadoutSlot[] = [
	"primary",
	"secondary",
	"melee",
];
export const MAX_COSMETICS = 3;
export const MAX_LOADOUT_ITEMS = LOADOUT_SLOTS.length - 1 + MAX_COSMETICS;

const MAX_DEFINDEX = 1_000_000;
const MAX_PAINT = 0xff_ff_ff;
const MAX_EFFECT_ID = 100_000;
const MAX_STYLE = 64;

export const loadoutItemSchema = z
	.object({
		australium: z.boolean().optional(),
		defindex: z.number().int().min(0).max(MAX_DEFINDEX),
		festive: z.boolean().optional(),
		/** Paint as a 24 bit RGB colour, the way TF2 stores it. */
		paint: z.number().int().min(0).max(MAX_PAINT).optional(),
		slot: loadoutSlotSchema,
		style: z.number().int().min(0).max(MAX_STYLE).optional(),
		/** Unusual effect id from the effects list. */
		unusual: z.number().int().min(1).max(MAX_EFFECT_ID).optional(),
	})
	.strict();
export type LoadoutItem = z.infer<typeof loadoutItemSchema>;

/** Slot and attribute rules that need no catalog. */
export function findLoadoutItemProblems(
	items: readonly LoadoutItem[]
): { index: number; message: string }[] {
	const problems: { index: number; message: string }[] = [];
	const seenDefindex = new Set<number>();
	const seenSlots = new Set<LoadoutSlot>();
	let cosmetics = 0;
	for (const [index, item] of items.entries()) {
		if (seenDefindex.has(item.defindex)) {
			problems.push({ index, message: "This item is already worn" });
		}
		seenDefindex.add(item.defindex);
		if (item.slot === "cosmetic") {
			cosmetics += 1;
			if (cosmetics > MAX_COSMETICS) {
				problems.push({
					index,
					message: `At most ${MAX_COSMETICS} cosmetics`,
				});
			}
		} else if (seenSlots.has(item.slot)) {
			problems.push({ index, message: `The ${item.slot} slot is taken` });
		}
		seenSlots.add(item.slot);
		const isWeapon = WEAPON_SLOTS.includes(item.slot);
		if (!isWeapon && (item.australium || item.festive)) {
			problems.push({
				index,
				message: "Only weapons can be Australium or Festive",
			});
		}
	}
	return problems;
}

export const loadoutItemsSchema = z
	.array(loadoutItemSchema)
	.max(MAX_LOADOUT_ITEMS)
	.superRefine((items, ctx) => {
		for (const problem of findLoadoutItemProblems(items)) {
			ctx.addIssue({
				code: "custom",
				message: problem.message,
				path: [problem.index],
			});
		}
	});
