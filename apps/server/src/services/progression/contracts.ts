// Work package: progression — contract (legacy "job") restocking.
//
// Legacy: dailyjobs.php (cron, ?new = only restock contracts with 0 offers).
// For each enabled contract with fewer than `maxQuantity` offers (or, in
// "new" mode, exactly 0 offers), every missing slot is restocked with
// probability `chance`% — only when the contract has at least one template
// task. Then expired offers (stockedAt + expire < now) and offers of disabled
// contracts are deleted, and runs of disabled contracts (plus their per-run
// tasks) are deleted. Finally all game servers get a "New contracts have
// restocked!" broadcast.
import type { mongoose } from "@hype/db";
import {
	ContractModel,
	ContractOfferModel,
	ContractRunModel,
	ContractTaskModel,
	GameServerModel,
	RconCommandModel,
	STAFF_CONTRACT_FILTER,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

export const RESTOCK_MESSAGES = [
	"sm_ga_chat {titanwhite}New contracts have restocked!",
	"sm_ga_center New contracts have restocked!",
] as const;

export interface RestockOptions {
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

interface ContractStockInput {
	chance: number;
	expireSeconds: number;
	id: mongoose.Types.ObjectId;
	maxQuantity: number;
}

/** Restock one contract; returns the number of offers created. */
async function restockOne(
	contract: ContractStockInput,
	options: Required<Pick<RestockOptions, "now" | "rollPercent" | "runKey">> & {
		onlyEmpty: boolean;
	}
): Promise<number> {
	const existing = await ContractOfferModel.countDocuments({
		contractId: contract.id,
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
				expiresAt: new Date(
					options.now.getTime() + contract.expireSeconds * 1000
				),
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
	const contracts = await ContractModel.find({
		enabled: true,
		...STAFF_CONTRACT_FILTER,
	}).lean();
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
 */
export async function purgeDisabledRuns(): Promise<{
	purgedRuns: number;
	purgedTasks: number;
}> {
	const disabled = await ContractModel.find(
		{ enabled: false, ...STAFF_CONTRACT_FILTER },
		{ _id: 1 }
	)
		.lean()
		.then((rows) => rows.map((r) => r._id));
	if (disabled.length === 0) {
		return { purgedRuns: 0, purgedTasks: 0 };
	}
	return withTransaction(async (session) => {
		const runIds = await ContractRunModel.find(
			{ contractId: { $in: disabled } },
			{ _id: 1 },
			{ session }
		)
			.lean()
			.then((rows) => rows.map((r) => r._id));
		if (runIds.length === 0) {
			return { purgedRuns: 0, purgedTasks: 0 };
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
 * Queue the restock broadcast on every game server (servers-package RCON queue,
 * typed models). Returns the number of queued commands.
 */
export async function broadcastRestock(now = new Date()): Promise<number> {
	const servers = await GameServerModel.find({}, { _id: 1 }).lean();
	const docs = servers.flatMap((server) =>
		RESTOCK_MESSAGES.map((command) => ({
			command,
			createdAt: now,
			issuerJob: "website_job",
			serverId: server._id,
		}))
	);
	if (docs.length === 0) {
		return 0;
	}
	await RconCommandModel.insertMany(docs, { ordered: false });
	return docs.length;
}
