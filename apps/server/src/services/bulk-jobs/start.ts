// Starting a bulk job. One press is one job: the same `key` again answers the
// job it made, and while a job of a kind runs, another press answers that
// one. Both are unique indexes of `bulk_jobs`, so it also holds for two
// presses at the very same moment.
import {
	BULK_REEL_MAX,
	type BulkJobStart,
	type BulkKind,
	type CardsJobRequest,
	type ChestJobRequest,
	type ChestJobStart,
	type ContractsJobRequest,
	type EggsJobRequest,
	type EggsJobStart,
	type FeedPetsJobRequest,
	type SellPetsJobRequest,
	type TakeOutJobRequest,
} from "@hype/contracts/bulk-jobs";
import type { CollectionJobRequest } from "@hype/contracts/collection-auto-slot";
import { BulkJobModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { nextChestIds } from "../inventory/chest-list";
import { cardSeries } from "../inventory/chests";
import { InventoryError } from "../inventory/errors";
import type { Owner } from "../inventory/items";
import { nextEggIds } from "../inventory/pets/stock";
import { setsLeft } from "./cards";
import { newClaim } from "./claims";
import { workJob } from "./engine";
import type { BulkJobRow, BulkPick, BulkResult, ObjectId } from "./types";
import { toBulkJob } from "./views";
import { wakeWorker } from "./wake";

/** A clash of keys means another press won; look again that often. */
const START_ROUNDS = 3;

/** What a press asks for, read from what the player owns. */
interface Plan {
	label?: string;
	pick: BulkPick;
	/** Opened inside this request, for the reel. */
	reel?: boolean;
	total: number;
}

interface Press {
	key: string;
	kind: BulkKind;
	userId: ObjectId;
}

const objectId = (id: unknown) => new mongoose.Types.ObjectId(String(id));
const uniqueIds = (ids: readonly string[]) => [...new Set(ids)].map(objectId);

/** The job this press already made, else the running one of its kind. */
async function jobOf({ key, kind, userId }: Press): Promise<BulkJobRow | null> {
	return (
		(await BulkJobModel.findOne({ key, userId }).lean<BulkJobRow>()) ??
		(await BulkJobModel.findOne({
			kind,
			status: "running",
			userId,
		}).lean<BulkJobRow>())
	);
}

async function createJob(press: Press, plan: Plan): Promise<BulkJobRow | null> {
	try {
		const created = await BulkJobModel.create({
			...press,
			...plan,
			// Held from the start: no worker may take it from this request.
			...(plan.reel ? newClaim() : {}),
		});
		return created.toObject() as unknown as BulkJobRow;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return null;
		}
		throw error;
	}
}

async function startJob(
	press: Press,
	planOf: () => Promise<Plan>
): Promise<{ job: BulkJobRow; started: boolean }> {
	for (let round = 0; round < START_ROUNDS; round += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: looks again only after another press won
		const known = await jobOf(press);
		if (known) {
			return { job: known, started: false };
		}
		const job = await createJob(press, await planOf());
		if (job) {
			return { job, started: true };
		}
	}
	throw new InventoryError(
		409,
		"BULK_JOB_BUSY",
		"This is already being started. Try again in a moment."
	);
}

/** A job over what the player chose; the worker checks each of them. */
async function startChosen(
	press: Press,
	pick: BulkPick & { ids: ObjectId[] }
): Promise<BulkJobStart> {
	const { job, started } = await startJob(press, () =>
		Promise.resolve({ pick, total: pick.ids.length })
	);
	return { job: toBulkJob(job), started };
}

/** Chests or eggs: the chosen ones, or the next `count` that `next` finds. */
async function openingPlan(
	pick: ChestJobRequest["pick"],
	next: (count: number, itemId?: string) => Promise<string[]>,
	none: InventoryError
): Promise<Plan> {
	if ("ids" in pick) {
		const ids = uniqueIds(pick.ids);
		return {
			pick: { ids },
			reel: ids.length <= BULK_REEL_MAX,
			total: ids.length,
		};
	}
	const { count, itemId } = pick;
	const total = (await next(count, itemId)).length;
	if (total === 0) {
		throw none;
	}
	return {
		pick: itemId ? { itemId: objectId(itemId) } : {},
		reel: total <= BULK_REEL_MAX,
		total,
	};
}

/**
 * Works off a small job while the request waits. When a group failed the job
 * is still running and the worker goes on with it, so there are no results yet.
 */
async function openNow(
	claim: BulkJobRow
): Promise<{ job: BulkJobRow; results: BulkResult[] | null }> {
	const results: BulkResult[] = [];
	await workJob(claim, { onResults: (opened) => results.push(...opened) });
	const job =
		(await BulkJobModel.findById(claim._id).lean<BulkJobRow>()) ?? claim;
	const finished = job.status !== "running";
	if (!finished) {
		await wakeWorker();
	}
	return { job, results: finished ? results : null };
}

