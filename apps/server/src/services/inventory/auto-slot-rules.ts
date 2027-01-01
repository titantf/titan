// Which copy an Auto slot (#1772) may take. The preview asks for the best
// copy of every item, and the job asks again for each confirmed copy inside
// the transaction that slots it, so what changed in between is respected.
import type {
	AutoSlotLeft,
	AutoSlotOrder,
	AutoSlotRules,
} from "@hype/contracts/collection-auto-slot";
import {
	InventoryItemModel,
	ItemTextModel,
	LoadoutSlotModel,
	type mongoose,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";

import { isBroken } from "./broken";
import { InventoryError, itemNotFound } from "./errors";
import type { Id, Owner } from "./items";
import { hasAnyStyle } from "./style-view";
import { type WornCandidate, wornCopyOf } from "./worn-copy";
import { isWrapped } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession | null;

/** The fields of a copy the rules read. */
export interface RuleCopy extends WornCandidate {
	_id: ObjectId;
	/** Its owner named it or wrote on it (#1358). */
	customName?: object | null;
	customText?: object | null;
	favourite?: boolean | null;
	itemId: ObjectId;
	level?: number | null;
	serial?: number | null;
	/** It came out Shiny (#313). */
	shiny?: boolean | null;
	/** It counts kills (#316). */
	strange?: object | null;
	weapon?: object | null;
	wrap?: { by?: unknown } | null;
}

const COPY_FIELDS = {
	customName: 1,
	customText: 1,
	favourite: 1,
	itemId: 1,
	level: 1,
	paint: 1,
	serial: 1,
	shiny: 1,
	strange: 1,
	styles: 1,
	titleSize: 1,
	unusual: 1,
	"weapon.brokenAt": 1,
	wrap: 1,
} as const;

/** What the player's copies are used for, by inventory id. */
export interface CopyUses {
	equipped: ReadonlySet<string>;
	/** Shown with a text the player wrote for it. */
	texts: ReadonlySet<string>;
	trades: ReadonlySet<string>;
}

/** What an item offers: the copy to use, or why there is none. */
export type ItemPick =
	{ copy: RuleCopy; owned: number } | { reason: AutoSlotLeft };

/**
 * The player's copies of `itemIds` by item, the oldest first. A present that
 * somebody else wrapped is left out: nothing may tell what is inside (#1351).
 */
export async function copiesByItem(
	userId: Id,
	itemIds: readonly Id[],
	session: Session = null
): Promise<Map<string, RuleCopy[]>> {
	const rows = await InventoryItemModel.find(
		{ itemId: { $in: itemIds }, userId },
		COPY_FIELDS
	)
		.sort({ _id: 1 })
		.session(session)
		.lean<RuleCopy[]>();
	const byItem = new Map<string, RuleCopy[]>();
	for (const row of rows) {
		if (!row.wrap || String(row.wrap.by) === String(userId)) {
			const key = String(row.itemId);
			byItem.set(key, [...(byItem.get(key) ?? []), row]);
		}
	}
	return byItem;
}

/** The copies in the player's pending trade offers and open trade posts. */
export async function tradedCopies(
	userId: Id,
	session: Session
): Promise<Set<string>> {
	const pending = await TradeOfferModel.find(
		{ $or: [{ senderId: userId }, { partnerId: userId }], status: "pending" },
		{ _id: 1 }
	)
		.session(session)
		.lean();
	const offered = await TradeItemModel.find(
		{ ownerId: userId, tradeId: { $in: pending.map(({ _id }) => _id) } },
		{ inventoryItemId: 1 }
	)
		.session(session)
		.lean();
	const posts = await TradePostModel.find(
		{ status: "open", userId },
		{ has: 1 },
		WITH_GUILD_ONLY
	)
		.session(session)
		.lean();
	return new Set(
		[...offered, ...posts.flatMap(({ has }) => has)].map(
			({ inventoryItemId }) => String(inventoryItemId)
		)
	);
}

/** Where the copies of `byItem` are in use. */
export async function usesOf(
	userId: Id,
	byItem: ReadonlyMap<string, readonly RuleCopy[]>,
	session: Session = null
): Promise<CopyUses> {
	const trades = await tradedCopies(userId, session);
	const slots = await LoadoutSlotModel.find(
		{ userId },
		{ inventoryId: 1, itemId: 1 }
	)
		.session(session)
		.lean();
	const written = await ItemTextModel.find({ userId }, { itemId: 1 })
		.session(session)
		.lean();
	// The copy a slot shows (./worn-copy.ts): the picked one, or the one that
	// stands in for it when the player no longer has it.
	const shownOf = (itemId: unknown, picked?: unknown): string[] => {
		const copies = byItem.get(String(itemId)) ?? [];
		const shown = wornCopyOf(
			copies.filter((copy) => !isWrapped(copy)),
			picked
		);
		return shown ? [String(shown._id)] : [];
	};
	const worn = slots.map(({ inventoryId, itemId }) => ({
		ids: shownOf(itemId, inventoryId),
		itemId: String(itemId),
	}));
	return {
		equipped: new Set(worn.flatMap(({ ids }) => ids)),
		texts: new Set(
			written.flatMap(({ itemId }) => [
				...shownOf(itemId),
				...worn.flatMap((slot) =>
					slot.itemId === String(itemId) ? slot.ids : []
				),
			])
		),
		trades,
	};
}

/** Whether each switchable rule is about this copy. */
const NEVER: Record<
	AutoSlotRules["never"][number],
	(copy: RuleCopy, uses: CopyUses) => boolean
> = {
	changed: (copy, { texts }) =>
		Boolean(copy.titleSize?.percent) ||
		Boolean(copy.customName) ||
		Boolean(copy.customText) ||
		Boolean(copy.strange) ||
		hasAnyStyle(copy) ||
		texts.has(String(copy._id)),
	equipped: (copy, { equipped }) => equipped.has(String(copy._id)),
	favourite: (copy) => Boolean(copy.favourite),
	painted: (copy) => Boolean(copy.paint?.key && copy.paint.spec),
	shiny: (copy) => Boolean(copy.shiny),
	unusual: (copy) => Boolean(copy.unusual),
};

/** Why this copy stays out, or null when it may be used. */
function blockOf(
	copy: RuleCopy,
	uses: CopyUses,
	never: AutoSlotRules["never"]
): AutoSlotLeft | null {
	if (isWrapped(copy)) {
		return "wrapped";
	}
	if (isBroken(copy)) {
		return "broken";
	}
	if (uses.trades.has(String(copy._id))) {
		return "trade";
	}
	return never.find((rule) => NEVER[rule](copy, uses)) ?? null;
}

/** A present or a broken weapon is not a copy to fall back on. */
const ownedOf = (copies: readonly RuleCopy[]): number =>
	copies.filter((copy) => !(isWrapped(copy) || isBroken(copy))).length;

/** A copy without a level counts as the lowest. */
const levelOf = ({ level }: RuleCopy): number => level ?? -1;

/** `copies` with the first choice in front; they come oldest first. */
function inOrder(
	copies: readonly RuleCopy[],
	order: AutoSlotOrder
): RuleCopy[] {
	switch (order) {
		case "highest":
			return copies.toSorted((a, b) => levelOf(b) - levelOf(a));
		case "newest":
			return copies.toReversed();
		case "oldest":
			return [...copies];
		default:
			return copies.toSorted((a, b) => levelOf(a) - levelOf(b));
	}
}

/** Shiny copies go last, whatever the order (#313). */
const shinyLast = (copies: readonly RuleCopy[]): RuleCopy[] =>
	copies.toSorted((a, b) => Number(a.shiny ?? 0) - Number(b.shiny ?? 0));

/** The copy an Auto slot uses of one item the player has. */
export function pickCopy(
	copies: readonly RuleCopy[],
	uses: CopyUses,
	{ moreThan, never, order }: AutoSlotRules & { order: AutoSlotOrder }
): ItemPick {
	const owned = ownedOf(copies);
	const ordered = shinyLast(inOrder(copies, order));
	const copy = ordered.find((one) => blockOf(one, uses, never) === null);
	if (copy && owned > moreThan) {
		return { copy, owned };
	}
	const [first] = ordered;
	const blocked = copy || !first ? null : blockOf(first, uses, never);
	return { reason: blocked ?? "few" };
}

/** What the player reads next to a copy that was left alone. */
const REFUSED: Record<AutoSlotLeft, string> = {
	broken: "Broken weapons can't be slotted.",
	changed: "You changed how this copy looks, so it was left alone.",
	equipped: "You have this copy equipped, so it was left alone.",
	favourite: "This copy is a favourite, so it was left alone.",
	few: "You no longer have enough copies of it.",
	painted: "This copy is painted, so it was left alone.",
	shiny: "This copy is Shiny, so it was left alone.",
	trade: "This copy is in a trade, so it was left alone.",
	unusual: "This copy is Unusual, so it was left alone.",
	wrapped: "This copy is gift wrapped, so it was left alone.",
};

/**
 * The confirmed copy when every rule still allows it; else it throws the
 * reason. It never looks for another copy.
 */
export async function assertStillFree(
	{ userId }: Owner,
	inventoryId: Id,
	{ moreThan, never }: AutoSlotRules,
	session: mongoose.ClientSession
): Promise<RuleCopy> {
	const row = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId },
		COPY_FIELDS
	)
		.session(session)
		.lean<RuleCopy>();
	if (!row) {
		throw itemNotFound();
	}
	const byItem = await copiesByItem(userId, [row.itemId], session);
	const uses = await usesOf(userId, byItem, session);
	const copies = byItem.get(String(row.itemId)) ?? [];
	const reason =
		blockOf(row, uses, never) ?? (ownedOf(copies) > moreThan ? null : "few");
	if (reason) {
		throw new InventoryError(
			409,
			`AUTO_SLOT_${reason.toUpperCase()}`,
			REFUSED[reason]
		);
	}
	return row;
}
