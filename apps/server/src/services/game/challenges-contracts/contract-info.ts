// Contract definitions as the game and the hub read them: the progression
// `Contract` + its `GameContractMeta` (author, level, score goal, time limit,
// category, rank, level gate), task templates / run tasks, rewards, the open
// run of a player and the run clock (deadline, grace end: the shared
// `contractClock`, so the game, the sweep and the site agree).
import {
	type ClassTier,
	rankTimeLimitSeconds,
} from "@hype/contracts/contract-ranks";
import {
	type ContractCategory,
	contractClock,
} from "@hype/contracts/contract-time";
import { contractWords } from "@hype/contracts/law-words";
import {
	ContractModel,
	ContractRunModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	type mongoose,
} from "@hype/db";
import {
	DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
	MAX_CONTRACT_TASKS,
	type RewardView,
} from "@hype/game-contract";

import { playerRewardViews } from "../../player-contracts/rewards";
import type { EventCtx } from "../core/registry";
import { rankRules } from "./ranks";
import { type ResolvedReward, resolveRewards } from "./rewards";

export type Id = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** Statuses of a run the player still holds (one at a time). */
export const OPEN_STATUSES = ["active", "complete"] as const;

export type { ClassTier } from "@hype/contracts/contract-ranks";

export interface ContractInfo {
	/** Accept voice line (`Contract.acceptSound`, #328), else unset. */
	acceptSound?: string;
	author: string;
	category: ContractCategory;
	description: string;
	id: Id;
	level: number;
	minLevel: number;
	name: string;
	/** A paid player contract (`Contract.kind` "player"): money from its escrow. */
	player: boolean;
	scoreGoal: number;
	/** Season id of a season contract (`Contract.season`), else unset. */
	season?: string;
	tier: ClassTier | null;
	timeLimit: number;
}

export const opt = (session?: Session) => (session ? { session } : {});

const CATEGORIES = new Set<string>(["job", "side", "class"]);

/** A stored category (legacy rows have none: job). */
export const categoryOf = (value: unknown): ContractCategory =>
	typeof value === "string" && CATEGORIES.has(value)
		? (value as ContractCategory)
		: "job";

/** Contract definitions + their game meta (defaults when no meta row). */
export async function contractInfos(
	ids: readonly Id[],
	session?: Session,
	enabledOnly = false
): Promise<Map<string, ContractInfo>> {
	if (ids.length === 0) {
		return new Map();
	}
	const [contracts, metas] = await Promise.all([
		ContractModel.find(
			{ _id: { $in: ids }, ...(enabledOnly ? { enabled: true } : {}) },
			{ acceptSound: 1, description: 1, kind: 1, name: 1, season: 1 },
			opt(session)
		).lean(),
		GameContractMetaModel.find(
			{ contractId: { $in: ids } },
			{
				author: 1,
				category: 1,
				contractId: 1,
				level: 1,
				minLevel: 1,
				scoreGoal: 1,
				tier: 1,
				timeLimitSeconds: 1,
			},
			opt(session)
		).lean(),
	]);
	const metaById = new Map(metas.map((m) => [String(m.contractId), m]));
	// A ranked contract without its own time limit gets its rank's default.
	const ranked = metas.some(
		(m) => m.category === "class" && m.tier && !(m.timeLimitSeconds > 0)
	);
	const rules = ranked ? await rankRules(session) : null;
	const defaultLimit = (tier: unknown) =>
		rules && typeof tier === "string" && tier in rules
			? rankTimeLimitSeconds(rules[tier as ClassTier])
			: DEFAULT_CONTRACT_TIME_LIMIT_SECONDS;
	return new Map(
		contracts.map((c) => {
			const meta = metaById.get(String(c._id));
			const category = categoryOf(meta?.category);
			return [
				String(c._id),
				{
					...(c.acceptSound ? { acceptSound: c.acceptSound } : {}),
					author: meta?.author ?? "",
					category,
					description: c.description ?? "",
					id: c._id,
					level: meta?.level ?? 1,
					minLevel: Math.max(0, Math.floor(meta?.minLevel ?? 0)),
					name: contractWords(c.name ?? ""),
					player: c.kind === "player",
					scoreGoal: Math.max(0, Math.floor(meta?.scoreGoal ?? 0)),
					...(c.season ? { season: c.season } : {}),
					tier:
						category === "class"
							? ((meta?.tier as ClassTier | null | undefined) ?? null)
							: null,
					timeLimit:
						meta && meta.timeLimitSeconds > 0
							? meta.timeLimitSeconds
							: defaultLimit(category === "class" ? meta?.tier : null),
				},
			];
		})
	);
}

