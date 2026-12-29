// Which stack of copies each loadout slot wears (#1724). A slot holds one copy,
// and an Unusual copy stands in a stack of its own (./unusual-stacks.ts), so a
// list marks the worn stack only: the plain copies are not "equipped" while an
// Unusual one is, and the other way round. A copy with a name, a text or kills
// of its own is a row of its own (./own-rows.ts), and marked the same way.
import { InventoryItemModel, LoadoutSlotModel, type mongoose } from "@hype/db";

import { wornCandidates } from "./marked-copies";
import { rowKeyOf } from "./own-rows";
import { stackKey } from "./unusual-stacks";
import { type WornCandidate, wornCopyOf } from "./worn-copy";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type HeldCopy = WornCandidate & {
	_id: ObjectId;
	customName?: unknown;
	customText?: unknown;
	itemId: ObjectId;
	shiny?: boolean | null;
	strange?: unknown;
};

const COPY_FIELDS = {
	customName: 1,
	customText: 1,
	itemId: 1,
	paint: 1,
	shiny: 1,
	strange: 1,
	styles: 1,
	titleSize: 1,
	unusual: 1,
} as const;

/**
 * The copy worn from a slot that knows only the item, when none of them looks
 * different: the first Strange one, which gets the kills
 * (../game/maps/strange-kills.ts), else the first.
 */
async function firstCopy(
	userId: ObjectId,
	itemId: ObjectId
): Promise<HeldCopy | null> {
	const held = { itemId, userId, ...NOT_WRAPPED };
	const strange = await InventoryItemModel.findOne(
		{ ...held, "strange.at": { $exists: true } },
		COPY_FIELDS
	)
		.sort({ _id: 1 })
		.lean<HeldCopy>();
	return (
		strange ??
		(await InventoryItemModel.findOne(held, COPY_FIELDS)
			.sort({ _id: 1 })
			.lean<HeldCopy>())
	);
}

/** One filled slot and the key of the row (`rowKeyOf`) its copy is in. */
export interface WornStack {
	slot: number;
	stack: string;
}

/** The slots of `preset` that hold one of `itemIds`, each with the stack it wears. */
export async function wornStacks(
	userId: ObjectId,
	preset: number,
	itemIds: readonly ObjectId[]
): Promise<WornStack[]> {
	const slots = await LoadoutSlotModel.find(
		{ itemId: { $in: itemIds }, preset, userId },
		{ inventoryId: 1, itemId: 1, slot: 1 }
	).lean();
	if (slots.length === 0) {
		return [];
	}
	const picked = slots.flatMap((s) => (s.inventoryId ? [s.inventoryId] : []));
	const copies = await wornCandidates<HeldCopy>(
		{
			itemId: { $in: slots.flatMap((s) => (s.itemId ? [s.itemId] : [])) },
			userId,
			...NOT_WRAPPED,
		},
		picked,
		COPY_FIELDS
	);
	const copiesOf = Map.groupBy(copies, (copy) => String(copy.itemId));
	return await Promise.all(
		slots.map(async ({ inventoryId, itemId, slot }) => {
			const worn =
				wornCopyOf(copiesOf.get(String(itemId)) ?? [], inventoryId) ??
				(itemId ? await firstCopy(userId, itemId) : null);
			return { slot, stack: worn ? rowKeyOf(worn) : stackKey(itemId, null) };
		})
	);
}
