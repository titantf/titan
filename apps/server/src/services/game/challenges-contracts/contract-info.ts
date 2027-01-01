// Contract definitions as the game and the hub read them: the progression
// `Contract` + its `GameContractMeta` (author, level, score goal, time limit,
// category, rank, level gate), task templates / run tasks, rewards, the open
// runs of a player and the run clock (deadline, grace end: the shared
// `contractClock`, so the game, the sweep and the site agree).
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import {
	type ClassTier,
	type RankRules,
	rankTimeLimitSeconds,
} from "@hype/contracts/contract-ranks";
import {
	type ContractCategory,
	contractClock,
} from "@hype/contracts/contract-time";
import { contractWords } from "@hype/contracts/law-words";
import {
	ContractRunModel,
	ContractTaskModel,
	GameContractRewardModel,
	type mongoose,
} from "@hype/db";
import {
	DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
	MAX_CONTRACT_TASKS,
	MAX_HELD_CONTRACTS,
	type RewardView,
} from "@hype/game-contract";

import type { Reader } from "../../../lib/read-ahead";
import { playerRewardViews } from "../../player-contracts/rewards";
import type { EventCtx } from "../core/registry";
import { entryFeeOf } from "./contract-entry-fee";
import {
	contractRewardRows,
	contractRows,
	type Ids,
	metaRows,
	type RowsOf,
} from "./contract-rows";
import { rankRules } from "./ranks";
import {
	type ItemLean,
	type ResolvedReward,
	type RewardRow,
	resolveRewardLists,
	resolveRewards,
} from "./rewards";

export type Id = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** Statuses of a run the player still holds. */
export const OPEN_STATUSES = ["active", "complete"] as const;

export type { ClassTier } from "@hype/contracts/contract-ranks";

