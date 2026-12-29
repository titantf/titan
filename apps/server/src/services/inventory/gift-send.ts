// "Send gift" on a present (#1778): the owner picks a player and the present
// is in that player's inventory. Nothing to accept and nothing asked in return.
// Who may receive it follows the other gifts: no ban or block between the two,
// and the receiver's own gift and offer settings (../market/gift-partner.ts).
//
// One transaction: the row changes its owner (with one history entry that
// names both players) and the receiver gets a notification, or neither. The
// guarded move finds the present once, so a second try sends nothing. After
// the commit the receiver's gift email is queued (../email/triggers.ts).
import { isDomainError } from "@hype/contracts/errors";
import type { GiftSendCheck, GiftWrapResult } from "@hype/contracts/gift-wrap";
import { mongoose, NotificationModel, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { emailPresent } from "../email/triggers";
import { copyHold, loadOwnerHold } from "../market/item-hold";
import { isOfferedTo, offerChoice } from "../market/offer-rules";
import {
	copyBlockReason,
	giftBlockReason,
	NOT_FAVOURITE,
} from "../market/tradable";
import { assertTransferAllowed } from "../market/transfer-guard";
import { blockRefusal } from "../social/block-checks";
import { friendsSince } from "../social/follows";
import { InventoryError } from "./errors";
import { handOver } from "./item-gateway";
import { originOfParcel } from "./item-origin";
import { type ClientSession, type Id, loadOwned, type Owner } from "./items";
import { isWrapped } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

/** The history reference and `via` of a present that was sent. */
const SENT_REF = "GiftWrap";
const SENT_VIA = "giftwrap";

const oid = (id: Id): ObjectId => new mongoose.Types.ObjectId(String(id));

interface Receiver {
	name: string;
	settings?: { openGifts?: boolean; tradeOffersTitan?: unknown };
	steamId: string;
	userId: ObjectId;
}

/** The receiver, when they take gifts from this player. */
async function receiverFor(
	owner: Owner,
	recipientId: Id,
	session: ClientSession
): Promise<Receiver> {
	const to = await ProfileModel.findOne(
		{ userId: oid(recipientId) },
		{
			name: 1,
			"settings.openGifts": 1,
			"settings.tradeOffersTitan": 1,
			steamId: 1,
			userId: 1,
		},
		{ session }
	).lean<Receiver>();
	if (!to) {
		throw new InventoryError(
			404,
			"RECEIVER_NOT_FOUND",
			"This player does not exist."
		);
	}
	if (String(to.userId) === String(owner.userId)) {
		throw new InventoryError(
			400,
			"SELF",
			"You cannot send a gift to yourself."
		);
	}
	const blocked = await blockRefusal(owner.userId, to.userId);
	if (blocked) {
		throw new InventoryError(403, "BLOCKED", blocked);
	}
	await assertTransferAllowed({
		actor: { steamId: owner.steamId, userId: owner.userId },
		kind: "gift",
		receivers: [{ steamId: to.steamId, userId: to.userId }],
		session,
	});
	const friends = await friendsSince(oid(owner.userId), to.userId, session);
	const open =
		friends !== null ||
		to.settings?.openGifts === true ||
		isOfferedTo(offerChoice(to.settings?.tradeOffersTitan), "stranger");
	if (!open) {
		throw new InventoryError(
			403,
			"GIFTS_CLOSED",
			`${to.name} only takes gifts from friends.`
		);
	}
	return to;
}

/** The receiver of this present, or the reason it cannot be sent. */
async function checkSend(
	owner: Owner,
	inventoryId: Id,
	recipientId: Id,
	session: ClientSession
): Promise<Receiver> {
	const { item, row } = await loadOwned(owner, inventoryId, session);
	if (!isWrapped(row)) {
		throw new InventoryError(
			409,
			"NOT_WRAPPED",
			"This item is not a present (any more)."
		);
	}
	// A present is never worn (./wrapped.ts).
	const blocked = giftBlockReason(item) ?? copyBlockReason(row, false);
	if (blocked) {
		// The reason tells what kind of item it is: only its wrapper knows that.
		// A favourite says nothing about it, and its holder can undo it (#4641).
		const heart = copyBlockReason({ favourite: row.favourite }, false);
		const told =
			blocked === heart || String(row.wrap?.by) === String(owner.userId);
		throw new InventoryError(
			409,
			"NOT_GIVABLE",
			told ? blocked : "This present cannot be given to another player."
		);
	}
	// Told before the confirm; the item gateway asks again as the present moves.
	const hold = copyHold(await loadOwnerHold(owner.userId, session), row);
	if (hold) {
		throw new InventoryError(409, "ITEM_ON_HOLD", hold.text);
	}
	return receiverFor(owner, recipientId, session);
}

/**
 * Whether the owner can send this present to that player, asked before they
 * confirm: the reason in plain words, or null.
 */
export async function sendCheck(
	owner: Owner,
	inventoryId: Id,
	recipientId: Id
): Promise<GiftSendCheck> {
	try {
		await withTransaction((session) =>
			checkSend(owner, inventoryId, recipientId, session)
		);
		return { blocked: null };
	} catch (error) {
		if (isDomainError(error) && error.code !== "ITEM_NOT_FOUND") {
			return { blocked: error.message };
		}
		throw error;
	}
}

/** Give the present to another player, who unwraps it when they like. */
export async function sendPresent(
	owner: Owner,
	inventoryId: Id,
	recipientId: Id
): Promise<GiftWrapResult> {
	const { mail, result } = await withTransaction(async (session) => {
		const to = await checkSend(owner, inventoryId, recipientId, session);
		const sender = await ProfileModel.findOne(
			{ userId: oid(owner.userId) },
			{ name: 1 },
			{ session }
		).lean<{ name: string }>();
		const moved = await handOver(
			inventoryId,
			owner.userId,
			{ steamId: to.steamId, userId: to.userId },
			{
				actorId: owner.userId,
				event: "traded",
				origin: originOfParcel(SENT_REF, owner.userId, new Date()) ?? undefined,
				ref: { id: oid(inventoryId), type: SENT_REF },
				via: SENT_VIA,
			},
			session,
			{ ...NOT_FAVOURITE, wrap: { $ne: null } }
		);
		if (moved === null) {
			throw new InventoryError(
				409,
				"ITEM_GONE",
				"This present changed while you sent it. Nothing was sent; try again."
			);
		}
		const noticeId = new mongoose.Types.ObjectId();
		await NotificationModel.insertMany(
			[
				{
					_id: noticeId,
					category: "items" as const,
					message: "It is in your inventory. Unwrap it whenever you like.",
					payload: { href: `/inventory/me?inspect=${String(inventoryId)}` },
					recipientId: to.userId,
					senderId: oid(owner.userId),
					title: `You have a present from ${sender?.name ?? "a player"}`,
					type: "gift.received",
				},
			],
			{ session }
		);
		return {
			mail: { fromUserId: owner.userId, noticeId, toUserId: to.userId },
			result: {
				itemId: String(inventoryId),
				message: `Sent. ${to.name} has your present in their inventory now.`,
			},
		};
	});
	emailPresent(mail);
	return result;
}
