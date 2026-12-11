// Stake access for coinflips and the super jackpot: the inventory items a
// player can put in (pickers, quotes), taking them out of the inventory while
// a game holds them, and handing them out again. The holds live in the
// inventory package (../inventory/holds.ts); a held copy is a locked BankItem
// row, which is what a pot row stores as `bankItemId`.
import type { mongoose } from "@hype/db";
import { BankItemModel, StoreItemModel } from "@hype/db";
import { cleanItemText } from "../casino/common";
import { poolItemIntoLottery } from "../casino/lottery";
import type { HeldAwardFound, HoldRef } from "../inventory";
import {
	awardHeldItems,
	holdItems,
	InventoryError,
	releaseHeldItems,
	stakeableRows,
} from "../inventory";
import { CoinflipError } from "./errors";

type Id = mongoose.Types.ObjectId;

/** A stake joined with its store item, as shown in pickers and pots. */
export interface StakeItem {
	description: string;
	/** The inventory row (picker, quote) or the held row (after a hold). */
	id: Id;
	image: string;
	name: string;
	/** Cents (store_items.item_price). */
	price: number;
	quality: string;
	steamId: string;
	storeItemId: Id;
	userId: Id;
}

interface CopyRow {
	_id: Id;
	itemId: Id;
	steamId?: string | null;
	userId: Id;
}
interface StoreRow {
	_id: Id;
	description?: string | null;
	image?: string | null;
	name: string;
	price?: number | null;
	quality?: string | null;
}

async function joinStore(
	rows: readonly CopyRow[],
	session?: mongoose.ClientSession
): Promise<StakeItem[]> {
	const storeIds = [...new Set(rows.map((r) => String(r.itemId)))];
	const stores = await StoreItemModel.find({ _id: { $in: storeIds } })
		.select("name quality image description price")
		.session(session ?? null)
		.lean<StoreRow[]>();
	const byId = new Map(stores.map((s) => [String(s._id), s]));
	const items: StakeItem[] = [];
	for (const row of rows) {
		const store = byId.get(String(row.itemId));
		if (!store) {
			continue;
		}
		items.push({
			description: cleanItemText(store.description),
			id: row._id,
			image: store.image ?? "",
			name: cleanItemText(store.name),
			price: Math.max(0, Math.round(store.price ?? 0)),
			quality: store.quality ?? "",
			steamId: row.steamId ?? "",
			storeItemId: store._id,
			userId: row.userId,
		});
	}
	return items;
}

/**
 * The user's inventory items a coinflip or jackpot can take, sorted by name.
 * `search` matches "<quality> <name>" case-insensitively (legacy LIKE).
 */
export async function listStakeItems(
	userId: Id | string,
	{ search, minPrice = 0 }: { search?: string; minPrice?: number } = {}
): Promise<StakeItem[]> {
	let items = await joinStore(await stakeableRows(userId));
	const q = search?.trim().toLowerCase();
	if (q) {
		items = items.filter((i) =>
			`${i.quality} ${i.name}`.toLowerCase().includes(q)
		);
	}
	return items
		.filter((i) => i.price >= minPrice)
		.sort((a, b) => a.name.localeCompare(b.name) || b.price - a.price);
}

/**
 * Price the given inventory rows without taking them (legacy
 * update_new_coinflip_total). Only rows the user still owns count.
 */
export async function quoteStakeItems(
	userId: Id | string,
	ids: readonly string[]
): Promise<{ items: StakeItem[]; total: number }> {
	const rows = await stakeableRows(userId, [...new Set(ids)]);
	const items = await joinStore(rows);
	return { items, total: items.reduce((s, i) => s + i.price, 0) };
}

/**
 * Take the user's inventory items `ids` into a game inside `session`
 * (all or nothing) and return the held copies with their priced snapshots
 * (`id` = the held row a pot stores). Any item that is not theirs any more
 * throws ITEM_UNAVAILABLE (legacy "exist") and the transaction aborts.
 */
export async function holdStakeItems(
	userId: Id | string,
	ids: readonly string[],
	ref: HoldRef,
	session: mongoose.ClientSession,
	{ requirePositivePrice = false } = {}
): Promise<StakeItem[]> {
	const unique = [...new Set(ids)];
	const held = await holdItems(userId, unique, ref, session).catch(
		(error: unknown) => {
			throw error instanceof InventoryError
				? new CoinflipError(error.code, error.message, error.status)
				: error;
		}
	);
	const rows = await BankItemModel.find({
		_id: { $in: held.map((copy) => copy.id) },
	})
		.select("_id itemId steamId userId")
		.session(session)
		.lean<CopyRow[]>();
	const items = await joinStore(rows, session);
	if (items.length !== unique.length) {
		throw new CoinflipError("ITEM_UNAVAILABLE", "Unknown item.", 409);
	}
	if (requirePositivePrice && items.some((i) => i.price <= 0)) {
		throw new CoinflipError(
			"ITEM_UNAVAILABLE",
			"Items without a value cannot be deposited.",
			409
		);
	}
	return items;
}

/**
 * Hand every item the game still holds to the winner's inventory. Run after
 * the house cut moved its item to the lottery (that item is held by the
 * Lottery now). The items the other players staked reach the winner's
 * found-items inbox (`found`).
 */
export function awardStake(
	ref: HoldRef,
	to: { userId: Id; steamId: string },
	session: mongoose.ClientSession,
	found?: HeldAwardFound
): Promise<string[]> {
	return awardHeldItems(ref, to, session, { found });
}

/** Give every item a cancelled game still holds back to its owner's inventory. */
export function returnStake(
	ref: HoldRef,
	session: mongoose.ClientSession
): Promise<number> {
	return releaseHeldItems(ref, session);
}

/* --------------------------------- lottery --------------------------------- */

export interface HouseCut {
	bankItemId: Id;
	lotteryId: Id;
	price: number;
}

/** House cut rate (legacy): 10% of the pot. */
export const HOUSE_CUT_RATE = 0.1;

/**
 * Pick the house-cut item (legacy join_coinflip.php / draw_jackpot.php): the
 * single most expensive pot item worth at most 10% of the pot. Null when no
 * item qualifies (small pots pay out in full).
 */
export function pickHouseCut<T extends { price: number }>(
	potItems: readonly T[],
	potValue: number
): T | null {
	const cut = potValue * HOUSE_CUT_RATE;
	let best: T | null = null;
	for (const item of potItems) {
		if (item.price <= cut && (!best || item.price > best.price)) {
			best = item;
		}
	}
	return best;
}

/**
 * Move the house cut into the open lottery through the casino package
 * (`poolItemIntoLottery`, which opens a lottery when none is running and
 * re-points the hold only if this game still holds the item). The item is
 * attributed to `contributor`. Runs inside the caller's transaction.
 * `bankItemId` of a pot row is the held copy.
 */
export async function moveHouseCutToLottery(
	potItems: { bankItemId: Id; price: number }[],
	potValue: number,
	from: { refType: "Coinflip" | "Jackpot"; refId: Id },
	contributor: { userId: Id; steamId: string },
	session: mongoose.ClientSession
): Promise<HouseCut | null> {
	const candidate = pickHouseCut(potItems, potValue);
	if (!candidate) {
		return null;
	}
	const lotteryId = await poolItemIntoLottery(
		{
			bankItemId: candidate.bankItemId,
			from,
			price: candidate.price,
			source: "coinflip",
			steamId: contributor.steamId,
			userId: contributor.userId,
		},
		session
	);
	return {
		bankItemId: candidate.bankItemId,
		lotteryId,
		price: candidate.price,
	};
}