export interface ContractInfo {
	/** Accept voice line (`Contract.acceptSound`, #328), else unset. */
	acceptSound?: string;
	author: string;
	/** The campaign pack it stands for (`Contract.campaignSetId`), else unset. */
	campaignSetId?: Id;
	category: ContractCategory;
	description: string;
	/** Taken once when a player takes it (#214); unset when it is free. */
	entryFee?: EntryFee;
	/** Only guilds can pick it (`Contract.origin` "guild"), else unset. */
	guildOnly?: true;
	id: Id;
	level: number;
	minLevel: number;
	name: string;
	/** A paid player contract (`Contract.kind` "player"): money from its escrow. */
	player: boolean;
	scoreGoal: number;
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

/** A player job is paid by its author and never costs an entry fee. */
function entryFeeField(
	kind: unknown,
	stored: unknown
): { entryFee?: EntryFee } {
	const entryFee = kind === "player" ? undefined : entryFeeOf(stored);
	return entryFee ? { entryFee } : {};
}

/** What the caller of `contractInfos` reads itself. */
interface InfoReads {
	contracts?: RowsOf<typeof contractRows>;
	metas?: RowsOf<typeof metaRows>;
	/** The rank ladder. */
	rules?: () => Promise<RankRules>;
}

/** Contract definitions + their game meta (defaults when no meta row). */
export async function contractInfos(
	ids: readonly Id[],
	session?: Session,
	enabledOnly = false,
	reads: InfoReads = {}
): Promise<Map<string, ContractInfo>> {
	if (ids.length === 0) {
		return new Map();
	}
	const [contracts, metas] = await Promise.all([
		reads.contracts?.(ids) ?? contractRows(ids, session, enabledOnly),
		reads.metas?.(ids) ?? metaRows(ids, session),
	]);
	const metaById = new Map(metas.map((m) => [String(m.contractId), m]));
	// A ranked contract without its own time limit gets its rank's default.
	const ranked = metas.some(
		(m) => m.category === "class" && m.tier && !(m.timeLimitSeconds > 0)
	);
	const rules = ranked ? await (reads.rules?.() ?? rankRules(session)) : null;
	const defaultLimit = (tier: unknown) =>
		rules && typeof tier === "string" && tier in rules
			? rankTimeLimitSeconds(rules[tier as ClassTier])
			: DEFAULT_CONTRACT_TIME_LIMIT_SECONDS;
	return new Map(
		contracts.map((c) => {
			const meta = metaById.get(String(c._id));
			const category = categoryOf(meta?.category);
			// Only a class contract has a rank.
			const rank = category === "class" ? (meta?.tier ?? null) : null;
			return [
				String(c._id),
				{
					...(c.acceptSound ? { acceptSound: c.acceptSound } : {}),
					author: meta?.author ?? "",
					...(c.campaignSetId ? { campaignSetId: c.campaignSetId } : {}),
					category,
					description: contractWords(c.description ?? ""),
					...entryFeeField(c.kind, meta?.entryFee),
					...(c.origin === "guild" ? { guildOnly: true as const } : {}),
					id: c._id,
					level: meta?.level ?? 1,
					minLevel: Math.max(0, Math.floor(meta?.minLevel ?? 0)),
					name: contractWords(c.name ?? ""),
					player: c.kind === "player",
					scoreGoal: Math.max(0, Math.floor(meta?.scoreGoal ?? 0)),
					tier: rank as ClassTier | null,
					timeLimit:
						meta && meta.timeLimitSeconds > 0
							? meta.timeLimitSeconds
							: defaultLimit(rank),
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

/** What the caller of `contractRewardLists` reads itself. */
export interface RewardReads {
	items?: Reader<ItemLean>;
	rows?: RowsOf<typeof contractRewardRows>;
}

/** `contractRewards` of many contracts by id, in two reads for all of them. */
export async function contractRewardLists(
	contractIds: readonly Id[],
	reads: RewardReads = {}
): Promise<Map<string, ResolvedReward[]>> {
	if (contractIds.length === 0) {
		return new Map();
	}
	const rows = await (reads.rows?.(contractIds) ??
		contractRewardRows(contractIds));
	const lists = new Map<string, RewardRow[]>();
	for (const row of rows) {
		const key = String(row.contractId);
		const list = lists.get(key) ?? [];
		list.push(row);
		lists.set(key, list);
	}
	return await resolveRewardLists(lists, reads.items);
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

/** The template tasks of these contracts, for `tasksBy`. */
export const templateRows = (contractIds: Ids) =>
	findTasks({ contractId: { $in: contractIds }, runId: null });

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
	const key =
		"runId" in filter && filter.runId !== null ? "runId" : "contractId";
	return tasksBy(key, await findTasks(filter, session));
}

/** Stored tasks in display order, by the run or the contract they are of. */
export function tasksBy(
	key: "contractId" | "runId",
	rows: readonly TaskRow[]
): Map<string, TaskRow[]> {
	const out = new Map<string, TaskRow[]>();
	for (const row of [...rows].sort(byDisplayOrder)) {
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

const HELD_FIELDS = {
	acceptedAt: 1,
	contractId: 1,
	lastProgressAt: 1,
	pinned: 1,
	score: 1,
	status: 1,
} as const;

/** The runs a player is on (not the finished ones), newest first. */
export async function activeRuns(userId: Id, session?: Session) {
	return await ContractRunModel.find(
		{ status: "active", userId },
		HELD_FIELDS,
		opt(session)
	)
		.sort({ acceptedAt: -1, _id: -1 })
		.lean();
}

/** Every run a player holds (active or finished, not claimed), newest first. */
export async function openRuns(userId: Id, session?: Session) {
	return await ContractRunModel.find(
		{
			acceptedAt: { $ne: null },
			status: { $in: [...OPEN_STATUSES] },
			userId,
		},
		HELD_FIELDS,
		opt(session)
	)
		.sort({ acceptedAt: -1, _id: -1 })
		.lean();
}

type OpenRun = Awaited<ReturnType<typeof openRuns>>[number];

export interface HeldRun {
	info: ContractInfo;
	run: OpenRun & { acceptedAt: Date };
}

/**
 * The runs the game shows and counts, oldest first (#1858): all active ones,
 * then the newest finished ones, `MAX_HELD_CONTRACTS` at most. The index of a
 * run here is its index in the `contracts` section, so the section and the
 * live progress of the counters both read this.
 */
export async function heldRuns(
	userId: Id,
	session?: Session
): Promise<HeldRun[]> {
	const runs = await openRuns(userId, session);
	const infos = await contractInfos(
		runs.map((r) => r.contractId),
		session
	);
	const known = runs.flatMap((run): HeldRun[] => {
		const info = infos.get(String(run.contractId));
		return info && run.acceptedAt
			? [{ info, run: { ...run, acceptedAt: run.acceptedAt } }]
			: [];
	});
	const active = known.filter(({ run }) => run.status === "active");
	const finished = known.filter(({ run }) => run.status !== "active");
	const shown = new Set([...active, ...finished].slice(0, MAX_HELD_CONTRACTS));
	return known.filter((held) => shown.has(held)).reverse();
}

/**
 * Side runs of the player that expired before points made in time arrived
 * (#2968). One whose entry fee went back stays closed.
 */
export async function lateSideRuns(
	userId: Id,
	runIds: readonly string[],
	at: Date,
	session?: Session
): Promise<HeldRun[]> {
	if (runIds.length === 0) {
		return [];
	}
	const runs = await ContractRunModel.find(
		{
			_id: { $in: [...runIds] },
			acceptedAt: { $ne: null },
			category: "side",
			"entryFee.refundedAt": null,
			status: "expired",
			userId,
		},
		HELD_FIELDS,
		opt(session)
	).lean();
	const infos = await contractInfos(
		runs.map((r) => r.contractId),
		session
	);
	return runs.flatMap((run): HeldRun[] => {
		const info = infos.get(String(run.contractId));
		return info &&
			!info.player &&
			run.acceptedAt &&
			at <= runClock(run.acceptedAt, info).deadline
			? [{ info, run: { ...run, acceptedAt: run.acceptedAt } }]
			: [];
	});
}

/** The one a plugin that knows a single contract gets: newest active, else newest. */
export const singleRun = (held: readonly HeldRun[]): HeldRun | undefined =>
	held.findLast(({ run }) => run.status === "active") ?? held.at(-1);

/** The newest open run of a player (active or finished, not claimed). */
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
