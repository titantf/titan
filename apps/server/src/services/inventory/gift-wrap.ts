// Gift Wrap (#1351), like TF2's. The owner spends one Gift Wrap to make a
// tradable copy a present; the present is sent (./gift-send.ts) or traded (the
// wrap travels with it, ITEM_COPY_FIELDS); its new owner unwraps it and the
// copy carries the wrapper's gift origin ("Gifted by <wrapper> · <date>",
// via `gift_wrap`). The wrapper may also open their own present again (the
// Gift Wrap stays spent, the copy gets no gift mark).
//
// One transaction per action: the Gift Wrap is consumed and the copy wrapped
// together, each with its item history entry (`used`, `wrapped`). The copy
// never leaves its row, so nothing is duplicated or lost.
import { plainText } from "@hype/contracts/colour-codes";
import type { GiftWrapResult, GiftWrapState } from "@hype/contracts/gift-wrap";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	copyBlockReason,
	flagBlockReason,
	giftBlockReason,
	NOT_FAVOURITE,
	type TradableDef,
} from "../market/tradable";
import { tradedCopies } from "./auto-slot-rules";
import { wrapViews } from "./copy-marks";
import { InventoryError } from "./errors";
import { GIFT_WRAP_ID } from "./gift-wrap-item";
import type { HistoryViewer } from "./history-players";
import { type StoredItemWrap, unwrapCopy, wrapCopy } from "./item-gateway-wrap";
import { consume, type Id, loadOwned, type Owner } from "./items";
import { refuseIfLent } from "./lent";
import { pruneLoadout } from "./loadout";
import { isWorn } from "./worn-now";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

const oid = (id: Id): ObjectId => new mongoose.Types.ObjectId(String(id));

/** The catalog id of the Gift Wrap (null until the job has added it). */
export async function giftWrapItemId(): Promise<ObjectId | null> {
	const def = await StoreItemModel.findOne(
		{ legacyId: GIFT_WRAP_ID },
		{ _id: 1 }
	).lean<{ _id: ObjectId }>();
	return def?._id ?? null;
}

interface WrapDef extends TradableDef {
	_id: ObjectId | string;
}

interface WrapRow {
	favourite?: boolean | null;
	quantity?: number | null;
	weapon?: object | null;
	wrap?: StoredItemWrap | null;
}

/**
 * Why this copy cannot be wrapped (`worn`: it is equipped), or null. The list
 * of what can be wrapped (./gift-wrap-list.ts) asks here too.
 */
export function wrapBlockReason(
	item: WrapDef,
	row: WrapRow,
	giftWrapId: ObjectId | string | null,
	worn: boolean
): string | null {
	if (row.wrap) {
		return "This item is already a present.";
	}
	if (giftWrapId && String(item._id) === String(giftWrapId)) {
		return "A Gift Wrap cannot wrap another Gift Wrap.";
	}
	if (flagBlockReason(item, "trade")) {
		return "Untradable items cannot be wrapped.";
	}
	if ((row.quantity ?? 1) > 1) {
		return "Old stacks of several items cannot be wrapped.";
	}
	return giftBlockReason(item) ?? copyBlockReason(row, worn);
}

/** Gift Wraps `userId` holds (not counting one that is itself a present). */
const countWraps = (userId: Id, giftWrapId: ObjectId) =>
	InventoryItemModel.countDocuments({
		itemId: giftWrapId,
		userId: oid(userId),
		wrap: null,
	});

const nameOf = (item: { name?: string | null; quality?: string | null }) =>
	`${item.quality ?? ""} ${plainText(item.name ?? "")}`.trim();

/**
 * The Gift Wrap that is spent on `target`, or undefined without one: a plain
 * one that is in no trade offer or trade post, so wrapping does not break a
 * trade. Then the others, a favourited one (#4322) last.
 */
async function wrapToSpend(
	userId: ObjectId,
	giftWrapId: ObjectId,
	target: Id,
	session: mongoose.ClientSession
): Promise<{ _id: ObjectId } | undefined> {
	const papers = await InventoryItemModel.find(
		{ _id: { $ne: oid(target) }, itemId: giftWrapId, userId, wrap: null },
		{ favourite: 1 },
		{ session }
	)
		.sort({ favourite: 1, _id: 1 })
		.lean<{ _id: ObjectId; favourite?: boolean | null }[]>();
	const traded = await tradedCopies(userId, session);
	const spare = papers.find(
		({ _id, favourite }) => !(favourite || traded.has(String(_id)))
	);
	return spare ?? papers[0];
}

