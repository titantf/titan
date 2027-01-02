// The 3-day hold on items (#483): for 72 hours, on the server's clock, a copy
// cannot leave its owner when
//
//   account  the owner signed up less than 72 hours ago (every item)
//   steam    the owner linked a Steam account less than 72 hours ago (every
//            item)
//   bought   this copy was bought less than 72 hours ago with real money, or
//            with gems while a gem purchase was less than 72 hours old
//            (`InventoryItem.heldUntil`, written when the copy is delivered)
//
// This is the only place that decides it. The item gateway asks
// `assertCopiesMayLeave` in the transaction that moves the copies, so every
// path is covered: trades, listings, buy orders, mystery boxes, games, gifts.
// It asks one more thing there: a weapon its owner dropped in game, that a
// teammate may be using, stays until it is back (#7016, ../inventory/lent.ts).
// Receiving is never asked, nor is a copy that comes back or was already
// sent: unwrapping a birthday gift always works.
import {
	ITEM_HOLD_MS,
	type ItemHold,
	type ItemHoldReason,
} from "@hype/contracts/item-hold";
import { AccountModel, LedgerEntryModel, UserModel } from "@hype/db";

import {
	anyLent,
	ITEM_LENT,
	LENT_BY_OWNER,
	LENT_MESSAGE,
} from "../inventory/lent";
import { type Id, MarketError, type Session, toObjectId } from "./common";
import { assertMayLeave, type LeaveMove } from "./tradable";

const MINUTE_MS = 60_000;

/** Ledger reasons of gems a player bought (not won, earned or given). */
const GEM_PURCHASES = [
	"exchange.buy",
	"exchange.bot-gems",
	"exchange.card-gems",
	"exchange.staff-gems",
];

const WHY: Record<ItemHoldReason, string> = {
	account: "items of a new account cannot be sold, traded or given for 3 days.",
	bought:
		"an item bought with real money or new gems cannot be sold, traded or given for 3 days.",
	steam:
		"items cannot be sold, traded or given for 3 days after a Steam account is linked.",
};

/** What anyone but the owner is told: not why, nor until when. */
export const HELD_BY_OWNER =
	"This item is on hold: its owner cannot sell, trade or give it yet.";

const END_TIME = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** The part of a copy the hold and the shop rule are read from. */
export interface HoldCopy {
	heldUntil?: Date | null;
	/** From a repeat set crate: the shop does not buy it (#2038). */
	noResale?: boolean | null;
}

/** The hold that ends last of `copies`: what is made from them keeps it. */
export function latestHold(copies: readonly HoldCopy[]): Date | undefined {
	const ends = copies.flatMap((copy) => copy.heldUntil?.getTime() ?? []);
	return ends.length > 0 ? new Date(Math.max(...ends)) : undefined;
}

/** What copies made from others keep of them: the hold and the shop rule. */
export interface MadeFrom {
	heldUntil?: Date;
	noResale?: boolean;
}

/** What is made from `copies` keeps this of them (#483, #2038). */
export const madeFrom = (copies: readonly HoldCopy[]): MadeFrom => ({
	heldUntil: latestHold(copies),
	...(copies.some(({ noResale }) => noResale) ? { noResale: true } : {}),
});

/** The hold that ends at `end`; null once it is that time. */
function holdUntil(
	reason: ItemHoldReason,
	end: Date,
	now: Date
): ItemHold | null {
	if (now.getTime() >= end.getTime()) {
		return null;
	}
	// Rounded up: at the minute shown, the hold is over.
	const shown = new Date(Math.ceil(end.getTime() / MINUTE_MS) * MINUTE_MS);
	return {
		reason,
		text: `On hold until ${END_TIME.format(shown)} UTC: ${WHY[reason]}`,
		until: end.toISOString(),
	};
}

/** The one that ends last; the first when they end together. */
const later = (a: ItemHold | null, b: ItemHold | null): ItemHold | null =>
	b && (!a || Date.parse(b.until) > Date.parse(a.until)) ? b : a;

const endOf = (start: Date): Date => new Date(start.getTime() + ITEM_HOLD_MS);

