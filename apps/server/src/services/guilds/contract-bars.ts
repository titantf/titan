// The bars of picked guild contracts (services/guilds/contracts.ts): how
// members' runs of a picked contract fill the guild's bar for that week, and
// the DTO the HQ and last week's results draw.
// - a run counts when it was accepted after the pick and before the week
//   ends, by someone who is a member now and had passed the 24 h wait of a
//   new member (`countsForGuild`) when they accepted it;
// - a finished run (complete or rewarded) adds GUILD_RUN_POINTS, an active
//   one the share done; abandoned, overdue and expired runs add nothing;
// - each member's points are capped at 20% of the goal (`countedPart`), the
//   bar is their sum, medals at 50 / 100 / 150% (`medalFor`); 100% completes.

import { fractionDone } from "@hype/contracts/contract-time";
import type { GuildPickedContract } from "@hype/contracts/guild-contracts";
import {
	GUILD_TOP_CONTRIBUTORS,
	pickedGoal,
	runPoints,
} from "@hype/contracts/guild-picks-rules";
import type { GuildPlayer } from "@hype/contracts/guilds";
import {
	capFor,
	countedPart,
	countsForGuild,
	type Medal,
	medalFor,
	minimumFor,
	qualifies,
} from "@hype/contracts/guilds-rules";
import {
	ContractRunModel,
	GuildContractWeekModel,
	GuildMemberModel,
} from "@hype/db";

import { loadUserCards, type UserCard } from "../core/user-cards";
import {
	type ContractInfo,
	contractInfos,
	tasksByOwner,
} from "../game/challenges-contracts/contract-info";
import { type ObjectId, oid, opts, type Session } from "./guards";

/** Run statuses that add to a bar. */
const COUNTED_STATUSES = ["active", "complete", "rewarded"] as const;
const DONE_STATUSES = new Set<string>(["complete", "rewarded"]);

export interface PickLean {
	contractId: ObjectId;
	name?: string;
	pickedAt: Date;
	pickedById: ObjectId;
}

export interface ResultLean {
	cap: number;
	completed: boolean;
	contractId: ObjectId;
	contributors: number;
	goal: number;
	medal?: Medal | null;
	minimum: number;
	progress: number;
	qualified: number;
	top: { amount: number; userId: ObjectId }[];
}

export interface WeekLean {
	_id: ObjectId;
	closedAt?: Date | null;
	guildId: ObjectId;
	members: number;
	picks: PickLean[];
	pinnedContractId?: ObjectId | null;
	results: ResultLean[];
	weekStart: Date;
}

export type Bar = Omit<ResultLean, "contractId">;

export const iso = (ms: number) => new Date(ms).toISOString();

/** The guild's row of the week starting at `startMs`, if anything was picked. */
export async function weekRow(
	guildId: ObjectId,
	startMs: number,
	session?: Session
): Promise<WeekLean | null> {
	return await GuildContractWeekModel.findOne(
		{ guildId, weekStart: new Date(startMs) },
		null,
		session ? opts(session) : {}
	).lean<WeekLean>();
}

const emptyBar = (goal: number): Bar => ({
	cap: capFor(goal),
	completed: false,
	contributors: 0,
	goal,
	medal: null,
	minimum: minimumFor(goal),
	progress: 0,
	qualified: 0,
	top: [],
});

interface RunLean {
	_id: ObjectId;
	acceptedAt: Date;
	contractId: ObjectId;
	score?: number;
	status: string;
	userId: ObjectId;
}

/** Runs of the week's picks that count, per the rules at the top. */
async function countedRuns(
	week: WeekLean,
	untilMs: number,
	session?: Session
): Promise<RunLean[]> {
	const s = session ? opts(session) : {};
	const members = await GuildMemberModel.find(
		{ guildId: week.guildId },
		{ joinedAt: 1, userId: 1 },
		s
	).lean<{ joinedAt?: Date; userId: ObjectId }[]>();
	if (members.length === 0) {
		return [];
	}
	const joined = new Map(
		members.map((m) => [
			String(m.userId),
			(m.joinedAt ?? new Date(0)).getTime(),
		])
	);
	const earliest = Math.min(...week.picks.map((p) => p.pickedAt.getTime()));
	const runs = await ContractRunModel.find(
		{
			acceptedAt: { $gte: new Date(earliest), $lt: new Date(untilMs) },
			contractId: { $in: week.picks.map((p) => p.contractId) },
			status: { $in: [...COUNTED_STATUSES] },
			userId: { $in: members.map((m) => m.userId) },
		},
		{ acceptedAt: 1, contractId: 1, score: 1, status: 1, userId: 1 },
		s
	).lean<RunLean[]>();
	const pickedAt = new Map(
		week.picks.map((p) => [String(p.contractId), p.pickedAt.getTime()])
	);
	return runs.filter((r) => {
		const at = r.acceptedAt.getTime();
		const joinedAt = joined.get(String(r.userId));
		return (
			joinedAt !== undefined &&
			at >= (pickedAt.get(String(r.contractId)) ?? Number.POSITIVE_INFINITY) &&
			countsForGuild(joinedAt, at)
		);
	});
}

