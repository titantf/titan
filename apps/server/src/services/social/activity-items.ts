// The items a bridged activity is about, for its feed post (#840; what a post
// shows of them is in ./post-items.ts). Three events hold items:
// - casino.lottery.contribution: the copies that contribution put in the pool
// - casino.lottery.drawn with a winner: the pool the winner took
// - casino.giveaway.created: the giveaway's prizes
// Each is read from the rows the casino keeps for the round (LotteryItem,
// GiveawayItem), which outlive the round, and the held copies they point at
// (BankItem keeps the item and serial after the copy moves on). A mystery box
// is left out: what is in it is a secret.
import {
	BankItemModel,
	GiveawayItemModel,
	LotteryItemModel,
	mongoose,
} from "@hype/db";

import { isObjectIdString } from "./ids";
import {
	POST_ITEMS_SHOWN,
	type PostItemRef,
	type PostItemsPayload,
} from "./post-items";

type ObjectIdT = mongoose.Types.ObjectId;

interface ActivityRef {
	_id: ObjectIdT;
	actorId?: ObjectIdT | null;
	createdAt: Date;
	refId?: string | null;
	type: string;
}

interface PoolRow {
	bankItemId: ObjectIdT;
	createdAt?: Date | null;
	price?: number | null;
}

/** The priciest rows of an event, and how many it has. */
interface Picked {
	rows: PoolRow[];
	total: number;
}

/** A contribution's rows are written just before its activity. */
const CONTRIBUTION_WINDOW_MS = 60_000;
const ROW_FIELDS = "bankItemId createdAt price";

/**
 * The rows of one contribution: every row of it was written with the same
 * time, so they are the newest time's rows (an earlier contribution in the
 * same window is left out).
 */
export function latestBatch<T extends { createdAt?: Date | null }>(
	rows: readonly T[]
): T[] {
	const time = (row: T) => row.createdAt?.getTime() ?? 0;
	const newest = Math.max(0, ...rows.map(time));
	return newest > 0 ? rows.filter((row) => time(row) === newest) : [];
}

async function contribution(
	lotteryId: ObjectIdT,
	userId: ObjectIdT,
	at: Date
): Promise<Picked> {
	const rows = await LotteryItemModel.find({
		createdAt: {
			$gte: new Date(at.getTime() - CONTRIBUTION_WINDOW_MS),
			$lte: at,
		},
		lotteryId,
		source: "contribution",
		userId,
	})
		.select(ROW_FIELDS)
		.sort({ price: -1 })
		.lean<PoolRow[]>();
	const batch = latestBatch(rows);
	return { rows: batch.slice(0, POST_ITEMS_SHOWN), total: batch.length };
}

async function lotteryPool(lotteryId: ObjectIdT): Promise<Picked> {
	const [rows, total] = await Promise.all([
		LotteryItemModel.find({ lotteryId })
			.select(ROW_FIELDS)
			.sort({ price: -1 })
			.limit(POST_ITEMS_SHOWN)
			.lean<PoolRow[]>(),
		LotteryItemModel.countDocuments({ lotteryId }),
	]);
	return { rows, total };
}

async function giveawayPrizes(giveawayId: ObjectIdT): Promise<Picked> {
	const [rows, total] = await Promise.all([
		GiveawayItemModel.find({ giveawayId })
			.select(ROW_FIELDS)
			.sort({ price: -1 })
			.limit(POST_ITEMS_SHOWN)
			.lean<PoolRow[]>(),
		GiveawayItemModel.countDocuments({ giveawayId }),
	]);
	return { rows, total };
}

/** The rows an activity is about, or null for one without items. */
function rowsOf(activity: ActivityRef): Promise<Picked> | null {
	const { actorId, createdAt, refId, type } = activity;
	if (!(refId && isObjectIdString(refId))) {
		return null;
	}
	const id = new mongoose.Types.ObjectId(refId);
	switch (type) {
		case "casino.lottery.contribution":
			return actorId ? contribution(id, actorId, createdAt) : null;
		case "casino.lottery.drawn":
			// No winner: the pool rolled over to the next lottery, nobody took it.
			return actorId ? lotteryPool(id) : null;
		case "casino.giveaway.created":
			return giveawayPrizes(id);
		default:
			return null;
	}
}

/** What a held row carries of its copy. */
interface HeldCopy {
	itemId: unknown;
	serial?: number | null;
	wrap?: unknown;
}

/**
 * What a post stores of a held copy. A present is stored by its serial alone,
 * and not at all without one: the post must not say what is in it.
 */
export function itemRefOf(held: HeldCopy): PostItemRef | null {
	const serial = held.serial ? { serial: held.serial } : null;
	return held.wrap ? serial : { itemId: String(held.itemId), ...serial };
}

/**
 * The items of the activities that hold any, by activity id. An activity whose
 * rows are gone gets none, and its post keeps the count.
 */
export async function loadActivityItems(
	activities: readonly ActivityRef[]
): Promise<Map<string, PostItemsPayload>> {
	const picked = await Promise.all(
		activities.map(async (activity) => ({
			found: await rowsOf(activity),
			id: String(activity._id),
		}))
	);
	const bankIds = picked.flatMap(({ found }) =>
		(found?.rows ?? []).map((row) => row.bankItemId)
	);
	const out = new Map<string, PostItemsPayload>();
	if (bankIds.length === 0) {
		return out;
	}
	const held = await BankItemModel.find({ _id: { $in: bankIds } })
		.select("itemId serial wrap")
		.lean();
	const refs = new Map(held.map((row) => [String(row._id), itemRefOf(row)]));
	for (const { found, id } of picked) {
		const itemRefs = (found?.rows ?? []).flatMap(
			(row) => refs.get(String(row.bankItemId)) ?? []
		);
		if (found && itemRefs.length > 0) {
			out.set(id, { itemRefs, itemTotal: found.total });
		}
	}
	return out;
}
