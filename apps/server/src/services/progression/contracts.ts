// Work package: progression — contract (legacy "job") restocking.
//
// Legacy: dailyjobs.php (cron, ?new = only restock contracts with 0 offers).
// For each enabled contract with fewer than `maxQuantity` offers (or, in
// "new" mode, exactly 0 offers), every missing slot is restocked with
// probability `chance`% — only when the contract has at least one template
// task. Then expired offers (stockedAt + expire < now) and offers of disabled
// contracts are deleted, and runs of disabled contracts (plus their per-run
// tasks) are deleted. Finally every enabled game server gets a "New contracts
// have restocked!" broadcast. Event contracts (`Contract.event`, #365) are
// restocked only while their holiday is on; their offers run out after it.
// Jobs and side contracts take turns (./contract-rotation.ts, #853), and guild
// contracts (`Contract.origin` "guild") are never offered on the board.
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameServerModel,
	type mongoose,
	RconCommandModel,
	STAFF_CONTRACT_FILTER,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { activeHolidays } from "@hype/game-contract";

import {
	type PaidRun,
	returnEntryFee,
} from "../game/challenges-contracts/contract-entry-fee";
import { BROADCAST_JOB, expireStaleBroadcasts } from "../servers/game";
import { contractsOfTheDay } from "./contract-rotation";

export const RESTOCK_MESSAGES = [
	"sm_ga_chat {titanwhite}New contracts have restocked!",
	"sm_ga_center New contracts have restocked!",
] as const;

export interface RestockOptions {
	/** Only these contracts (default: every contract whose turn it is). */
	contractIds?: readonly mongoose.Types.ObjectId[];
	now?: Date;
	/** Legacy `?new`: only restock contracts that currently have no offers. */
	onlyEmpty?: boolean;
	/** Returns an integer in [1, 100] (legacy `rand(1, 100)`). Default: crypto RNG. */
	rollPercent?: () => number;
	/**
	 * Idempotency key of this run. Offers are unique per (contract, key, slot)
	 * so a retried run with the same key cannot double-stock.
	 */
	runKey?: string;
}

export interface RestockResult {
	expiredOffers: number;
	purgedRuns: number;
	purgedTasks: number;
	stocked: number;
}

const defaultRoll = () => randomInt(1, 101);

/**
 * `Contract.event` values restock may offer at `now`: none (all-year
 * contracts) plus every holiday of the legacy calendar that is on.
 */
export function restockableEvents(now: Date): (string | null)[] {
	const on = Object.entries(activeHolidays(now))
		.filter(([, active]) => active)
		.map(([holiday]) => holiday);
	return [null, "", ...on];
}

interface ContractStockInput {
	chance: number;
	expireSeconds: number;
	id: mongoose.Types.ObjectId;
	maxQuantity: number;
}

/**
 * An offer this close to its end no longer counts as stock. The daily run
 * comes seconds before yesterday's one-day offers end: counting those as
 * stock left the contract off the board every second day.
 */
const ENDING_SOON_MS = 5 * 60_000;

/** Restock one contract; returns the number of offers created. */
async function restockOne(
	contract: ContractStockInput,
	options: Required<Pick<RestockOptions, "now" | "rollPercent" | "runKey">> & {
		onlyEmpty: boolean;
	}
): Promise<number> {
	const lifetime = contract.expireSeconds * 1000;
	const endingSoon = Math.min(ENDING_SOON_MS, lifetime / 2);
	const existing = await ContractOfferModel.countDocuments({
		contractId: contract.id,
		expiresAt: { $gt: new Date(options.now.getTime() + endingSoon) },
	});
	const wanted = options.onlyEmpty
		? existing === 0
		: existing < contract.maxQuantity;
	if (!wanted) {
		return 0;
	}
	const hasTasks = await ContractTaskModel.exists({
		contractId: contract.id,
		runId: null,
	});
	if (!hasTasks) {
		return 0;
	}
	const docs: Record<string, unknown>[] = [];
	for (let slot = 0; slot < contract.maxQuantity - existing; slot += 1) {
		if (options.rollPercent() <= contract.chance) {
			docs.push({
				contractId: contract.id,
				expiresAt: new Date(options.now.getTime() + lifetime),
				restockKey: options.runKey,
				slot: existing + slot,
				stockedAt: options.now,
			});
		}
	}
	if (docs.length === 0) {
		return 0;
	}
	try {
		const inserted = await ContractOfferModel.insertMany(docs, {
			ordered: false,
		});
		return inserted.length;
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		return (error as { insertedDocs?: unknown[] }).insertedDocs?.length ?? 0;
	}
}