/** Raw points per contract and member: contract id -> user id -> points. */
async function rawPoints(
	week: WeekLean,
	counted: RunLean[],
	session?: Session
): Promise<Map<string, Map<string, number>>> {
	const [infos, tasks] = await Promise.all([
		contractInfos(
			week.picks.map((p) => p.contractId),
			session
		),
		tasksByOwner({ runId: { $in: counted.map((r) => r._id) } }, session),
	]);
	const raw = new Map<string, Map<string, number>>();
	for (const run of counted) {
		const id = String(run.contractId);
		const scoreGoal = infos.get(id)?.scoreGoal ?? 0;
		const fraction = fractionDone({
			mode: scoreGoal > 0 ? "score" : "tasks",
			score: run.score ?? 0,
			scoreGoal,
			tasks: tasks.get(String(run._id)) ?? [],
		});
		const points = runPoints(fraction, DONE_STATUSES.has(run.status));
		const byUser = raw.get(id) ?? new Map<string, number>();
		byUser.set(
			String(run.userId),
			(byUser.get(String(run.userId)) ?? 0) + points
		);
		raw.set(id, byUser);
	}
	return raw;
}

/**
 * The bars of a week's picks, counting runs accepted before `untilMs` (the
 * week's end, or now for the running week).
 */
export async function barsOf(
	week: WeekLean,
	untilMs: number,
	session?: Session
): Promise<Map<string, Bar>> {
	const goal = pickedGoal(week.members);
	const bars = new Map<string, Bar>(
		week.picks.map((pick) => [String(pick.contractId), emptyBar(goal)])
	);
	if (week.picks.length === 0) {
		return bars;
	}
	const counted = await countedRuns(week, untilMs, session);
	if (counted.length === 0) {
		return bars;
	}
	for (const [id, byUser] of await rawPoints(week, counted, session)) {
		const bar = bars.get(id);
		if (!bar) {
			continue;
		}
		const parts = [...byUser]
			.map(([userId, points]) => ({
				amount: countedPart(points, goal),
				userId,
			}))
			.filter((p) => p.amount > 0)
			.sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
		bar.progress = parts.reduce((sum, p) => sum + p.amount, 0);
		bar.contributors = parts.length;
		bar.qualified = parts.filter((p) => qualifies(p.amount, goal)).length;
		bar.medal = medalFor(bar.progress, goal);
		bar.completed = bar.progress >= goal;
		bar.top = parts
			.slice(0, GUILD_TOP_CONTRIBUTORS)
			.map((p) => ({ amount: p.amount, userId: oid(p.userId) }));
	}
	return bars;
}

const toPlayer = (
	userId: ObjectId | string,
	card: UserCard | undefined
): GuildPlayer => ({
	avatar: card?.avatar ?? "",
	name: card?.name ?? "Unknown",
	steamId: card?.steamId ?? "",
	userId: String(userId),
});

/** The week's picks with their bars, pinned first, then in pick order. */
export async function toDtos(
	week: WeekLean,
	bars: Map<string, Bar>
): Promise<GuildPickedContract[]> {
	const ids = week.picks.map((p) => p.contractId);
	const userIds = [
		...week.picks.map((p) => p.pickedById),
		...[...bars.values()].flatMap((b) => b.top.map((t) => t.userId)),
	];
	const [infos, cards] = await Promise.all([
		contractInfos(ids),
		loadUserCards(userIds),
	]);
	const pinned = week.pinnedContractId ? String(week.pinnedContractId) : null;
	const out = week.picks.flatMap((pick): GuildPickedContract[] => {
		const id = String(pick.contractId);
		const bar = bars.get(id);
		if (!bar) {
			return [];
		}
		const info: ContractInfo | undefined = infos.get(id);
		const picker = cards.get(String(pick.pickedById));
		return [
			{
				cap: bar.cap,
				completed: bar.completed,
				contractId: id,
				contributors: bar.contributors,
				description: info?.description ?? "",
				goal: bar.goal,
				medal: bar.medal ?? null,
				minimum: bar.minimum,
				name: info?.name || pick.name || "Contract",
				pickedAt: pick.pickedAt.toISOString(),
				pickedBy: picker ? toPlayer(pick.pickedById, picker) : null,
				pinned: pinned === id,
				progress: bar.progress,
				qualified: bar.qualified,
				top: bar.top.map((t) => ({
					amount: t.amount,
					player: toPlayer(t.userId, cards.get(String(t.userId))),
				})),
			},
		];
	});
	return out.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
