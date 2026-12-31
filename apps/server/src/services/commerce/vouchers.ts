// Shop vouchers (#202), player side: which voucher is in a cart, whether it
// still works, and what it takes off. A voucher is a code, an inventory item, or
// a gift from titan.tf that one player can use (#222).
// Paying with one: ./voucher-checkout.ts. Making and ending: ./vouchers-admin.ts.
import {
	type VoucherKind,
	type VoucherRule,
	voucherDiscount,
} from "@hype/contracts/voucher-discount";
import type {
	CartVoucher,
	CartVoucherSet,
	MyVouchers,
	VoucherProblem,
} from "@hype/contracts/vouchers";
import {
	CartVoucherModel,
	InventoryItemModel,
	mongoose,
	StoreItemModel,
	VoucherModel,
	VoucherUseModel,
} from "@hype/db";

import { tradedCopies } from "../inventory/auto-slot-rules";
import { NOT_BROKEN } from "../inventory/broken";
import { copyRank } from "../inventory/use-order";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { CommerceError } from "./errors";
import { cleanItemName } from "./items";
import type { Id } from "./purchase";
import type { ClientSession, ObjectId } from "./types";

export interface VoucherRow {
	_id: ObjectId;
	code: string;
	createdAt?: Date | null;
	endedAt: Date | null;
	expiresAt: Date;
	givenCents: number;
	itemId: ObjectId | null;
	itemIds: ObjectId[];
	kind: VoucherKind;
	name: string;
	used: number;
	/** The only player who can use it; null for a code or an item. */
	userId?: ObjectId | null;
	uses: number;
	value: number;
}

/** Why a voucher does not work at all ("no-match" is about the cart). */
export type DeadVoucher = Exclude<VoucherProblem, "no-match">;

/** The voucher of a cart as it stands now. */
export interface HeldVoucher {
	/** The inventory copy it uses up; null for a code. */
	copyId: ObjectId | null;
	problem: DeadVoucher | null;
	voucher: VoucherRow;
}

export const voucherCodeKey = (code: string): string =>
	code.trim().toLowerCase();

export const voucherRule = (voucher: VoucherRow): VoucherRule => ({
	itemIds: voucher.itemIds.map(String),
	kind: voucher.kind,
	value: voucher.value,
});

const REFUSALS: Record<DeadVoucher, { code: string; message: string }> = {
	ended: { code: "VOUCHER_ENDED", message: "This voucher has ended." },
	expired: { code: "VOUCHER_EXPIRED", message: "This voucher has expired." },
	"no-copy": {
		code: "VOUCHER_NO_COPY",
		message: "You do not have this voucher in your inventory.",
	},
	used: {
		code: "VOUCHER_USED",
		message: "You already used this code. It works once per player.",
	},
	"used-up": {
		code: "VOUCHER_USED_UP",
		message: "This code is used up.",
	},
};

/** The 409 of a voucher that does not work; `after` ends the message. */
export const voucherRefusal = (problem: DeadVoucher, after = "") =>
	new CommerceError(
		409,
		REFUSALS[problem].code,
		`${REFUSALS[problem].message}${after}`
	);

/**
 * The copy of the voucher item to use up: one in a trade goes after the others,
 * a favourite one last (../inventory/use-order).
 */
async function usableCopy(
	userId: Id,
	itemId: ObjectId,
	session: ClientSession | null
): Promise<{ _id: ObjectId } | undefined> {
	const copies = await InventoryItemModel.find(
		{ itemId, userId, ...NOT_BROKEN, ...NOT_WRAPPED },
		{ favourite: 1 },
		{ session }
	)
		.sort({ shiny: 1, _id: 1 })
		.lean<{ _id: ObjectId; favourite?: boolean | null }[]>();
	if (copies.length < 2) {
		return copies[0];
	}
	const traded = await tradedCopies(userId, session);
	const rankOf = (copy: (typeof copies)[number]) =>
		copyRank(copy, traded.has(String(copy._id)));
	return copies.toSorted((a, b) => rankOf(a) - rankOf(b))[0];
}

/**
 * Staff ended it before its time. One that ran out and made room for the next
 * voucher of its item has the moment it ran out as its `endedAt` (#6090).
 */
export const wasEnded = ({
	endedAt,
	expiresAt,
}: Pick<VoucherRow, "endedAt" | "expiresAt">): boolean =>
	endedAt !== null && endedAt < expiresAt;

/** Whether this player can use the voucher now. */
async function checkVoucher(
	voucher: VoucherRow,
	userId: Id,
	session: ClientSession | null
): Promise<HeldVoucher> {
	const dead = (problem: DeadVoucher): HeldVoucher => ({
		copyId: null,
		problem,
		voucher,
	});
	if (wasEnded(voucher)) {
		return dead("ended");
	}
	if (voucher.expiresAt.getTime() <= Date.now()) {
		return dead("expired");
	}
	if (voucher.itemId) {
		const copy = await usableCopy(userId, voucher.itemId, session);
		return copy
			? { copyId: copy._id, problem: null, voucher }
			: dead("no-copy");
	}
	const mine = await VoucherUseModel.exists({
		byCode: true,
		userId,
		voucherId: voucher._id,
	}).session(session);
	if (mine) {
		return dead("used");
	}
	return voucher.uses > 0 && voucher.used >= voucher.uses
		? dead("used-up")
		: { copyId: null, problem: null, voucher };
}

