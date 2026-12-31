// How a contract plays in game, for the admin console: its `GameContractMeta`
// (giver, stars, time limit, score goal, category, class rank, level gate).
// Legacy staff set these in MySQL; without an editor a side or class contract
// could not be made. Runs already started keep the category they were
// accepted with (`ContractRun.category`); the time limit of a running
// contract follows the meta, as in game. A ranked contract without its own time
// limit has the one of its rank: the form shows that, and a save that leaves it
// alone does not make it the contract's own.
import type { ContractMeta } from "@hype/contracts/contracts-hub-staff";
import { DomainError } from "@hype/contracts/errors";
import { ContractModel, GameContractMetaModel, mongoose } from "@hype/db";
import { DEFAULT_CONTRACT_TIME_LIMIT_SECONDS } from "@hype/game-contract";

import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	entryFeeOf,
	entryFeeText,
} from "../game/challenges-contracts/contract-entry-fee";
import {
	categoryOf,
	contractInfos,
} from "../game/challenges-contracts/contract-info";

async function contractLabel(contractId: string): Promise<string> {
	const contract = await ContractModel.findById(contractId, { name: 1 }).lean<{
		name?: string;
	}>();
	if (!contract) {
		throw new DomainError(404, "NOT_FOUND", "Contract not found");
	}
	return `"${contract.name ?? ""}" (${contractId})`;
}

export async function contractMeta(contractId: string): Promise<ContractMeta> {
	await contractLabel(contractId);
	const id = new mongoose.Types.ObjectId(contractId);
	const [meta, infos] = await Promise.all([
		GameContractMetaModel.findOne({ contractId: id }).lean(),
		contractInfos([id]),
	]);
	const category = categoryOf(meta?.category);
	return {
		author: meta?.author ?? "",
		category,
		entryFee: entryFeeOf(meta?.entryFee) ?? null,
		level: meta?.level ?? 1,
		minLevel: meta?.minLevel ?? 0,
		scoreGoal: meta?.scoreGoal ?? 0,
		tier:
			category === "class"
				? ((meta?.tier ?? null) as ContractMeta["tier"])
				: null,
		// The one in force: its own, else its rank's, else the default.
		timeLimitSeconds:
			infos.get(String(id))?.timeLimit ?? DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
	};
}

const describeMeta = (m: ContractMeta) =>
	`${m.category}${m.tier ? ` ${m.tier}` : ""}, level ${m.level}, min level ${m.minLevel}, ${m.timeLimitSeconds} s, score goal ${m.scoreGoal}, giver "${m.author}", entry fee ${m.entryFee ? entryFeeText(m.entryFee) : "none"}`;

/** Does this save leave a ranked contract on the time limit of its rank? */
async function followsRank(
	contractId: string,
	before: ContractMeta,
	next: ContractMeta
): Promise<boolean> {
	if (next.tier === null || next.timeLimitSeconds !== before.timeLimitSeconds) {
		return false;
	}
	const own = await GameContractMetaModel.exists({
		contractId: new mongoose.Types.ObjectId(contractId),
		timeLimitSeconds: { $gt: 0 },
	});
	return own === null;
}

export async function updateContractMeta(
	contractId: string,
	next: ContractMeta,
	actor: StaffActor,
	reason: string
): Promise<ContractMeta> {
	const label = await contractLabel(contractId);
	const before = await contractMeta(contractId);
	const ranked = await followsRank(contractId, before, next);
	await GameContractMetaModel.updateOne(
		{ contractId: new mongoose.Types.ObjectId(contractId) },
		{ $set: { ...next, ...(ranked ? { timeLimitSeconds: 0 } : {}) } },
		{ upsert: true }
	);
	const after = await contractMeta(contractId);
	await logStaffAction(
		actor,
		`changed contract ${label}: ${describeMeta(before)} to ${describeMeta(after)} (${reason})`
	);
	return after;
}
