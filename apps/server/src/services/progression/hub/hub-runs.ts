// The contracts of the hub (jobs, side and class contracts): the runs a
// player holds or recently finished, and the board (live offers) as offered
// or locked cards. Every time, fee and state comes from the same helpers the
// game handlers and the overdue sweep use (`runClock`, `dropFeeCents`).
import type { HubContract, HubTask } from "@hype/contracts/contracts-hub";
import type { mongoose } from "@hype/db";
import { CONTRACT_RUN_STATUSES, ContractRunModel } from "@hype/db";
import type { RewardView } from "@hype/game-contract";
import { contractHasFees, contractOverdueFeeCents } from "@hype/game-contract";

import { moduleCodes } from "../../game/challenges-contracts/caps";
import {
	contractsConfig,
	sideStartedToday,
} from "../../game/challenges-contracts/config";
import type {
	ContractInfo,
	TaskRow,
} from "../../game/challenges-contracts/contract-info";
import {
	contractInfos,
	contractRewards,
	runClock,
	tasksByOwner,
} from "../../game/challenges-contracts/contract-info";
import { liveOfferGroups } from "../../game/challenges-contracts/contract-offers";
import { dropFeeCents } from "../../game/challenges-contracts/contracts";
import { filterOf } from "../../game/challenges-contracts/law";
import {
	hubRewardsOf,
	isoOf,
	itemImages,
	moduleDescriptions,
	ruleOf,
} from "./hub-parts";

type Id = mongoose.Types.ObjectId;

/** Finished runs the hub keeps showing (newest first) next to the open one. */
export const RECENT_RUNS = 20;

interface Lookups {
	descriptions: Map<string, string>;
	images: Map<string, string>;
	modules: Map<string, string>;
	rewards: Map<string, RewardView[]>;
}

async function lookups(
	contractIds: readonly Id[],
	tasks: readonly TaskRow[]
): Promise<Lookups> {
	const unique = [...new Map(contractIds.map((id) => [String(id), id]))];
	const [rewardList, modules] = await Promise.all([
		Promise.all(unique.map(([, id]) => contractRewards(id))),
		moduleCodes(tasks.map((t) => t.lawModuleId)),
	]);
	const rewards = new Map(
		unique.map(([key], i) => [key, (rewardList[i] ?? []).map((r) => r.view)])
	);
	const [descriptions, images] = await Promise.all([
		moduleDescriptions([...modules.values()]),
		itemImages([...rewards.values()].flat()),
	]);
	return { descriptions, images, modules, rewards };
}

function taskOf(t: TaskRow, look: Lookups): HubTask {
	const module = look.modules.get(String(t.lawModuleId)) ?? "";
	const data = (t.data ?? {}) as {
		gamemode?: string;
		map?: string;
		parameters?: string;
	};
	return {
		goal: Math.max(0, Math.floor(t.goal ?? 0)),
		id: String(t._id),
		label: t.description?.trim() ? t.description : null,
		progress: Math.max(0, Math.floor(t.progress ?? 0)),
		rule: ruleOf(
			module,
			filterOf({ filter: t.filter, ...data }),
			look.descriptions
		),
	};
}

/** The parts of a card that come from the contract itself. */
function fromInfo(
	info: ContractInfo,
	tasks: readonly TaskRow[],
	look: Lookups
): Pick<
	HubContract,
	| "author"
	| "description"
	| "hard"
	| "kind"
	| "level"
	| "mode"
	| "name"
	| "reportedByMe"
	| "reports"
	| "rewards"
	| "scoreGoal"
	| "tasks"
	| "tier"
> {
	return {
		author: info.author,
		description: info.description,
		hard: false,
		kind: info.category,
		level: info.level,
		mode: info.scoreGoal > 0 ? "score" : "tasks",
		name: info.name,
		reportedByMe: false,
		reports: 0,
		rewards: hubRewardsOf(look.rewards.get(String(info.id)) ?? [], look.images),
		scoreGoal: info.scoreGoal,
		tasks: tasks.map((t) => taskOf(t, look)),
		tier: info.tier,
	};
}

const lateFeeOf = (info: ContractInfo) =>
	contractHasFees(info.category) ? contractOverdueFeeCents(info.level) : 0;

interface RunRow {
	_id: Id;
	acceptedAt?: Date | null;
	completedAt?: Date | null;
	contractId: Id;
	lastProgressAt?: Date | null;
	playedSeconds?: number | null;
	rewardedAt?: Date | null;
	score?: number | null;
	status?: string | null;
}

