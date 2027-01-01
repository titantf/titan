// Which copies of a target a set may take. Plain copies are rows of the base
// definition that are not favourited, minus the copies the loadout wears
// (#4089) and one of a look worn on the website (#6703). Favourites and those
// kept copies are "protected": taken only when the player picked them
// (`includeProtected`). A copy with something of its own is never one of these:
// an effect (#1724), being Shiny (#313), paint, a name, a kill count, a style
// (#4269). Nor is one in an open trade (#4637). Rarity variants are other
// definitions. None of them is counted or taken.
import { InventoryItemModel, LoadoutSlotModel } from "@hype/db";

import { tradedCopies } from "../inventory/auto-slot-rules";
import { NOT_BROKEN } from "../inventory/broken";
import type { ClientSession, Id, Owner } from "../inventory/items";
import { oid } from "../inventory/queries";
import { sameStack } from "../inventory/unusual-stacks";
import { PLAIN_COPY } from "../inventory/upgrade-rules";
import { wornLookItems } from "../inventory/worn-looks";

// Every copy of a kept weapon has its own values: an older set may name one
// (#5184), so they do not count against a copy here. A broken one stays out.
const { weapon: _weapon, ...NOTHING_OF_ITS_OWN } = PLAIN_COPY;

/**
 * One row is one copy; stacked rows (quantity above 1) are not copies. A set
 * uses its copies up, so it takes the same plain ones as the item upgrades: a
 * wrapped present (#1351), a pet (#1608) or a copy with paint, a name or a kill
 * count (#4269) is never poured in: not counted, never picked.
 */
const SINGLE_COPY = {
	...NOTHING_OF_ITS_OWN,
	...NOT_BROKEN,
	...sameStack(null),
};

/** "Add all" never takes a favourite. */
const NOT_FAVOURITE = { favourite: { $ne: true } };

/**
 * The copies the player offers in a pending trade or an open trade post. A set
 * leaves them alone, as every other craft does: used up, they break the trade
 * (#4637). Ids, not strings: an aggregate is not cast.
 */
const inTrade = async (owner: Owner, session?: ClientSession) =>
	[...(await tradedCopies(owner.userId, session ?? null))].map(oid);

export interface CopyCounts {
	/** Plain copies ("Add all" takes these). */
	eligible: number;
	/** Favourites and the copies kept for what the player wears. */
	protectedCopies: number;
}

/**
 * How many plain copies stay for what the player wears: every one a slot of the
 * loadout has, and at least one of a worn look (#6703) or when a slot has the
 * item without saying which copy.
 */
const keptOf = (plain: number, worn: number, equipped: boolean): number =>
	equipped ? Math.min(plain, Math.max(1, worn)) : 0;

async function ownedState(owner: Owner, itemId: Id, session?: ClientSession) {
	// Sequential: operations on one transaction session must not overlap.
	const traded = await inTrade(owner, session);
	const base = {
		_id: { $nin: traded },
		itemId,
		userId: owner.userId,
		...SINGLE_COPY,
	};
	const total = await InventoryItemModel.countDocuments(base, { session });
	const plain = await InventoryItemModel.countDocuments(
		{ ...base, ...NOT_FAVOURITE },
		{ session }
	);
	const slots = await LoadoutSlotModel.find(
		{ itemId, userId: owner.userId },
		{ inventoryId: 1 },
		{ session }
	).lean();
	const wornIds = slots.flatMap((slot) => slot.inventoryId ?? []);
	const worn =
		wornIds.length > 0
			? await InventoryItemModel.countDocuments(
					{
						...base,
						...NOT_FAVOURITE,
						_id: { $in: wornIds, $nin: traded },
					},
					{ session }
				)
			: 0;
	const looks = await wornLookItems(owner.userId, session);
	const equipped = slots.length > 0 || looks.has(String(itemId));
	const kept = keptOf(plain, worn, equipped);
	return { base, kept, plain, total, traded, wornIds };
}

/** How many copies of `itemId` the owner can pour in, plain and protected. */
export async function countCopies(
	owner: Owner,
	itemId: Id,
	session?: ClientSession
): Promise<CopyCounts> {
	const { kept, plain, total } = await ownedState(owner, itemId, session);
	return { eligible: plain - kept, protectedCopies: total - (plain - kept) };
}

/**
 * `countCopies` for many items at once, plain copies only, by item id (an
 * item the owner has none of is not in the map). The same few reads whatever
 * the number of items: the shop picker asks for a whole page (#937).
 */
export async function countEligible(
	owner: Owner,
	itemIds: readonly Id[]
): Promise<Map<string, number>> {
	const slots = await LoadoutSlotModel.find(
		{ itemId: { $in: [...itemIds] }, userId: owner.userId },
		{ inventoryId: 1, itemId: 1 }
	).lean();
	const equipped = new Set([
		...slots.map((slot) => String(slot.itemId)),
		...(await wornLookItems(owner.userId)),
	]);
	const wornIds = slots.flatMap((slot) => slot.inventoryId ?? []);
	const traded = await inTrade(owner);
	const rows = await InventoryItemModel.aggregate<{
		_id: unknown;
		plain: number;
		worn: number;
	}>([
		// An aggregate is not cast: match the stored ObjectIds.
		{
			$match: {
				_id: { $nin: traded },
				itemId: { $in: itemIds.map(oid) },
				userId: oid(owner.userId),
				...SINGLE_COPY,
				...NOT_FAVOURITE,
			},
		},
		{
			$group: {
				_id: "$itemId",
				plain: { $sum: 1 },
				worn: { $sum: { $cond: [{ $in: ["$_id", wornIds] }, 1, 0] } },
			},
		},
	]);
	return new Map(
		rows.map(({ _id, plain, worn }) => {
			const id = String(_id);
			return [id, plain - keptOf(plain, worn, equipped.has(id))];
		})
	);
}

/** Pour order: spare copies, then what the loadout wears, then favourites. */
function pourRank(
	row: { _id: unknown; favourite?: boolean | null },
	worn: ReadonlySet<string>
): number {
	if (row.favourite) {
		return 2;
	}
	return worn.has(String(row._id)) ? 1 : 0;
}

/**
 * Up to `count` row ids to pour in: plain copies first, never one the loadout
 * wears; with `includeProtected` those come next, and favourites last. The
 * lowest level goes first, then the oldest, as in Combine (../inventory/
 * combine.ts): the copy the player levelled up is the last to go (#4638).
 */
export async function pickCopies(
	owner: Owner,
	itemId: Id,
	count: number,
	includeProtected: boolean,
	session: ClientSession
): Promise<Id[]> {
	const { base, kept, plain, traded, wornIds } = await ownedState(
		owner,
		itemId,
		session
	);
	if (includeProtected) {
		const worn = new Set(wornIds.map(String));
		const rows = await InventoryItemModel.find(
			base,
			{ _id: 1, favourite: 1 },
			{ session }
		)
			.sort({ favourite: 1, level: 1, _id: 1 })
			.limit(count + worn.size)
			.lean();
		return rows
			.sort((a, b) => pourRank(a, worn) - pourRank(b, worn))
			.slice(0, count)
			.map((r) => r._id);
	}
	const take = Math.min(count, plain - kept);
	if (take <= 0) {
		return [];
	}
	const rows = await InventoryItemModel.find(
		{ ...base, ...NOT_FAVOURITE, _id: { $nin: [...wornIds, ...traded] } },
		{ _id: 1 },
		{ session }
	)
		.sort({ level: 1, _id: 1 })
		.limit(take)
		.lean();
	return rows.map((r) => r._id);
}
