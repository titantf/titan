// Shop vouchers (#202), staff side: the list with what each one took off,
// making one (root) and ending one (admin). A voucher is never changed: what a
// player saw stays true. Every change writes its staff log row in the same
// transaction.
import type { PageResult } from "@hype/contracts/pagination";
import type {
	AdminVoucher,
	VoucherCreate,
	VoucherListQuery,
	VoucherState,
} from "@hype/contracts/vouchers-admin";
import { StoreItemModel, VoucherModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { pageResult } from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { CommerceError, isDuplicateKey, wrapError } from "./errors";
import { cleanItemName, isShopItem, type StoreItemLean } from "./items";
import type { ClientSession, ObjectId } from "./types";
import {
	itemNames,
	type VoucherRow,
	voucherCodeKey,
	voucherFacts,
	wasEnded,
} from "./vouchers";

function stateOf(voucher: VoucherRow, now: Date): VoucherState {
	if (wasEnded(voucher)) {
		return "ended";
	}
	if (voucher.expiresAt <= now) {
		return "expired";
	}
	return voucher.uses > 0 && voucher.used >= voucher.uses ? "used-up" : "live";
}

async function toRows(vouchers: VoucherRow[]): Promise<AdminVoucher[]> {
	const now = new Date();
	const names = await itemNames(
		vouchers.flatMap((v) => (v.itemId ? [v.itemId, ...v.itemIds] : v.itemIds))
	);
	return vouchers.map((v) => {
		const itemId = v.itemId ? String(v.itemId) : null;
		return {
			...voucherFacts(v, names),
			code: v.code || null,
			createdAt: isoOrNull(v.createdAt),
			givenCents: v.givenCents,
			item: itemId ? { id: itemId, name: names.get(itemId) ?? "" } : null,
			state: stateOf(v, now),
			used: v.used,
			uses: v.uses,
		};
	});
}

const notFound = () =>
	new CommerceError(404, "VOUCHER_NOT_FOUND", "This voucher does not exist");

async function rowOf(id: ObjectId | string): Promise<AdminVoucher> {
	const voucher = await VoucherModel.findById(id).lean<VoucherRow>();
	const [row] = voucher ? await toRows([voucher]) : [];
	if (!row) {
		throw notFound();
	}
	return row;
}

/** What players can use at `now`; the Mongo form of `stateOf` "live". */
const liveFilter = (now: Date) => ({
	$or: [{ uses: 0 }, { $expr: { $lt: ["$used", "$uses"] } }],
	endedAt: null,
	expiresAt: { $gt: now },
});

/**
 * Vouchers newest first; `q` is the start of a code or a part of a name.
 * Birthday gifts (#222) are left out: there is one for every player.
 */
export async function listVouchers(
	query: VoucherListQuery
): Promise<PageResult<AdminVoucher>> {
	const live = liveFilter(new Date());
	const filters: Record<string, unknown>[] = [{ userId: null }];
	if (query.show === "live") {
		filters.push(live);
	} else if (query.show === "over") {
		filters.push({ $nor: [live] });
	}
	if (query.q) {
		filters.push({
			$or: [
				{ codeKey: { $regex: `^${escapeRegex(voucherCodeKey(query.q))}` } },
				{ name: { $options: "i", $regex: escapeRegex(query.q) } },
			],
		});
	}
	const filter = { $and: filters };
	const [vouchers, total] = await Promise.all([
		VoucherModel.find(filter)
			.sort({ _id: -1 })
			.skip((query.page - 1) * query.limit)
			.limit(query.limit)
			.lean<VoucherRow[]>(),
		VoucherModel.countDocuments(filter),
	]);
	return pageResult(await toRows(vouchers), total, query);
}

/** The items a new voucher counts for: every one is sold in the shop. */
async function checkedItems(ids: readonly string[]): Promise<ObjectId[]> {
	const unique = [...new Set(ids)];
	if (unique.length === 0) {
		return [];
	}
	const items = await StoreItemModel.find({
		_id: { $in: unique },
	}).lean<StoreItemLean[]>();
	const sold = items.filter(isShopItem);
	if (sold.length !== unique.length) {
		const other = items.find((item) => !isShopItem(item));
		throw new CommerceError(
			400,
			"VOUCHER_ITEM_NOT_SOLD",
			other
				? `The shop does not sell ${cleanItemName(other.name)}`
				: "An item of this voucher does not exist"
		);
	}
	return sold.map((item) => item._id);
}

/** The item that becomes the voucher. */
async function voucherItem(id: string): Promise<StoreItemLean> {
	const item = await StoreItemModel.findOne({
		_id: id,
		retiredAt: null,
	}).lean<StoreItemLean>();
	if (!item) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
	}
	return item;
}