/** Reward rows of a staff contract, resolved (what turn-in grants). */
export async function contractRewards(
	contractId: Id,
	session?: Session
): Promise<ResolvedReward[]> {
	const rows = await GameContractRewardModel.find(
		{ contractId },
		{ itemId: 1, quantity: 1 },
		opt(session)
	).lean();
	return await resolveRewards(rows, session);
}

/**
 * Rewards as the ConTracker shows them. A player contract has no reward rows
 * (the kernel would mint them): its view is the per-completion credits paid
 * from the author's escrow.
 */
export async function rewardViewsOf(
	info: Pick<ContractInfo, "id" | "player">,
	session?: Session
): Promise<RewardView[]> {
	if (info.player) {
		return await playerRewardViews(info.id, session);
	}
	return (await contractRewards(info.id, session)).map((r) => r.view);
}

const TASK_FIELDS = {
	contractId: 1,
	data: 1,
	description: 1,
	filter: 1,
	goal: 1,
	lawModuleId: 1,
	progress: 1,
	runId: 1,
} as const;

export type TaskRow = Awaited<ReturnType<typeof findTasks>>[number];

async function findTasks(filter: Record<string, unknown>, session?: Session) {
	return await ContractTaskModel.find(filter, TASK_FIELDS, opt(session)).lean();
}

/**
 * The row with today's words in its goal line. Used after the sort, so the
 * order of a running contract's tasks never changes.
 */
const inWords = (row: TaskRow): TaskRow => ({
	...row,
	description: contractWords(row.description ?? ""),
});

const byDisplayOrder = (a: TaskRow, b: TaskRow) =>
	(a.description ?? "").localeCompare(b.description ?? "") ||
	String(a._id).localeCompare(String(b._id));

/** Tasks of a run (or the templates of a contract) in display order (≤ 10). */
export async function tasksOf(
	filter: { contractId: Id; runId: null } | { runId: Id },
	session?: Session
) {
	return (await findTasks(filter, session))
		.sort(byDisplayOrder)
		.slice(0, MAX_CONTRACT_TASKS)
		.map(inWords);
}

/** Tasks of several runs or contracts, grouped by `runId` / `contractId`. */
export async function tasksByOwner(
	filter: { runId: { $in: Id[] } } | { contractId: { $in: Id[] }; runId: null },
	session?: Session
): Promise<Map<string, TaskRow[]>> {
	const rows = (await findTasks(filter, session)).sort(byDisplayOrder);
	const key =
		"runId" in filter && filter.runId !== null ? "runId" : "contractId";
	const out = new Map<string, TaskRow[]>();
	for (const row of rows) {
		const id = String(row[key]);
		const list = out.get(id) ?? [];
		if (list.length < MAX_CONTRACT_TASKS) {
			list.push(inWords(row));
		}
		out.set(id, list);
	}
	return out;
}

/** The progress of the changed tasks of a run, in one round trip (#41). */
export async function saveTaskProgress(
	tasks: readonly TaskRow[],
	changed: ReadonlySet<number>,
	progress: readonly number[],
	session?: Session
) {
	const writes: { _id: Id; progress: number | undefined }[] = [];
	for (const i of changed) {
		const task = tasks[i];
		if (task) {
			writes.push({ _id: task._id, progress: progress[i] });
		}
	}
	if (writes.length > 0) {
		await ContractTaskModel.bulkWrite(
			writes.map((w) => ({
				updateOne: {
					filter: { _id: w._id },
					update: { $set: { progress: w.progress } },
				},
			})),
			{ ordered: true, ...opt(session) }
		);
	}
}

/** Deadline and grace end of a run accepted at `acceptedAt`. */
export function runClock(
	acceptedAt: Date,
	info: Pick<ContractInfo, "category" | "timeLimit">
) {
	const clock = contractClock({
		acceptedAt,
		category: info.category,
		timeLimitSeconds: info.timeLimit,
	});
	return {
		deadline: new Date(clock.deadlineMs),
		graceEndsAt:
			clock.graceEndsAtMs === null ? null : new Date(clock.graceEndsAtMs),
	};
}

/** The open run of a player (active or finished, not claimed). */
export async function openRun(userId: Id, session?: Session) {
	return await ContractRunModel.findOne(
		{ status: { $in: [...OPEN_STATUSES] }, userId },
		{ acceptedAt: 1, contractId: 1, score: 1, status: 1 },
		opt(session)
	)
		.sort({ acceptedAt: -1, _id: -1 })
		.lean();
}

/**
 * Ledger reference of a value change made by a handler: the game event in
 * game, the run itself for a website action (`ctx.ledgerRef`).
 */
export const ledgerRefOf = (ctx: EventCtx) =>
	ctx.ledgerRef ?? { id: ctx.gameEventId, type: "GameEvent" };