/** The hold on every item of an owner, from the two times it starts at. */
export function ownerHold(
	start: { linkedAt?: Date | null; signedUpAt?: Date | null },
	now: Date
): ItemHold | null {
	const { linkedAt, signedUpAt } = start;
	// Signing up through Steam links it in the same moment: one new account.
	const together =
		linkedAt &&
		signedUpAt &&
		Math.abs(linkedAt.getTime() - signedUpAt.getTime()) < MINUTE_MS;
	return later(
		signedUpAt ? holdUntil("account", endOf(signedUpAt), now) : null,
		linkedAt
			? holdUntil(together ? "account" : "steam", endOf(linkedAt), now)
			: null
	);
}

/** `ownerHold` of a player, read in the caller's transaction. */
export async function loadOwnerHold(
	ownerId: Id,
	session?: Session | null,
	now = new Date()
): Promise<ItemHold | null> {
	const userId = toObjectId(ownerId);
	const options = session ? { session } : {};
	const user = await UserModel.findById(
		userId,
		{ createdAt: 1 },
		options
	).lean<{ createdAt?: Date } | null>();
	const link = await AccountModel.findOne(
		{ providerId: "steam", userId },
		{ createdAt: 1 },
		options
	)
		.sort({ createdAt: -1 })
		.lean<{ createdAt?: Date } | null>();
	return ownerHold(
		{ linkedAt: link?.createdAt, signedUpAt: user?.createdAt },
		now
	);
}

/** The hold on one copy, given the hold on everything its owner has. */
export const copyHold = (
	owner: ItemHold | null,
	copy: HoldCopy,
	now = new Date()
): ItemHold | null =>
	later(
		owner,
		copy.heldUntil ? holdUntil("bought", copy.heldUntil, now) : null
	);

/** The words for this reader. */
export const holdTextFor = (hold: ItemHold, toOwner: boolean): string =>
	toOwner ? hold.text : HELD_BY_OWNER;

export interface LeaveHow {
	/** The player who asked for the move. */
	actorId?: Id | null;
	move: LeaveMove;
	/** Whose copies they are. */
	ownerId: Id;
}

/**
 * Refuse copies that may not leave their owner: medals and the staff switches
 * (./tradable.ts), then the hold (`409 ITEM_ON_HOLD`), then weapons that are
 * out on a server (`409 ITEM_LENT`, #7016). Call it in the transaction that
 * moves the copies.
 */
export async function assertCopiesMayLeave(
	rows: readonly (HoldCopy & { _id: Id; itemId: Id })[],
	how: LeaveHow,
	session?: Session,
	now = new Date()
): Promise<void> {
	if (rows.length === 0) {
		return;
	}
	await assertMayLeave(
		rows.map((row) => row.itemId),
		how.move,
		session
	);
	let hold = await loadOwnerHold(how.ownerId, session, now);
	for (const row of rows) {
		hold = copyHold(hold, row, now);
	}
	const toOwner = String(how.actorId) === String(how.ownerId);
	if (hold) {
		throw new MarketError(409, "ITEM_ON_HOLD", holdTextFor(hold, toOwner));
	}
	const ids = rows.map((row) => row._id);
	if (await anyLent(ids, session, now)) {
		const text = toOwner ? LENT_MESSAGE : LENT_BY_OWNER;
		throw new MarketError(409, ITEM_LENT, text);
	}
}

/** `heldUntil` of a copy bought with real money at `at`. */
export const paidHoldUntil = (at: Date): Date => endOf(at);

/**
 * `heldUntil` of a copy bought with gems at `at`: only when the buyer had
 * bought gems in the 72 hours before.
 */
export async function gemHoldUntil(
	buyerId: Id,
	at: Date,
	session?: Session
): Promise<Date | undefined> {
	const bought = await LedgerEntryModel.findOne(
		{
			createdAt: { $gt: new Date(at.getTime() - ITEM_HOLD_MS), $lte: at },
			currency: "gems",
			delta: { $gt: 0 },
			reason: { $in: GEM_PURCHASES },
			userId: toObjectId(buyerId),
		},
		{ _id: 1 },
		session ? { session } : {}
	).lean();
	return bought ? endOf(at) : undefined;
}
