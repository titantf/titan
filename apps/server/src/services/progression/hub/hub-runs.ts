// The contracts of the hub (jobs, side and class contracts): the runs a
// player holds or recently finished, and the board (live offers) as offered
// or locked cards. Every time, fee and state comes from the same helpers the
// game handlers and the overdue sweep use (`runClock`, `dropFeeCents`).

import type { LockNeed } from "@hype/contracts/contract-lock";
import type { HubContract } from "@hype/contracts/contracts-hub";
import type { ContractsSettings } from "@hype/contracts/contracts-hub-staff";
import {
	GUILD_CONTRACT_TAKES_MAX,
	GUILD_TAKES_FULL,
} from "@hype/contracts/guild-picks-rules";
import {
	CONTRACT_RUN_STATUSES,
	ContractRunModel,
	type mongoose,
} from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { timedPart } from "../../../lib/request-log";
import {
	contractsConfig,
	sideStartedToday,
} from "../../game/challenges-contracts/config";
import { dropFeeCents } from "../../game/challenges-contracts/contract-fees";
import {
	type ContractInfo,
	contractInfos,
	OPEN_STATUSES,
	runClock,
	type TaskRow,
	tasksBy,
	tasksByOwner,
} from "../../game/challenges-contracts/contract-info";
import { liveOfferGroups } from "../../game/challenges-contracts/contract-offers";
import {
	type RankViewer,
	rankClears,
	rankLockFor,
	rankNeedsFor,
} from "../../game/challenges-contracts/ranks";
import { SIDE_CONTRACT_AUTHOR } from "../../game/challenges-contracts/side-contracts-data";
import { guildPicksTaken } from "../../guilds/guild-picks";
import { boardJobLocks } from "../../player-contracts/board";
import { type BoardRows, startBoardRows } from "./board-ahead";
import { cardData, type Lookups } from "./hub-card-data";
import { dropFeesOf, entryFeeParts, lateFeeOf } from "./hub-fees";
import { hubRewardsOf } from "./hub-parts";
import { type HubShared, hubShared } from "./hub-shared";
import { hubTaskOf } from "./hub-tasks";

type Id = mongoose.Types.ObjectId;

/** Finished runs the hub keeps showing (newest first) next to the open ones. */
export const RECENT_RUNS = 20;

/**
 * Who a card says it is from. A side contract is a solo, daily-capped extra:
 * no author or guild line. Its seeded author once stood for the viewer's
 * guild (#980); any other author is shown as is.
 */
function authorOf(info: ContractInfo, look: Lookups): string {
	if (info.category === "side") {
		return "";
	}
	return info.author === SIDE_CONTRACT_AUTHOR ? look.guildAuthor : info.author;
}

/** The parts of a card that come from the contract itself. */
function fromInfo(
	info: ContractInfo,
	tasks: readonly TaskRow[],
	look: Lookups
): Pick<
	HubContract,
	| "author"
	| "campaign"
	| "description"
	| "guildContractId"
	| "hard"
	| "kind"
	| "lateUnpaid"
	| "level"
	| "mode"
	| "name"
	| "reportedByMe"
	| "reports"
	| "rewards"
	| "scoreGoal"
	| "tasks"
	| "tier"
	| "wantId"
> {
	const id = String(info.id);
	const campaign = look.campaigns.get(String(info.campaignSetId));
	const guild = info.guildOnly || look.guildPicks.has(id);
	return {
		author: authorOf(info, look),
		...(campaign ? { campaign } : {}),
		description: info.description,
		...(guild ? { guildContractId: id } : {}),
		hard: false,
		kind: info.category,
		...(info.player ? { lateUnpaid: true } : {}),
		level: info.level,
		mode: info.scoreGoal > 0 ? "score" : "tasks",
		name: info.name,
		reportedByMe: false,
		reports: 0,
		rewards: hubRewardsOf(look.rewards.get(id) ?? [], look.images),
		scoreGoal: info.scoreGoal,
		tasks: tasks.map((t) => hubTaskOf(t, look)),
		tier: info.tier,
		...(info.guildOnly ? {} : { wantId: id }),
	};
}

