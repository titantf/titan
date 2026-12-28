// Contract templates for the admin console: the task templates a contract run
// copies on acceptance (`ContractTask` rows with no `runId`, legacy `job_task`)
// and its rewards (`GameContractReward`, legacy `job_reward`). Legacy staff
// edited both in MySQL; without them `restockContracts` never offers a
// contract (legacy dailyjobs.php skips contracts without tasks).
import { createHash } from "node:crypto";
import { DomainError } from "@hype/contracts/errors";
import { gamemodesWithoutServer } from "@hype/contracts/game-modes";
import {
	ContractModel,
	ContractTaskModel,
	GameContractRewardModel,
	LawModuleModel,
	type mongoose,
	STAFF_CONTRACT_FILTER,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { type LawFilter, parseLegacyLawParameters } from "@hype/game-contract";
import { z } from "zod";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { PAUSED_GAMEMODE } from "../game/challenges-contracts/game-fit";
import { assertNoGemPrices } from "../inventory/staff-items/gem-reward-guard";

/** Most tasks / reward lines a contract may have (legacy ConTracker shows 4 tasks). */
export const CONTRACT_MAX_TASKS = 10;
export const CONTRACT_MAX_REWARDS = 20;

const lawText = (max: number) => z.string().trim().max(max).default("");

export const contractTaskInput = z.object({
	description: z.string().trim().min(1).max(200),
	/** Legacy `law_gamemode` (comma list), "" = any. */
	gamemode: lawText(200),
	goal: z.number().int().min(1).max(1_000_000_000),
	lawModuleId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid LAW module id"),
	/** Legacy `law_map` (comma list of map prefixes), "" = any. */
	map: lawText(500),
	/** Legacy `law_parameters` (`weapon=…,class=…`), "" = none. */
	parameters: lawText(1000),
});
export type ContractTaskInput = z.infer<typeof contractTaskInput>;

export const contractTasksInput = z.object({
	tasks: z.array(contractTaskInput).max(CONTRACT_MAX_TASKS),
	/** `tasksVersion` the form was opened with: other saved tasks are refused. */
	version: z.string().max(64).optional(),
});

export const contractRewardsInput = z.object({
	rewards: z
		.array(
			z.object({
				itemId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid item id"),
				// Up to a million: XP rewards of the top contract ranks are counted in
				// hundreds of thousands (credits and XP display items pay `quantity`).
				quantity: z.number().int().min(1).max(1_000_000),
			})
		)
		.max(CONTRACT_MAX_REWARDS),
});
export type ContractRewardsInput = z.infer<typeof contractRewardsInput>;

export interface ContractTaskTemplateDto {
	description: string;
	filter: LawFilter | null;
	gamemode: string;
	goal: number;
	id: string;
	lawModuleId: string | null;
	map: string;
	parameters: string;
}

export interface ContractRewardDto {
	id: string;
	itemId: string;
	name: string;
	quantity: number;
}

export interface ContractTemplatesDto {
	rewards: ContractRewardDto[];
	tasks: ContractTaskTemplateDto[];
	/** Changes with every save of the tasks; sent back with the next one. */
	tasksVersion: string;
}

/**
 * The contract's audit label (`"<name>" (<id>)`); 404 when it does not exist
 * or is a player contract (its tasks and reward are paid from escrow and
 * never edited here).
 */
async function requireContract(contractId: string): Promise<string> {
	const contract = await ContractModel.findOne(
		{ _id: contractId, ...STAFF_CONTRACT_FILTER },
		{ name: 1 }
	).lean<{
		name?: string;
	}>();
	if (!contract) {
		throw new DomainError(404, "CONTRACT_NOT_FOUND", "Contract not found");
	}
	return `"${contract.name || "unnamed"}" (${contractId})`;
}

/** Audit detail lines are capped so one entry stays readable. */
const AUDIT_LINES = 20;
const auditList = (lines: string[]) =>
	lines.length === 0
		? ""
		: ` [${lines.slice(0, AUDIT_LINES).join(", ")}${lines.length > AUDIT_LINES ? ", …" : ""}]`;

/** Task templates per contract (overview: a contract with 0 is never offered). */
export async function contractTaskCounts(
	contractIds: unknown[]
): Promise<Map<string, number>> {
	const rows = await ContractTaskModel.aggregate<{ _id: unknown; n: number }>([
		{ $match: { contractId: { $in: contractIds }, runId: null } },
		{ $group: { _id: "$contractId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** The task templates of a contract, in the order staff gave them. */
async function readTasks(
	contractId: string,
	session?: mongoose.ClientSession
): Promise<ContractTaskTemplateDto[]> {
	const rows = await ContractTaskModel.find(
		{ contractId, runId: null },
		null,
		session ? { session } : {}
	)
		.sort({ _id: 1 })
		.lean();
	return rows.map((t) => {
		const data = (t.data ?? {}) as Record<string, unknown>;
		return {
			description: t.description ?? "",
			filter: (t.filter as LawFilter | undefined) ?? null,
			gamemode: str(data.gamemode),
			goal: t.goal ?? 0,
			id: String(t._id),
			lawModuleId: t.lawModuleId ? String(t.lawModuleId) : null,
			map: str(data.map),
			parameters: str(data.parameters),
		};
	});
}

const versionOf = (tasks: ContractTaskTemplateDto[]) =>
	createHash("sha256").update(JSON.stringify(tasks)).digest("hex");

export async function contractTemplates(
	contractId: string
): Promise<ContractTemplatesDto> {
	await requireContract(contractId);
	const [tasks, rewards] = await Promise.all([
		readTasks(contractId),
		GameContractRewardModel.find({ contractId }).sort({ _id: 1 }).lean(),
	]);
	const items = await StoreItemModel.find(
		{ _id: { $in: rewards.map((r) => r.itemId) } },
		{ name: 1 }
	).lean();
	const names = new Map(items.map((i) => [String(i._id), i.name ?? ""]));
	return {
		rewards: rewards.map((r) => ({
			id: String(r._id),
			itemId: String(r.itemId),
			name: names.get(String(r.itemId)) ?? "",
			quantity: r.quantity ?? 1,
		})),
		tasks,
		tasksVersion: versionOf(tasks),
	};
}

function parseLaw(
	task: ContractTaskInput
): { filter: LawFilter; unknown: string[] } | null {
	try {
		return parseLegacyLawParameters(task.parameters, task.map, task.gamemode);
	} catch {
		return null;
	}
}

/** Parses a task's legacy LAW columns into the normalised filter (unknown tokens are refused). */
export function taskFilter(task: ContractTaskInput): LawFilter {
	const parsed = parseLaw(task);
	if (!parsed) {
		throw new DomainError(
			400,
			"INVALID_LAW_PARAMETERS",
			`Task "${task.description}": the LAW parameters are invalid.`
		);
	}
	if (parsed.unknown.length > 0) {
		throw new DomainError(
			400,
			"INVALID_LAW_PARAMETERS",
			`Task "${task.description}": unknown LAW parameter(s) ${parsed.unknown.join(", ")}.`,
			{ unknown: parsed.unknown }
		);
	}
	return parsed.filter;
}

/** A task's rule as staff save it: its modes must be ones that servers run (#2910). */
function playedFilter(task: ContractTaskInput): LawFilter {
	const filter = taskFilter(task);
	const unknown = gamemodesWithoutServer(filter.gamemodes?.any).filter(
		(mode) => mode !== PAUSED_GAMEMODE
	);
	if (unknown.length > 0) {
		throw new DomainError(
			400,
			"UNKNOWN_GAMEMODE",
			`Task "${task.description}": no server runs the mode ${unknown.join(", ")}.`,
			{ unknown }
		);
	}
	return filter;
}

/**
 * Throws 409 TASKS_CHANGED when the saved tasks are not those of `version`.
 * It writes the contract first: of two saves at once the second waits for the
 * first (a write conflict is retried) and then finds its tasks (#4264).
 */
async function assertTasksVersion(
	contractId: string,
	version: string,
	session: mongoose.ClientSession
): Promise<void> {
	await ContractModel.updateOne(
		{ _id: contractId },
		{ $inc: { __v: 1 } },
		{ session }
	);
	if (versionOf(await readTasks(contractId, session)) !== version) {
		throw new DomainError(
			409,
			"TASKS_CHANGED",
			"The tasks were saved again after you opened them. Your changes were not saved."
		);
	}
}

/**
 * Replaces the contract's task templates. Runs already accepted keep their own
 * copies (rows with a `runId`), so editing never changes a run in progress.
 * With `version`, only when the tasks are still those of that version.
 */
export async function replaceContractTasks(
	contractId: string,
	tasks: ContractTaskInput[],
	actor?: StaffActor,
	version?: string
): Promise<ContractTemplatesDto> {
	const label = await requireContract(contractId);
	const filters = tasks.map(playedFilter);
	const moduleIds = [...new Set(tasks.map((t) => t.lawModuleId))];
	const found = await LawModuleModel.countDocuments({
		_id: { $in: moduleIds },
	});
	if (found !== moduleIds.length) {
		throw new DomainError(400, "UNKNOWN_LAW_MODULE", "Unknown LAW module");
	}
	await withTransaction(async (session) => {
		if (version !== undefined) {
			await assertTasksVersion(contractId, version, session);
		}
		const removed = await ContractTaskModel.deleteMany(
			{ contractId, runId: null },
			{ session }
		);
		if (tasks.length > 0) {
			await ContractTaskModel.insertMany(
				tasks.map((t, i) => ({
					contractId,
					data: { gamemode: t.gamemode, map: t.map, parameters: t.parameters },
					description: t.description,
					filter: filters[i],
					goal: t.goal,
					lawModuleId: t.lawModuleId,
					progress: 0,
				})),
				{ session }
			);
		}
		if (actor) {
			await logStaffAction(
				actor,
				`replaced the tasks of contract ${label}: ${removed.deletedCount} → ${tasks.length} tasks${auditList(tasks.map((t) => `${t.description.slice(0, 60)} ×${t.goal}`))}`,
				{ session }
			);
		}
	});
	return await contractTemplates(contractId);
}

/** Replaces the contract's rewards (granted when a run is completed). */
export async function replaceContractRewards(
	contractId: string,
	rewards: ContractRewardsInput["rewards"],
	actor?: StaffActor
): Promise<ContractTemplatesDto> {
	const label = await requireContract(contractId);
	const itemIds = [...new Set(rewards.map((r) => r.itemId))];
	const items = await StoreItemModel.find(
		{ _id: { $in: itemIds } },
		{ name: 1 }
	).lean<{ _id: unknown; name?: string }[]>();
	if (items.length !== itemIds.length) {
		throw new DomainError(400, "UNKNOWN_ITEM", "Unknown item in rewards");
	}
	const names = new Map(items.map((i) => [String(i._id), i.name || "?"]));
	await withTransaction(async (session) => {
		await assertNoGemPrices(itemIds, session);
		const removed = await GameContractRewardModel.deleteMany(
			{ contractId },
			{ session }
		);
		if (rewards.length > 0) {
			await GameContractRewardModel.insertMany(
				rewards.map((r) => ({ contractId, ...r })),
				{ session }
			);
		}
		if (actor) {
			// Rewards are granted to every player completing the contract: the
			// entry names each item and quantity (gift cards, Titan+ passes …).
			await logStaffAction(
				actor,
				`replaced the rewards of contract ${label}: ${removed.deletedCount} → ${rewards.length} reward lines${auditList(rewards.map((r) => `${names.get(r.itemId)} (${r.itemId}) ×${r.quantity}`))}`,
				{ session }
			);
		}
	});
	return await contractTemplates(contractId);
}
