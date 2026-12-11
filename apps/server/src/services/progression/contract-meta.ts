// How a contract plays in game, for the admin console: its `GameContractMeta`
// (giver, stars, time limit, score goal, category, class rank, level gate).
// Legacy staff set these in MySQL; without an editor a side or class contract
// could not be made. Runs already started keep the category they were
// accepted with (`ContractRun.category`); the time limit of a running
// contract follows the meta, as in game.
import type { ContractMeta } from "@hype/contracts/contracts-hub";
import { DomainError } from "@hype/contracts/errors";
import { ContractModel, GameContractMetaModel, mongoose } from "@hype/db";
import { DEFAULT_CONTRACT_TIME_LIMIT_SECONDS } from "@hype/game-contract";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { categoryOf } from "../game/challenges-contracts/contract-info";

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
	const meta = await GameContractMetaModel.findOne({
		contractId: new mongoose.Types.ObjectId(contractId),
	}).lean();
	const category = categoryOf(meta?.category);
	return {
		author: meta?.author ?? "",
		category,
		level: meta?.level ?? 1,
		minLevel: meta?.minLevel ?? 0,
		scoreGoal: meta?.scoreGoal ?? 0,
		tier:
			category === "class"
				? ((meta?.tier ?? null) as ContractMeta["tier"])
				: null,
		timeLimitSeconds:
			meta && meta.timeLimitSeconds > 0
				? meta.timeLimitSeconds
				: DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
	};
}

const describeMeta = (m: ContractMeta) =>
	`${m.category}${m.tier ? ` ${m.tier}` : ""}, level ${m.level}, min level ${m.minLevel}, ${m.timeLimitSeconds} s, score goal ${m.scoreGoal}, giver "${m.author}"`;

export async function updateContractMeta(
	contractId: string,
	next: ContractMeta,
	actor: StaffActor,
	reason: string
): Promise<ContractMeta> {
	const label = await contractLabel(contractId);
	const before = await contractMeta(contractId);
	await GameContractMetaModel.updateOne(
		{ contractId: new mongoose.Types.ObjectId(contractId) },
		{ $set: { ...next } },
		{ upsert: true }
	);
	await logStaffAction(
		actor,
		`changed contract ${label}: ${describeMeta(before)} to ${describeMeta(next)} (${reason})`
	);
	return await contractMeta(contractId);
}