interface RunRow {
	_id: Id;
	acceptedAt?: Date | null;
	completedAt?: Date | null;
	contractId: Id;
	/** The entry fee paid for it (#214). */
	entryFee?: { refundedAt?: Date | null } | null;
	lastProgressAt?: Date | null;
	/** What was taken when it ended late (#5944). */
	lateFeeCents?: number | null;
	pinned?: boolean | null;
	playedSeconds?: number | null;
	rewardedAt?: Date | null;
	score?: number | null;
	status?: string | null;
	/** A won team contract (#1251): its quest kind and the XP it paid. */
	team?: { kind?: string | null; xp?: number | null } | null;
}

/**
 * What a won team contract (#1251) changes on its card: the Team badge and
 * the XP that run actually paid (a team contract has no reward rows, every
 * run pays its own XP). Null for every other run.
 */
function teamParts(
	run: RunRow
): Pick<HubContract, "lateFeeCents" | "rewards" | "team"> | null {
	if (!run.team) {
		return null;
	}
	const xp = Math.max(0, Math.floor(run.team.xp ?? 0));
	return {
		lateFeeCents: 0,
		rewards: xp > 0 ? [{ amount: xp, kind: "xp" }] : [],
		team: true,
	};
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
		claimedAt: isoOrNull(run.rewardedAt),
		completedAt: isoOrNull(run.completedAt),
		deadline: isoOrNull(clock.deadline),
		dropFeeCents: active ? dropFeeCents(run.acceptedAt, info, now) : null,
		// The time limit can pass on an open page: it has the fee after it too.
		dropFees: active ? dropFeesOf(info) : undefined,
		...entryFeeParts(run.entryFee),
		graceEndsAt: active ? isoOrNull(clock.graceEndsAt) : null,
		id: String(run._id),
		lastProgressAt: isoOrNull(run.lastProgressAt),
		lateFeeCents: run.lateFeeCents ?? lateFeeOf(info),
		lockedReason: null,
		offerEndsAt: null,
		pinned: run.pinned === true,
		playedSeconds:
			typeof run.playedSeconds === "number"
				? Math.max(0, Math.floor(run.playedSeconds))
				: null,
		score: Math.max(0, Math.floor(run.score ?? 0)),
		startedAt: isoOrNull(run.acceptedAt),
		status,
		timeLimitSeconds: info.timeLimit,
		...teamParts(run),
	};
}

export type RunStatus = (typeof CONTRACT_RUN_STATUSES)[number];

const ENDED_STATUSES: readonly RunStatus[] = CONTRACT_RUN_STATUSES.filter(
	(status) => !(OPEN_STATUSES as readonly string[]).includes(status)
);

/** Runs of a player in these statuses, newest first. */
const runsOf = (userId: Id, statuses: readonly RunStatus[], limit?: number) => {
	const query = ContractRunModel.find(
		{
			acceptedAt: { $ne: null },
			status: { $in: [...statuses] },
			userId,
		},
		{
			acceptedAt: 1,
			completedAt: 1,
			contractId: 1,
			entryFee: 1,
			lastProgressAt: 1,
			lateFeeCents: 1,
			pinned: 1,
			playedSeconds: 1,
			rewardedAt: 1,
			score: 1,
			status: 1,
			team: 1,
		}
	).sort({ acceptedAt: -1, _id: -1 });
	return (limit ? query.limit(limit) : query).lean<RunRow[]>();
};

/**
 * The runs of a player: every open one, then the most recent finished ones,
 * with the contracts the open ones are of. Legacy rows without a status or
 * accept time are skipped. `ended`: which finished ones. `shared`: what the
 * board reads of this player too.
 */