/** The voucher in the player's cart, or null. */
export async function heldVoucher(
	userId: Id,
	session: ClientSession | null
): Promise<HeldVoucher | null> {
	const held = await CartVoucherModel.findOne({ userId }, "voucherId", {
		session,
	}).lean<{ voucherId: ObjectId }>();
	const voucher =
		held &&
		(await VoucherModel.findById(held.voucherId, null, {
			session,
		}).lean<VoucherRow>());
	return voucher ? checkVoucher(voucher, userId, session) : null;
}

/** Names of the items vouchers count for, by id. */
export async function itemNames(
	ids: readonly ObjectId[]
): Promise<Map<string, string>> {
	if (ids.length === 0) {
		return new Map();
	}
	const items = await StoreItemModel.find({ _id: { $in: ids } }, "name").lean<
		{ _id: ObjectId; name: string }[]
	>();
	return new Map(items.map((i) => [String(i._id), cleanItemName(i.name)]));
}

/** What every view of a voucher says about it. */
export const voucherFacts = (
	voucher: VoucherRow,
	names: ReadonlyMap<string, string>
) => ({
	expiresAt: voucher.expiresAt.toISOString(),
	id: String(voucher._id),
	items: voucher.itemIds.map((itemId) => {
		const id = String(itemId);
		return { id, name: names.get(id) ?? "" };
	}),
	kind: voucher.kind,
	name: voucher.name,
	value: voucher.value,
});

/** The voucher of a cart that holds `lines`, with the cents it takes off. */
export async function cartVoucher(
	userId: Id,
	lines: readonly { itemId: string; price: number; quantity: number }[]
): Promise<CartVoucher | null> {
	const held = await heldVoucher(userId, null);
	if (!held) {
		return null;
	}
	const { problem, voucher } = held;
	const discount = problem ? 0 : voucherDiscount(voucherRule(voucher), lines);
	return {
		...voucherFacts(voucher, await itemNames(voucher.itemIds)),
		code: voucher.code || null,
		discount,
		problem: problem ?? (discount > 0 ? null : "no-match"),
	};
}

const notFound = () =>
	new CommerceError(
		404,
		"VOUCHER_NOT_FOUND",
		"No voucher has this code. Codes for gems, credits or Titan+ go on the Promotions page."
	);

/**
 * Put a voucher in the cart, or take it out. It takes the place of the one
 * that was there, so a cart never has two. Nothing is used up yet.
 */
export async function setCartVoucher(
	userId: Id,
	input: CartVoucherSet
): Promise<void> {
	if ("remove" in input) {
		await CartVoucherModel.deleteOne({ userId });
		return;
	}
	const voucher = await VoucherModel.findOne(
		"code" in input
			? { codeKey: voucherCodeKey(input.code) }
			: // A code is never found by its id: the player has to know it.
				{
					$or: [{ itemId: { $ne: null } }, { userId }],
					_id: input.voucherId,
				}
	).lean<VoucherRow>();
	if (!voucher) {
		throw notFound();
	}
	const { problem } = await checkVoucher(voucher, userId, null);
	if (problem) {
		throw voucherRefusal(problem);
	}
	await CartVoucherModel.updateOne(
		{ userId },
		{ $set: { voucherId: voucher._id } },
		{ upsert: true }
	);
}

/** Usable copies in the player's inventory, by item. */
async function copyCounts(
	userId: string,
	itemIds: readonly ObjectId[]
): Promise<Map<string, number>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const owned = await InventoryItemModel.aggregate<{
		_id: ObjectId;
		count: number;
	}>([
		{
			$match: {
				itemId: { $in: [...itemIds] },
				userId: new mongoose.Types.ObjectId(userId),
				...NOT_BROKEN,
				...NOT_WRAPPED,
			},
		},
		{ $group: { _id: "$itemId", count: { $sum: 1 } } },
	]);
	return new Map(owned.map((row) => [String(row._id), row.count]));
}

/**
 * The vouchers that work now: items in the player's inventory, and gifts from
 * titan.tf they did not use yet. The first to end comes first.
 */
export async function myVouchers(userId: string): Promise<MyVouchers> {
	const live = await VoucherModel.find({
		$or: [{ itemId: { $ne: null } }, { used: 0, userId }],
		endedAt: null,
		expiresAt: { $gt: new Date() },
	})
		.sort({ expiresAt: 1 })
		.lean<VoucherRow[]>();
	const counts = await copyCounts(
		userId,
		live.flatMap((v) => (v.itemId ? [v.itemId] : []))
	);
	const countOf = (v: VoucherRow) =>
		v.itemId ? (counts.get(String(v.itemId)) ?? 0) : 1;
	const mine = live.filter((v) => countOf(v) > 0);
	if (mine.length === 0) {
		return { items: [] };
	}
	const names = await itemNames(mine.flatMap((v) => v.itemIds));
	return {
		items: mine.map((v) => ({
			...voucherFacts(v, names),
			count: countOf(v),
			gift: Boolean(v.userId),
		})),
	};
}