/**
 * An item is one voucher at a time, and one that ran out still counts as that
 * one until it has an `endedAt` (#6090). It gets the moment it ran out.
 */
async function freeItem(
	itemId: ObjectId,
	session: ClientSession
): Promise<void> {
	const old = await VoucherModel.findOne(
		{ endedAt: null, expiresAt: { $lte: new Date() }, itemId },
		{ expiresAt: 1 }
	)
		.session(session)
		.lean<Pick<VoucherRow, "_id" | "expiresAt">>();
	if (old) {
		await VoucherModel.updateOne(
			{ _id: old._id, endedAt: null },
			{ $set: { endedAt: old.expiresAt } },
			{ session }
		);
	}
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Make a voucher: a code, or an item players get like any other. */
export async function createVoucher(
	input: VoucherCreate,
	actor: StaffActor
): Promise<AdminVoucher> {
	const [itemIds, item] = await Promise.all([
		checkedItems(input.itemIds),
		input.itemId ? voucherItem(input.itemId) : null,
	]);
	const code = input.code ?? "";
	const expiresAt = new Date(Date.now() + input.validSeconds * 1000);
	try {
		const id = await withTransaction(async (session) => {
			if (item) {
				await freeItem(item._id, session);
			}
			const [doc] = await VoucherModel.create(
				[
					{
						code,
						codeKey: voucherCodeKey(code),
						expiresAt,
						itemId: item?._id ?? null,
						itemIds,
						kind: input.kind,
						name: input.name,
						uses: input.uses,
						value: input.value,
					},
				],
				{ session }
			);
			if (!doc) {
				throw new Error("voucher insert failed");
			}
			const what = item ? `item ${cleanItemName(item.name)}` : `code "${code}"`;
			const off =
				input.kind === "percent" ? `${input.value}%` : dollars(input.value);
			const covers =
				itemIds.length > 0 ? `${itemIds.length} shop items` : "every shop item";
			await logStaffAction(
				actor,
				`created shop voucher "${input.name}" (${what}): ${off} off ${covers}, ${input.uses > 0 ? `${input.uses} uses, ` : ""}until ${expiresAt.toISOString()}`,
				{ session }
			);
			return doc._id;
		});
		return await rowOf(id);
	} catch (error) {
		if (isDuplicateKey(error)) {
			throw wrapError(
				error,
				409,
				"VOUCHER_EXISTS",
				item
					? "This item is a voucher already. End that voucher first."
					: "This code was used for a voucher before. Pick another one."
			);
		}
		throw error;
	}
}

/**
 * End a voucher now, for good. Purchases already paid with it stay as they
 * are. Repeating the request changes and logs nothing.
 */
export async function endVoucher(
	id: string,
	reason: string,
	actor: StaffActor
): Promise<AdminVoucher> {
	await withTransaction(async (session) => {
		const before = await VoucherModel.findOneAndUpdate(
			{ _id: id, endedAt: null },
			{ $set: { endedAt: new Date() } },
			{ session }
		).lean<VoucherRow>();
		if (!before) {
			return;
		}
		await logStaffAction(
			actor,
			`ended shop voucher "${before.name}"${before.code ? ` (code "${before.code}")` : ""}: ${reason}`,
			{ session }
		);
	});
	return rowOf(id);
}