export async function heldContracts(
	userId: Id,
	now: Date,
	ended: readonly RunStatus[] = ENDED_STATUSES,
	shared: HubShared = hubShared(userId, now)
): Promise<{
	cards: HubContract[];
	contractIds: ReadonlySet<string>;
	lastProgressAt: Date | null;
}> {
	const [open, over] = await Promise.all([
		runsOf(userId, OPEN_STATUSES),
		runsOf(userId, ended, RECENT_RUNS),
	]);
	const runs = [...open, ...over];
	const ids = runs.map((r) => r.contractId);
	const { infos, look, tasks } = await cardData(ids, {
		guildAuthor: shared.guildAuthor(),
		infos: contractInfos(ids, undefined, false, { rules: shared.rules }),
		picks: shared.picks(),
		tasks: tasksByOwner({ runId: { $in: runs.map((r) => r._id) } }),
	});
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
	return {
		cards,
		contractIds: new Set(open.map((r) => String(r.contractId))),
		lastProgressAt,
	};
}

export interface BoardViewer {
	level: number;
	/** When it is known, their bans do not wait for their profile (#3182). */
	steamId?: string | null;
	userId: Id;
}

export interface Board {
	cards: HubContract[];
	config: ContractsSettings;
	side: { perDay: number; today: number };
}

/**
 * Why `viewer` may not take `info` now (null: it may): the same gates
 * `contracts.accept` applies (./contract-gates.ts), in words.
 */
function lockOf(
	info: ContractInfo,
	viewer: BoardViewer | null,
	side: Board["side"],
	rank: RankViewer | null
): string | null {
	if (!viewer) {
		return null;
	}
	if (info.minLevel > viewer.level) {
		return `Needs level ${info.minLevel}. You are level ${viewer.level}.`;
	}
	const rankLock = rank ? rankLockFor(info, rank) : null;
	if (rankLock) {
		return rankLock;
	}
	if (info.category === "side" && side.today >= side.perDay) {
		return `You have started ${side.today} of ${side.perDay} side contracts today. The count starts again at 00:00 UTC.`;
	}
	return null;
}

/**
 * What `viewer` needs to unlock `info`, the parts they have too, so the card
 * can tick them off. [] when no level or rank keeps it locked.
 */
function needsOf(
	info: ContractInfo,
	viewer: BoardViewer | null,
	rank: RankViewer | null
): LockNeed[] {
	if (!viewer) {
		return [];
	}
	const needs: LockNeed[] = rank ? rankNeedsFor(info, rank) : [];
	if (needs.length === 0 && info.minLevel > 0) {
		needs.push({ by: "level", have: viewer.level, need: info.minLevel });
	}
	return needs.some((n) => n.have < n.need) ? needs : [];
}

/**
 * The rank ladder and the viewer's clears, for class contract locks. Null
 * for a visitor.
 */
async function boardRankViewer(
	viewer: BoardViewer | null,
	readRules: HubShared["rules"]
): Promise<RankViewer | null> {
	if (!viewer) {
		return null;
	}
	const [rules, clears] = await Promise.all([
		readRules(),
		rankClears(viewer.userId),
	]);
	return { clears, level: viewer.level, rules };
}

const firstReads = (userId: Id | null, now: Date, shared: HubShared) =>
	Promise.all([
		liveOfferGroups(now),
		contractsConfig(),
		userId ? sideStartedToday(userId, now) : Promise.resolve(0),
		userId ? guildPicksTaken(userId, now, shared.picks()) : Promise.resolve([]),
	]);

interface BoardReads {
	first: ReturnType<typeof firstReads>;
	/** Of the contracts that `first` finds. */
	rows: BoardRows;
}

/** The reads of the board: of the player they need only the id. */
export const boardReads = (
	userId: Id | null,
	now: Date,
	shared = hubShared(userId, now)
): BoardReads => ({
	first: firstReads(userId, now, shared),
	rows: startBoardRows(),
});

