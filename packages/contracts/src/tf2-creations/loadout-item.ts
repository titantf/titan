// One item of a saved TF2 loadout and the rules a list of them follows
// without the item catalog: one item per weapon slot, one taunt, at most three
// cosmetics, each item once, Australium, Festive and killstreaks only on
// weapons. The builder checks these before sending; the server adds the catalog
// checks (the item exists for the class, in its slot, with a skin, wear and
// effect it can have).

import { z } from "zod";

import { KILLSTREAK_SHEENS } from "../player-setting-types";
import { skinSchema, wearSchema } from "../tf2-items/skin";

/** Item slots as the item catalog names them, and the taunt (taunts.json). A
 * class wears up to three cosmetics. */
export const LOADOUT_SLOTS = [
	"primary",
	"secondary",
	"melee",
	"pda",
	"pda2",
	"building",
	"cosmetic",
	"taunt",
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
const MAX_KILLSTREAK = 3;
/** The lowest killstreak that shines: Specialized. */
const SHEEN_KILLSTREAK = 2;
/** The last sheen TF2 has; KILLSTREAK_SHEENS names them by id, 0 for none. */
const MAX_SHEEN = KILLSTREAK_SHEENS.length - 1;

export const loadoutItemSchema = z
	.object({
		australium: z.boolean().optional(),
		defindex: z.number().int().min(0).max(MAX_DEFINDEX),
		festive: z.boolean().optional(),
		/** 1 Killstreak, 2 Specialized, 3 Professional. */
		killstreak: z.number().int().min(1).max(MAX_KILLSTREAK).optional(),
		/** Paint as a 24 bit RGB colour, the way TF2 stores it. */
		paint: z.number().int().min(0).max(MAX_PAINT).optional(),
		/** Killstreak sheen by its id in KILLSTREAK_SHEENS. */
		sheen: z.number().int().min(1).max(MAX_SHEEN).optional(),
		/** Weapon skin: its paint kit id (tf2-items/skin.ts). */
		skin: skinSchema.optional(),
		slot: loadoutSlotSchema,
		style: z.number().int().min(0).max(MAX_STYLE).optional(),
		/** Unusual effect id from the effects list. */
		unusual: z.number().int().min(1).max(MAX_EFFECT_ID).optional(),
		/** The skin's wear, 1 Factory New to 5 Battle Scarred. */
		wear: wearSchema.optional(),
	})
	.strict();
export type LoadoutItem = z.infer<typeof loadoutItemSchema>;

type Killstreak = Pick<LoadoutItem, "killstreak" | "sheen">;

/** What an item keeps of a killstreak: nothing on a cosmetic or a taunt, and
 * a sheen only from a Specialized killstreak up, when TF2 has that sheen. */
export function killstreakFor(
	slot: LoadoutSlot,
	{ killstreak, sheen }: Killstreak
): Killstreak {
	if (!killstreak || slot === "cosmetic" || slot === "taunt") {
		return {};
	}
	const shines =
		sheen !== undefined &&
		sheen >= 1 &&
		sheen <= MAX_SHEEN &&
		killstreak >= SHEEN_KILLSTREAK;
	return shines ? { killstreak, sheen } : { killstreak };
}

/** What an item says of a killstreak it cannot have. */
function killstreakProblem(item: LoadoutItem): string | undefined {
	const kept = killstreakFor(item.slot, item);
	if (kept.killstreak !== item.killstreak) {
		return "Only weapons can have a killstreak";
	}
	return kept.sheen === item.sheen
		? undefined
		: "A sheen needs a Specialized or Professional Killstreak";
}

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
		const refused = killstreakProblem(item);
		if (refused) {
			problems.push({ index, message: refused });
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