function runCard(
	run: RunRow & { acceptedAt: Date },
	info: ContractInfo,
	tasks: readonly TaskRow[],
	look: Lookups,
	now: Date
): HubContract {
	const status = (run.status ?? "active") as HubContract["status"];
	const clock = runClock(run.acceptedAt, info);
	const active = status === "active";
	return {
		...fromInfo(info, tasks, look),
		claimedAt: isoOf(run.rewardedAt),
		completedAt: isoOf(run.completedAt),
		deadline: isoOf(clock.deadline),
		dropFeeCents: active ? dropFeeCents(run.acceptedAt, info, now) : null,
		graceEndsAt: active ? isoOf(clock.graceEndsAt) : null,
		id: String(run._id),
		lastProgressAt: isoOf(run.lastProgressAt),
		lateFeeCents: lateFeeOf(info),
		lockedReason: null,
		offerEndsAt: null,
		pinned: false,
		playedSeconds:
			typeof run.playedSeconds === "number"
				? Math.max(0, Math.floor(run.playedSeconds))
				: null,
		score: Math.max(0, Math.floor(run.score ?? 0)),
		startedAt: isoOf(run.acceptedAt),
		status,
		timeLimitSeconds: info.timeLimit,
	};
}

/**
 * The runs of a player: the open one (one at a time) and the most recent
 * finished ones. Legacy rows without a status or accept time are skipped.
 */
export async function heldContracts(
	userId: Id,
	now: Date
): Promise<{ cards: HubContract[]; lastProgressAt: Date | null }> {
	const runs = await ContractRunModel.find(
		{
			acceptedAt: { $ne: null },
			status: { $in: [...CONTRACT_RUN_STATUSES] },
			userId,
		},
		{
			acceptedAt: 1,
			completedAt: 1,
			contractId: 1,
			lastProgressAt: 1,
			playedSeconds: 1,
			rewardedAt: 1,
			score: 1,
			status: 1,
		}
	)
		.sort({ acceptedAt: -1, _id: -1 })
		.limit(RECENT_RUNS + 1)
		.lean<RunRow[]>();
	const ids = runs.map((r) => r.contractId);
	const [infos, tasks] = await Promise.all([
		contractInfos(ids),
		tasksByOwner({ runId: { $in: runs.map((r) => r._id) } }),
	]);
	const look = await lookups(ids, [...tasks.values()].flat());
	let lastProgressAt: Date | null = null;
	const cards = runs.flatMap((run) => {
		const info = infos.get(String(run.contractId));
		if (!(info && run.acceptedAt)) {
			return [];
		}
		if (
			run.lastProgressAt &&
			(!lastProgressAt || run.lastProgressAt > lastProgressAt)
		) {
			({ lastProgressAt } = run);
		}
		const rows = tasks.get(String(run._id)) ?? [];
		return [
			runCard({ ...run, acceptedAt: run.acceptedAt }, info, rows, look, now),
		];
	});
	return { cards, lastProgressAt };
}

export interface BoardViewer {
	level: number;
	userId: Id;
}

export interface Board {
	cards: HubContract[];
	side: { perDay: number; today: number };
}

/** Why `viewer` may not take `info` now (null: it may). */
function lockOf(
	info: ContractInfo,
	viewer: BoardViewer | null,
	side: Board["side"]
): string | null {
	if (!viewer) {
		return null;
	}
	if (info.minLevel > viewer.level) {
		return `Needs level ${info.minLevel}. You are level ${viewer.level}.`;
	}
	if (info.category === "side" && side.today >= side.perDay) {
		return `You have started ${side.today} of ${side.perDay} side contracts today. The count starts again at 00:00 UTC.`;
	}
	return null;
}

/** The board: every live offer, one card per contract. */
export async function boardContracts(
	viewer: BoardViewer | null,
	now: Date
): Promise<Board> {
	const [groups, config, today] = await Promise.all([
		liveOfferGroups(now),
		contractsConfig(),
		viewer ? sideStartedToday(viewer.userId, now) : Promise.resolve(0),
	]);
	const side = { perDay: config.sidePerDay, today };
	const ids = [...groups.values()].map((g) => g.contractId);
	const [infos, templates] = await Promise.all([
		contractInfos(ids, undefined, true),
		tasksByOwner({ contractId: { $in: ids }, runId: null }),
	]);
	const look = await lookups(ids, [...templates.values()].flat());
	const cards = [...groups.values()].flatMap((group): HubContract[] => {
		const info = infos.get(String(group.contractId));
		const rows = templates.get(String(group.contractId)) ?? [];
		if (!info || rows.length === 0) {
			return [];
		}
		const lockedReason = lockOf(info, viewer, side);
		return [
			{
				...fromInfo(info, rows, look),
				claimedAt: null,
				completedAt: null,
				deadline: null,
				dropFeeCents: null,
				graceEndsAt: null,
				id: String(info.id),
				lastProgressAt: null,
				lateFeeCents: lateFeeOf(info),
				lockedReason,
				offerEndsAt: isoOf(group.expiresAt),
				pinned: false,
				playedSeconds: null,
				score: 0,
				startedAt: null,
				status: lockedReason ? "locked" : "offered",
				timeLimitSeconds: info.timeLimit,
			},
		];
	});
	return { cards, side };
}