/**
 * The board: every live offer the viewer could take, one card per contract,
 * locked with the accept's reason when they cannot (yet). A player job no
 * accept would hold (ended, taken down) is left out (#1270).
 * `reads`: its reads, of this viewer, when they are on their way.
 * `shared`: what other parts of the hub read of this viewer too.
 */
export async function boardContracts(
	viewer: BoardViewer | null,
	now: Date,
	shared: HubShared = hubShared(viewer?.userId ?? null, now),
	{ first, rows } = boardReads(viewer?.userId ?? null, now, shared)
): Promise<Board> {
	const [groups, config, today, picks] = await timedPart("boardStart", first);
	// The viewer's guild picks are always on their board until the week ends (#797).
	for (const p of picks) {
		const key = String(p.contractId);
		if (!groups.has(key)) {
			const { contractId, endsAt } = p;
			groups.set(key, {
				available: 1,
				contractId,
				expiresAt: endsAt,
				offerId: contractId,
			});
		}
	}
	const usedUp = new Set(
		picks
			.filter((p) => p.taken >= GUILD_CONTRACT_TAKES_MAX)
			.map((p) => String(p.contractId))
	);
	const side = { perDay: config.sidePerDay, today };
	const ids = [...groups.values()].map((g) => g.contractId);
	// The rewards and the locks of the player jobs come from the same rows.
	const jobRows = rows.jobs(ids);
	// The locks need only the ids and the viewer: none waits for the contracts
	// (#3182). The website always takes player jobs (site ctx is official,
	// #1174), so only the job's own state and the viewer decide.
	const [{ infos, look, tasks: templates }, rank, jobs] = await Promise.all([
		timedPart(
			"boardCards",
			cardData(ids, {
				guildAuthor: shared.guildAuthor(),
				infos: contractInfos(ids, undefined, true, {
					contracts: rows.contracts,
					metas: rows.metas,
					rules: shared.rules,
				}),
				jobs: jobRows,
				picks,
				rows,
				tasks: rows.tasks(ids).then((tasks) => tasksBy("contractId", tasks)),
			})
		),
		timedPart("boardRank", boardRankViewer(viewer, shared.rules)),
		timedPart(
			"boardJobs",
			boardJobLocks(ids, viewer?.userId ?? null, now, {
				jobs: jobRows,
				steamId: viewer?.steamId,
			})
		),
	]);
	const cards = [...groups.values()].flatMap((group): HubContract[] => {
		const info = infos.get(String(group.contractId));
		const tasks = templates.get(String(group.contractId)) ?? [];
		const jobLock = info?.player ? jobs.get(String(info.id)) : null;
		if (!info || tasks.length === 0 || jobLock === undefined) {
			return [];
		}
		const taken =
			jobLock ?? (usedUp.has(String(info.id)) ? GUILD_TAKES_FULL : null);
		const lockedReason = taken ?? lockOf(info, viewer, side, rank);
		const lockNeeds = taken ? [] : needsOf(info, viewer, rank);
		return [
			{
				...fromInfo(info, tasks, look),
				claimedAt: null,
				completedAt: null,
				deadline: null,
				dropFeeCents: null,
				dropFees: dropFeesOf(info),
				...entryFeeParts(info.entryFee),
				graceEndsAt: null,
				id: String(info.id),
				lastProgressAt: null,
				lateFeeCents: lateFeeOf(info),
				lockedReason,
				...(lockNeeds.length > 0 ? { lockNeeds } : {}),
				offerEndsAt: isoOrNull(group.expiresAt),
				pinned: false,
				playedSeconds: null,
				score: 0,
				startedAt: null,
				status: lockedReason ? "locked" : "offered",
				timeLimitSeconds: info.timeLimit,
			},
		];
	});
	return { cards, config, side };
}
