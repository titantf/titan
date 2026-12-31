// Which copies the trade list (./trade-partner.ts) sends of a player who owns
// more than it holds. The list read and drew all 27,000 copies of the largest
// backpack to send 5,000 of them. Here they are picked first, from an index
// with only the item and the favourite mark, so the list reads those alone.
import { InventoryItemModel } from "@hype/db";

import { staysWithOwner } from "../medals/locked";
import { type Id, loadItemViews, type ObjectId, toObjectId } from "./common";
import { shareByKind } from "./kind-share";

/** What the index knows of a copy. */
interface IndexedCopy {
	_id: ObjectId;
	favourite?: boolean | null;
	itemId: ObjectId;
}

interface PickedCopy {
	_id: ObjectId;
	favourite: boolean;
	/** `_id` as text: the newest copy has the highest. */
	id: string;
	kind: string;
}

/** Copies that can be traded first, then the newest: the order of the list. */
const byPlace = (a: PickedCopy, b: PickedCopy): number =>
	Number(a.favourite) - Number(b.favourite) || (a.id < b.id ? 1 : -1);

const idsOf = async (filter: Record<string, unknown>): Promise<Set<string>> => {
	const rows = await InventoryItemModel.find(filter, { _id: 1 }).lean();
	return new Set(rows.map((row) => String(row._id)));
};

/**
 * The ids of the copies of `userId` that the list shows to `viewerId`, at most
 * `limit`, as `shareByKind` divides them; null when the player owns no more
 * than that and the list can read them all. Only a choice: the list reads the
 * copies again and decides itself what the viewer sees of them.
 */
export async function pickTradeCopies(
	userId: Id,
	viewerId: Id,
	limit: number
): Promise<ObjectId[] | null> {
	const owner = toObjectId(userId);
	// This order and these fields are those of {userId, favourite, itemId, _id}
	// (@hype/db models/items.ts): no document is read and nothing is sorted.
	const copies = await InventoryItemModel.find(
		{ userId: owner },
		{ favourite: 1, itemId: 1 }
	)
		.sort({ favourite: 1, itemId: 1, _id: -1 })
		.lean<IndexedCopy[]>();
	if (copies.length <= limit) {
		return null;
	}
	// The few broken weapons (#1599) and presents (#1351) have an index each. A
	// present its viewer wrapped and still has shows the item inside.
	const own = String(viewerId) === String(userId) ? { $ne: owner } : {};
	const [broken, presents, items] = await Promise.all([
		idsOf({
			userId: owner,
			"weapon.brokenAt": { $ne: null },
			"weapon.classType": { $exists: true },
		}),
		idsOf({
			userId: owner,
			"wrap.by": { $type: "objectId" as const, ...own },
		}),
		loadItemViews(copies.map(({ itemId }) => itemId)),
	]);
	const listed = copies.flatMap(({ _id, favourite, itemId }): PickedCopy[] => {
		const id = String(_id);
		const item = items.get(String(itemId));
		if (!item || staysWithOwner(item) || broken.has(id)) {
			return [];
		}
		// Presents share one place, else their number tells what is inside.
		const kind = presents.has(id) ? "" : item.id;
		return [{ _id, favourite: Boolean(favourite), id, kind }];
	});
	return shareByKind(listed.sort(byPlace), limit, ({ kind }) => kind).map(
		({ _id }) => _id
	);
}