export async function restockContracts(
	options: RestockOptions = {}
): Promise<RestockResult> {
	const now = options.now ?? new Date();
	const stockOptions = {
		now,
		onlyEmpty: options.onlyEmpty ?? false,
		rollPercent: options.rollPercent ?? defaultRoll,
		runKey: options.runKey ?? `restock:${now.toISOString()}`,
	};
	let stocked = 0;
	// Player contracts keep their own offers (services/player-contracts/slots.ts).
	const found = await ContractModel.find({
		enabled: true,
		event: { $in: restockableEvents(now) },
		origin: { $ne: "guild" },
		...STAFF_CONTRACT_FILTER,
		...(options.contractIds ? { _id: { $in: options.contractIds } } : {}),
	}).lean();
	const contracts = options.contractIds
		? found
		: await contractsOfTheDay(found, now);
	for (const contract of contracts) {
		// biome-ignore lint/performance/noAwaitInLoops: small table; sequential keeps per-contract counts consistent
		stocked += await restockOne(
			{
				chance: contract.chance,
				expireSeconds: contract.expireSeconds,
				id: contract._id,
				maxQuantity: contract.maxQuantity,
			},
			stockOptions
		);
	}

	// Same order as legacy: restock first, then purge expired/disabled offers.
	const expiredOffers = await purgeOffers(now);
	const { purgedRuns, purgedTasks } = await purgeDisabledRuns();
	return { expiredOffers, purgedRuns, purgedTasks, stocked };
}

/**
 * Delete offers that expired or whose staff contract is disabled. A player
 * contract's offers expire with the contract (only at its own end).
 */
export async function purgeOffers(now = new Date()): Promise<number> {
	const disabled = await ContractModel.find(
		{ enabled: false, ...STAFF_CONTRACT_FILTER },
		{ _id: 1 }
	)
		.lean()
		.then((rows) => rows.map((r) => r._id));
	const result = await ContractOfferModel.deleteMany({
		$or: [{ expiresAt: { $lt: now } }, { contractId: { $in: disabled } }],
	});
	return result.deletedCount;
}

/**
 * Delete runs of disabled staff contracts and their per-run tasks
 * (atomically). Player contract runs are their payout history: never purged.
 * Nor are runs of an ended theme's or event's job (#1495) or of a campaign
 * pack out of play (#1627): players finish the one they hold and keep the
 * finished ones. An open run gets its entry fee back (#214). A finished run
 * stays with its tasks: one that was paid counts for medals, rankings and guild
 * contracts (#4606), one that was not waits for its claim (#5942).
 */
export async function purgeDisabledRuns(now = new Date()): Promise<{
	purgedRuns: number;
	purgedTasks: number;
}> {
	const disabled = await ContractModel.find(
		{
			enabled: false,
			origin: { $nin: ["campaign", "theme"] },
			...STAFF_CONTRACT_FILTER,
		},
		{ _id: 1 }
	)
		.lean()
		.then((rows) => rows.map((r) => r._id));
	if (disabled.length === 0) {
		return { purgedRuns: 0, purgedTasks: 0 };
	}
	return withTransaction(async (session) => {
		const runIds = await ContractRunModel.find(
			{
				contractId: { $in: disabled },
				status: { $nin: ["complete", "rewarded"] },
			},
			{ _id: 1 },
			{ session }
		)
			.lean()
			.then((rows) => rows.map((r) => r._id));
		if (runIds.length === 0) {
			return { purgedRuns: 0, purgedTasks: 0 };
		}
		const paid = await ContractRunModel.find(
			{
				_id: { $in: runIds },
				"entryFee.amount": { $gt: 0 },
				"entryFee.refundedAt": null,
				status: "active",
			},
			{ entryFee: 1, userId: 1 },
			{ session }
		).lean<PaidRun[]>();
		for (const run of paid) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
			await returnEntryFee(
				run,
				"The contract is no longer available.",
				now,
				session
			);
		}
		const tasks = await ContractTaskModel.deleteMany(
			{ runId: { $in: runIds } },
			{ session }
		);
		const runs = await ContractRunModel.deleteMany(
			{ _id: { $in: runIds } },
			{ session }
		);
		return { purgedRuns: runs.deletedCount, purgedTasks: tasks.deletedCount };
	});
}

/**
 * Queue the restock broadcast on every enabled game server (servers-package
 * RCON queue, typed models), after deleting broadcasts that were never
 * claimed in time (#826). Returns the number of queued commands.
 */
export async function broadcastRestock(now = new Date()): Promise<number> {
	await expireStaleBroadcasts(now);
	const servers = await GameServerModel.find(
		{ enabled: { $ne: false } },
		{ _id: 1 }
	).lean();
	const docs = servers.flatMap((server) =>
		RESTOCK_MESSAGES.map((command) => ({
			command,
			createdAt: now,
			issuerJob: BROADCAST_JOB,
			serverId: server._id,
		}))
	);
	if (docs.length === 0) {
		return 0;
	}
	await RconCommandModel.insertMany(docs, { ordered: false });
	return docs.length;
}