/** One press on "open N"; a small one answers with what came out. */
async function startOpening<T extends BulkResult>(
	press: Press,
	planOf: () => Promise<Plan>
): Promise<BulkJobStart & { results: T[] | null }> {
	const { job, started } = await startJob(press, planOf);
	const opened =
		started && job.reel ? await openNow(job) : { job, results: null };
	return {
		job: toBulkJob(opened.job),
		// The handler of the press's own kind made them.
		results: opened.results as T[] | null,
		started,
	};
}

/** `POST /api/inventory/chests/jobs`. */
export const startChestJob = (
	owner: Owner,
	{ key, pick }: ChestJobRequest
): Promise<ChestJobStart> =>
	startOpening({ key, kind: "chests", userId: objectId(owner.userId) }, () =>
		openingPlan(
			pick,
			(count, itemId) => nextChestIds(owner.userId, count, 0, itemId),
			new InventoryError(400, "NO_CHESTS", "You do not have any chests.")
		)
	);

/** `POST /api/pets/hatch/jobs`. */
export const startEggsJob = (
	owner: Owner,
	{ key, pick }: EggsJobRequest
): Promise<EggsJobStart> =>
	startOpening({ key, kind: "eggs", userId: objectId(owner.userId) }, () =>
		openingPlan(
			pick,
			(count, itemId) => nextEggIds(owner.userId, count, itemId),
			new InventoryError(400, "NO_EGGS", "You do not have any pet eggs.")
		)
	);

/** `POST /api/inventory/cards/jobs`. */
export async function startCardsJob(
	owner: Owner,
	{ count, key, series }: CardsJobRequest
): Promise<BulkJobStart> {
	const press: Press = { key, kind: "cards", userId: objectId(owner.userId) };
	const { job, started } = await startJob(press, async () => {
		const { title } = cardSeries(series);
		const possible = await setsLeft(owner, series);
		if (possible === 0) {
			throw new InventoryError(
				400,
				"INCOMPLETE_SET",
				"You do not have every card of this set."
			);
		}
		return {
			label: title,
			pick: { series },
			total: Math.min(count ?? possible, possible),
		};
	});
	return { job: toBulkJob(job), started };
}

/**
 * `POST /api/inventory/collection/auto-slot/jobs`: the confirmed copies, one
 * per item. The worker checks each of them (./collection.ts).
 */
export function startCollectionJob(
	owner: Owner,
	{ copies, key, rules }: CollectionJobRequest
): Promise<BulkJobStart> {
	// The book takes one of each item.
	const chosen = [
		...new Map(copies.map(({ id, itemId }) => [itemId, id])).entries(),
	];
	return startChosen(
		{ key, kind: "collection", userId: objectId(owner.userId) },
		{
			ids: chosen.map(([, id]) => objectId(id)),
			itemIds: chosen.map(([itemId]) => objectId(itemId)),
			rules,
		}
	);
}

/** `POST /api/inventory/collection/take-out/jobs`. */
export const startTakeOutJob = (
	owner: Owner,
	{ ids, key }: TakeOutJobRequest
): Promise<BulkJobStart> =>
	startChosen(
		{ key, kind: "takeout", userId: objectId(owner.userId) },
		{ ids: uniqueIds(ids) }
	);

/** `POST /api/pets/mine/feed-jobs`. */
export const startFeedPetsJob = (
	owner: Owner,
	{ ids, key }: FeedPetsJobRequest
): Promise<BulkJobStart> =>
	startChosen(
		{ key, kind: "feed", userId: objectId(owner.userId) },
		{ ids: uniqueIds(ids) }
	);

/** `POST /api/pets/mine/sell-jobs`: one price per pet, the last one sent. */
export function startSellPetsJob(
	owner: Owner,
	{ items, key }: SellPetsJobRequest
): Promise<BulkJobStart> {
	const chosen = [
		...new Map(items.map(({ id, priceCents }) => [id, priceCents])),
	];
	return startChosen(
		{ key, kind: "sell", userId: objectId(owner.userId) },
		{
			ids: chosen.map(([id]) => objectId(id)),
			prices: chosen.map(([, priceCents]) => priceCents),
		}
	);
}

/** `POST /api/progression/hub/contracts/claim-jobs`. */
export const startContractsJob = (
	userId: string,
	{ ids, key }: ContractsJobRequest
): Promise<BulkJobStart> =>
	startChosen(
		{ key, kind: "contracts", userId: objectId(userId) },
		{ ids: uniqueIds(ids) }
	);
