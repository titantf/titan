// The two seams every refusal of a birthday gift goes through. Nothing else
// in ./ decides what may be given or who may give:
//
//   assertGiftContents  what may go into a gift: inventory items only, by the
//                       item rules a trade or a listing applies
//                       (../market/tradable.ts), checked against the
//                       sender's inventory
//   assertGiftTransfer  the transfer check a trade asks first
//                       (../market/transfer-guard.ts `assertTransferAllowed`,
//                       kind "gift"): on send for the sender and the
//                       receiver, on unwrap for the receiver and the sender
//
// A gift moves items from one account to another, so it must pass every rule
// a trade passes. `assertGiftTransfer` is the ONE call site for the shared
// account rules. The transfer hold (new accounts, new Steam links, bought
// gems: sec/hype-transfer-rules-1207) lands inside `assertTransferAllowed`
// itself, so gifts get it with no copy here; when that branch is on main,
// pass the gift's catalogue ids as `items` in `assertGiftTransfer` (the item
// flags for kind "gift") and mark the unwrap `actorOnlyReceives`. Until then
// the catalogue flags isTradable, isGiftable and isMarketable are not read:
// the model defaults them to false and nothing on the site enforces them, so
// a flag check would block every item.
import { BIRTHDAY_GIFT_MAX_ITEMS } from "@hype/contracts/birthday-gifts";
import { InventoryItemModel } from "@hype/db";

import { cleanItemName } from "../commerce/items";
import type { BanParty } from "../core/bans";
import { copyBlockReason, giftBlockReason } from "../market/tradable";
import {
	assertTransferAllowed,
	transferBlocked,
} from "../market/transfer-guard";
import { type GiftDef, loadGiftDefs } from "../secret-santa/gift-rules";
import { giftError, type Id, type ObjectId, type Session } from "./common";

/** What the sender asked to give: inventory copy ids. */
export interface GiftContentsInput {
	items: readonly string[];
}

/** A copy as the checks read it. */
export interface GiftCopy {
	_id: ObjectId;
	favourite?: boolean | null;
	itemId: ObjectId;
	loadoutSlot?: number | null;
}

export interface CheckedContents {
	/** Catalogue definitions of the copies, by item id. */
	defs: Map<string, GiftDef>;
	/** Copy ids, deduplicated and lower-cased, in the order given. */
	ids: string[];
	rows: GiftCopy[];
}

/** Why one catalogue item can never be given, or null (the trade rules). */
export const itemRefusal = (def: GiftDef | undefined): string | null =>
	def ? giftBlockReason(def) : "This item no longer exists.";

/** Why one copy cannot leave its owner's inventory as a gift, or null. */
export const copyRefusal = (copy: GiftCopy): string | null =>
	copyBlockReason(copy);

/**
 * Every refusal of what goes into a gift, for `senderId`, read in the
 * caller's transaction: 1 to BIRTHDAY_GIFT_MAX_ITEMS copies, owned by the
 * sender, not favourited, not equipped, not Flair, not a currency stand-in
 * (gift cards, Titan+ passes, EXP packs, refund tickets). The move itself
 * guards ownership, favourite and slot again.
 */
export async function assertGiftContents(
	senderId: Id,
	input: GiftContentsInput,
	session?: Session | null
): Promise<CheckedContents> {
	// Ids are hex: lower-case them so "ABC..." and "abc..." are one copy.
	const ids = [...new Set(input.items.map((id) => id.toLowerCase()))];
	if (ids.length < 1 || ids.length > BIRTHDAY_GIFT_MAX_ITEMS) {
		throw giftError(
			400,
			"GIFT_SIZE",
			`A gift holds 1 to ${BIRTHDAY_GIFT_MAX_ITEMS} items.`
		);
	}
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids }, userId: senderId },
		{ favourite: 1, itemId: 1, loadoutSlot: 1 },
		session ? { session } : {}
	).lean<GiftCopy[]>();
	if (rows.length !== ids.length) {
		throw giftError(
			409,
			"ITEM_UNAVAILABLE",
			"One of these items is no longer in your inventory."
		);
	}
	const defs = new Map(
		(
			await loadGiftDefs(
				rows.map((r) => r.itemId),
				session
			)
		).map((d) => [String(d._id), d])
	);
	for (const row of rows) {
		const copyReason = copyRefusal(row);
		if (copyReason) {
			throw giftError(409, "ITEM_LOCKED", copyReason, { id: String(row._id) });
		}
		const def = defs.get(String(row.itemId));
		const defReason = itemRefusal(def);
		if (defReason) {
			const name = def ? cleanItemName(def.name) : "This item";
			throw giftError(400, "ITEM_NOT_GIFTABLE", `${name}: ${defReason}`, {
				id: String(row._id),
			});
		}
	}
	return { defs, ids, rows };
}

export interface GiftTransferCheck {
	/** The signed-in player acting: the sender on send, the receiver on unwrap. */
	actor: BanParty;
	/** The other side: the receiver on send, the sender on unwrap. */
	counterpart: BanParty;
	now: Date;
	/** The transaction that moves the items. */
	session: Session;
	/** "send": the actor gives. "open": the actor receives what the counterpart gave. */
	step: "send" | "open";
}

/**
 * The transfer check of a birthday gift, inside the transaction that moves
 * the items, with the server's clock: the same rules a trade between the two
 * accounts passes. Throws the transfer guard's `DomainError` (`403 BANNED`
 * for the actor, `409 PARTNER_BANNED` for the other side).
 *
 * THE single call site for the shared account rules, the hook the transfer
 * hold (sec/hype-transfer-rules-1207) reaches gifts through: it lives in
 * `assertTransferAllowed`. With that branch, add `items` (catalogue ids) and,
 * on "open", `actorOnlyReceives: true` here.
 */
export async function assertGiftTransfer(
	check: GiftTransferCheck
): Promise<void> {
	await assertTransferAllowed({
		actor: check.actor,
		kind: "gift",
		now: check.now,
		session: check.session,
		...(check.step === "send"
			? { receivers: [check.counterpart] }
			: { givers: [check.counterpart] }),
	});
}

/**
 * Which of `parties` could be sent a gift now by the rules of
 * `assertGiftTransfer`, without throwing: the friends list greys out a
 * friend the send would refuse, and the alert job skips them. Switch it
 * with `assertGiftTransfer`.
 */
export async function giftReceivers(
	parties: BanParty[],
	now: Date
): Promise<boolean[]> {
	const blocked = await transferBlocked(parties, now);
	return blocked.map((no) => !no);
}
