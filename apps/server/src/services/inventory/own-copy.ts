// Which of a player's copies "Open" and "Use" take outside the inventory
// (#2030), as a read: the button does it where the player is.
import type { CatalogMine } from "@hype/contracts/item-catalog-schemas";
import { InventoryItemModel, type mongoose } from "@hype/db";

import { NOT_BROKEN } from "./broken";
import { primaryAction } from "./catalog";
import { PLAIN } from "./plain-copies";
import { isSealed } from "./time-capsule";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

interface OwnDef {
	_id: ObjectId;
	function?: string | null;
	type?: string | null;
}

/** What the website itself does with one press; the rest is used in game. */
function siteAction({
	function: fn,
	type,
}: OwnDef): NonNullable<CatalogMine["copy"]>["action"] {
	const action = primaryAction({ function: fn ?? "", type: type ?? "" });
	return action === "in-game" ? null : action;
}

/**
 * The copy of `def` to take first: a plain one before a favourite, an Unusual
 * or a Shiny one, and the newest of those. Null without a copy that is neither
 * a wrapped present nor broken. With `copyId`: that copy, on the same terms,
 * and never another one.
 */
export async function ownCopy(
	def: OwnDef,
	userId: ObjectId,
	copyId?: string
): Promise<CatalogMine["copy"]> {
	const mine = {
		...NOT_BROKEN,
		...NOT_WRAPPED,
		...(copyId ? { _id: copyId } : {}),
		itemId: def._id,
		userId,
	};
	const fields = { _id: 1, opensAt: 1 } as const;
	// The newest plain copy comes from the index; only without one are the
	// others sorted (./plain-copies.ts).
	const copy =
		(await InventoryItemModel.findOne(
			{ ...mine, ...PLAIN, favourite: { $ne: true } },
			fields
		)
			.sort({ _id: -1 })
			.lean()) ??
		(await InventoryItemModel.findOne(mine, fields)
			.sort({ favourite: 1, unusual: 1, shiny: 1, _id: -1 })
			.lean());
	if (!copy) {
		return null;
	}
	// A sealed Time Capsule (#935) has nothing to press yet.
	const sealed = isSealed(def.function, copy);
	return { action: sealed ? null : siteAction(def), id: String(copy._id) };
}