/** Wrap one of the owner's copies, spending one of their Gift Wraps. */
export async function wrapItem(
	owner: Owner,
	inventoryId: Id
): Promise<GiftWrapResult> {
	const giftWrapId = await giftWrapItemId();
	if (!giftWrapId) {
		throw new InventoryError(
			409,
			"NO_GIFT_WRAP",
			"You need a Gift Wrap from the shop to wrap an item."
		);
	}
	return withTransaction(async (session) => {
		const { item, row } = await loadOwned(owner, inventoryId, session);
		const worn = await isWorn(row, session);
		const blocked = wrapBlockReason(item, row, giftWrapId, worn);
		if (blocked) {
			throw new InventoryError(409, "NOT_WRAPPABLE", blocked);
		}
		await refuseIfLent(row._id, session);
		const userId = oid(owner.userId);
		const paper = await wrapToSpend(userId, giftWrapId, row._id, session);
		if (!paper) {
			throw new InventoryError(
				409,
				"NO_GIFT_WRAP",
				"You need a Gift Wrap from the shop to wrap an item."
			);
		}
		await consume(owner, paper._id, session, {
			event: "used",
			ref: { id: row._id, type: "InventoryItem" },
			via: "applied",
		});
		const wrapped = await wrapCopy(
			row._id,
			userId,
			{ id: paper._id, type: "InventoryItem" },
			session,
			NOT_FAVOURITE
		);
		if (!wrapped) {
			throw new InventoryError(
				409,
				"ITEM_GONE",
				"This item changed while you wrapped it. Nothing was spent; try again."
			);
		}
		// A present is never worn: unequip the definition when no plain copy is left.
		await pruneLoadout(owner.userId, { itemIds: [item._id], session });
		return {
			itemId: String(row._id),
			message: `${nameOf(item)} is now a present. Send it to someone; they unwrap it.`,
		};
	});
}

/**
 * Open a present the owner holds. Wrapped by someone else, the copy now
 * carries their gift origin (via `gift_wrap`); the owner's own present keeps
 * the origin it had.
 */
export function unwrapItem(
	owner: Owner,
	inventoryId: Id
): Promise<GiftWrapResult> {
	return withTransaction(async (session) => {
		const { item } = await loadOwned(owner, inventoryId, session);
		const userId = oid(owner.userId);
		const now = new Date();
		const gave: { by: ObjectId | null } = { by: null };
		const opened = await unwrapCopy(
			inventoryId,
			userId,
			(wrap) => {
				if (String(wrap.by) === String(userId)) {
					return null;
				}
				gave.by = wrap.by;
				return { at: now, giverId: wrap.by, kind: "gift", via: "gift_wrap" };
			},
			session
		);
		if (!opened) {
			throw new InventoryError(
				409,
				"NOT_WRAPPED",
				"This item is not a present (any more)."
			);
		}
		return {
			itemId: String(opened._id),
			message: gave.by
				? `You unwrapped ${nameOf(item)}!`
				: `${nameOf(item)} is unwrapped. The Gift Wrap stays used.`,
		};
	});
}

/** Wrapping this copy takes the item off: it is worn, and this is the last. */
async function takesOff(
	userId: Id,
	row: { _id: ObjectId; itemId: Id }
): Promise<boolean> {
	const copy = { itemId: row.itemId, userId: oid(userId) };
	if (!(await LoadoutSlotModel.exists(copy))) {
		return false;
	}
	const another = await InventoryItemModel.exists({
		...copy,
		_id: { $ne: row._id },
		...NOT_WRAPPED,
	});
	return another === null;
}

/** What the owner may do with Gift Wrap on one of their copies. */
export async function giftWrapState(
	owner: Owner,
	inventoryId: Id,
	viewer: HistoryViewer | null
): Promise<GiftWrapState> {
	const [{ item, row }, giftWrapId] = await Promise.all([
		loadOwned(owner, inventoryId),
		giftWrapItemId(),
	]);
	const [wrap] = await wrapViews([row], viewer);
	const blocked = wrap
		? null
		: wrapBlockReason(item, row, giftWrapId, await isWorn(row));
	return {
		blocked,
		takesOff: !(wrap || blocked) && (await takesOff(owner.userId, row)),
		wrap: wrap ?? null,
		wraps: giftWrapId ? await countWraps(owner.userId, giftWrapId) : 0,
	};
}
