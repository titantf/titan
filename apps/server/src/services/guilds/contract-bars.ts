// The bars of picked guild contracts (services/guilds/contracts.ts): how
// members' runs of a picked contract fill the guild's bar for that week, and
// the DTO the HQ and last week's results draw.
// - a run counts when it was accepted before the week ends and after the
//   pick, or before the pick and still open then (`openAtPick`), by someone
//   who is a member now, or left after the week ended (week-leavers.ts), and
//   had passed the 24 h wait of a new member
//   (`countsForGuild`) when they accepted it or at the pick if later;
// - members take a picked contract without a board offer (guild-picks.ts);
// - a finished run (complete or rewarded) adds GUILD_RUN_POINTS, an active
//   one the share done; abandoned, overdue and expired runs add nothing;
// - a week closed late counts each run as it was when the week ended (#4069);
// - each member's points are capped at 20% of the goal (`countedPart`), the
//   bar is their sum, medals at 50 / 100 / 150% (`medalFor`); 100% completes.

import { fractionDone } from "@hype/contracts/contract-time";
import type {
	GuildContractMember,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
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
	NEW_MEMBER_WAIT_MS,
	qualifies,
} from "@hype/contracts/guilds-rules";
import { WEEK_MS } from "@hype/contracts/guilds-week";
import {
	ContractRunModel,
	GuildContractWeekModel,
	GuildMemberModel,
} from "@hype/db";

import { loadUserCards, type UserCard } from "../core/user-cards";
import {
	type ContractInfo,
	contractInfos,
	type TaskRow,
	tasksByOwner,
} from "../game/challenges-contracts/contract-info";
import { type ObjectId, oid, opts, type Session } from "./guards";
import { leaversOf } from "./week-leavers";

/** Run statuses that add to a bar. */
export const COUNTED_STATUSES = ["active", "complete", "rewarded"] as const;
const DONE_STATUSES = new Set<string>(["complete", "rewarded"]);
const ENDED_STATUSES = ["abandoned", "expired", "overdue"] as const;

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
	completedAt?: Date | null;
	contractId: ObjectId;
	score?: number;
	status: string;
	userId: ObjectId;
	weekMark?: { points: number; weekStart: Date } | null;
}

/**
 * Whether a run belongs to a pick made at `pickMs`: started at or after the
 * pick, or started before it and still open then (still running, or finished
 * after the pick), so a member already on the contract need not drop it (#797).
 * A run finished before the pick stays out, also when it is claimed or tracked
 * later: its points went to the week it was finished in.
 */
export function openAtPick(
	run: Pick<RunLean, "acceptedAt" | "completedAt" | "status">,
	pickMs: number
): boolean {
	return (
		run.acceptedAt.getTime() >= pickMs ||
		run.status === "active" ||
		(run.completedAt?.getTime() ?? 0) >= pickMs
	);
}

/** A member now in the guild, and when they joined (ms). */
export interface RosterEntry {
	joinedAt: number;
	userId: string;
}

/** Everyone now in the guild, with the time they joined. */
export async function rosterOf(
	guildId: ObjectId,
	session?: Session
): Promise<RosterEntry[]> {
	const members = await GuildMemberModel.find(
		{ guildId },
		{ joinedAt: 1, userId: 1 },
		session ? opts(session) : {}
	).lean<{ joinedAt?: Date; userId: ObjectId }[]>();
	return members.map((m) => ({
		joinedAt: (m.joinedAt ?? new Date(0)).getTime(),
		userId: String(m.userId),
	}));
}

/** Who counts in a week: the members, and once it ended who left since. */
async function weekRoster(
	week: WeekLean,
	untilMs: number,
	session?: Session
): Promise<RosterEntry[]> {
	const members = await rosterOf(week.guildId, session);
	if (untilMs < week.weekStart.getTime() + WEEK_MS) {
		return members;
	}
	// Read after the members, so whoever leaves in between is in one of the two.
	const left = await leaversOf(week._id, session);
	const stayed = members.filter((m) => !left.has(m.userId));
	return [
		...stayed,
		...[...left].map(([userId, joinedAt]) => ({ joinedAt, userId })),
	];
}

/** The picked contracts as stored: what they are and their own tasks. */
export interface PickContent {
	infos: Map<string, ContractInfo>;
	tasks: Map<string, TaskRow[]>;
}

export async function pickContent(week: WeekLean): Promise<PickContent> {
	const ids = week.picks.map((p) => p.contractId);
	const [infos, tasks] = await Promise.all([
		contractInfos(ids),
		tasksByOwner({ contractId: { $in: ids }, runId: null }),
	]);
	return { infos, tasks };
}

/** Reads the caller already did or started, so they are not done again. */
interface KnownReads {
	content: Promise<PickContent>;
	roster: RosterEntry[];
}

/** Runs of the week's picks that count, per the rules at the top. */
async function countedRuns(
	week: WeekLean,
	untilMs: number,
	session?: Session,
	roster?: RosterEntry[]
): Promise<RunLean[]> {
	const s = session ? opts(session) : {};
	const members = roster ?? (await weekRoster(week, untilMs, session));
	if (members.length === 0) {
		return [];
	}
	const joined = new Map(members.map((m) => [m.userId, m.joinedAt]));
	const earliest = Math.min(...week.picks.map((p) => p.pickedAt.getTime()));
	const since = new Date(earliest);
	const until = new Date(untilMs);
	const counts = { status: { $in: [...COUNTED_STATUSES] } };
	const found = await ContractRunModel.find(
		{
			$or: [
				{ ...counts, acceptedAt: { $gte: since } },
				{ status: "active" },
				{ ...counts, completedAt: { $gte: since } },
				// Dropped or run out after the week: still open when it ended.
				{ status: { $in: [...ENDED_STATUSES] }, updatedAt: { $gte: until } },
			],
			acceptedAt: { $lt: until },
			contractId: { $in: week.picks.map((p) => p.contractId) },
			userId: { $in: members.map((m) => oid(m.userId)) },
		},
		{
			acceptedAt: 1,
			completedAt: 1,
			contractId: 1,
			score: 1,
			status: 1,
			userId: 1,
			weekMark: 1,
		},
		s
	).lean<RunLean[]>();
	const ended = new Set<string>(ENDED_STATUSES);
	const runs = found.map((r) =>
		ended.has(r.status) ? { ...r, status: "active" } : r
	);
	const pickedAt = new Map(
		week.picks.map((p) => [String(p.contractId), p.pickedAt.getTime()])
	);
	return runs.filter((r) => {
		const pick = pickedAt.get(String(r.contractId)) ?? Number.POSITIVE_INFINITY;
		const joinedAt = joined.get(String(r.userId));
		return (
			joinedAt !== undefined &&
			openAtPick(r, pick) &&
			countsForGuild(joinedAt, Math.max(r.acceptedAt.getTime(), pick))
		);
	});
}

/** Raw points per contract and member: contract id -> user id -> points. */
export type RawPoints = Map<string, Map<string, number>>;

async function rawPoints(
	week: WeekLean,
	counted: RunLean[],
	untilMs: number,
	session?: Session,
	content?: Promise<PickContent>
): Promise<RawPoints> {
	const [infos, tasks] = await Promise.all([
		content
			? content.then((c) => c.infos)
			: contractInfos(
					week.picks.map((p) => p.contractId),
					session
				),
		tasksByOwner({ runId: { $in: counted.map((r) => r._id) } }, session),
	]);
	const raw: RawPoints = new Map();
	for (const run of counted) {
		const id = String(run.contractId);
		const scoreGoal = infos.get(id)?.scoreGoal ?? 0;
		const fraction = fractionDone({
			mode: scoreGoal > 0 ? "score" : "tasks",
			score: run.score ?? 0,
			scoreGoal,
			tasks: tasks.get(String(run._id)) ?? [],
		});
		const mark = run.weekMark;
		const points =
			mark && mark.weekStart.getTime() >= untilMs
				? mark.points
				: runPoints(fraction, DONE_STATUSES.has(run.status));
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
 * What every member added to a week's picks, before the cap, counting runs
 * accepted before `untilMs` (the week's end, or now for the running week).
 */
export async function pointsOf(
	week: WeekLean,
	untilMs: number,
	session?: Session,
	known?: KnownReads
): Promise<RawPoints> {
	if (week.picks.length === 0) {
		return new Map();
	}
	const counted = await countedRuns(week, untilMs, session, known?.roster);
	return counted.length === 0
		? new Map()
		: await rawPoints(week, counted, untilMs, session, known?.content);
}

/** The bars of a week's picks from the members' points (`pointsOf`). */
export function barsFrom(week: WeekLean, raw: RawPoints): Map<string, Bar> {
	const goal = pickedGoal(week.members);
	const bars = new Map<string, Bar>(
		week.picks.map((pick) => [String(pick.contractId), emptyBar(goal)])
	);
	for (const [id, byUser] of raw) {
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

export const toPlayer = (
	userId: ObjectId | string,
	card: UserCard | undefined
): GuildPlayer => ({
	avatar: card?.avatar ?? "",
	name: card?.name ?? "Unknown",
	steamId: card?.steamId ?? "",
	userId: String(userId),
});

/**
 * Every member's part of one pick, most first: what counts (capped), what
 * they added, and when a new member's runs start to count (null: they do).
 */
export function membersOf(
	roster: RosterEntry[],
	byUser: Map<string, number> | undefined,
	goal: number,
	cards: Map<string, UserCard>,
	nowMs: number
): GuildContractMember[] {
	return roster
		.map(({ joinedAt, userId }) => {
			const raw = byUser?.get(userId) ?? 0;
			const from = joinedAt + NEW_MEMBER_WAIT_MS;
			return {
				counted: countedPart(raw, goal),
				countsFrom: from > nowMs ? iso(from) : null,
				player: toPlayer(userId, cards.get(userId)),
				raw,
			};
		})
		.sort(
			(a, b) =>
				b.counted - a.counted ||
				b.raw - a.raw ||
				a.player.name.localeCompare(b.player.name)
		);
}

/** What the DTOs are made of: the picks and the cards of everyone on them. */
interface PickReads {
	cards: Map<string, UserCard>;
	content: PickContent;
}

async function readPicks(
	week: WeekLean,
	bars: Map<string, Bar>,
	roster: RosterEntry[] = []
): Promise<PickReads> {
	const [content, cards] = await Promise.all([
		pickContent(week),
		loadUserCards([
			...week.picks.map((p) => p.pickedById),
			...[...bars.values()].flatMap((b) => b.top.map((t) => t.userId)),
			...roster.map((m) => m.userId),
		]),
	]);
	return { cards, content };
}

/**
 * The week's picks with their bars, pinned first, then in pick order. `mine`
 * adds the viewer's own part; without it (a closed week) that part is null.
 * `mine.roster` (the running week) adds every member's part (`membersOf`).
 * `known`: what `readPicks` reads, when the caller has it already.
 */
export async function toDtos(
	week: WeekLean,
	bars: Map<string, Bar>,
	mine?: {
		nowMs?: number;
		raw: RawPoints;
		roster?: RosterEntry[];
		viewerId: string;
	},
	known?: PickReads
): Promise<GuildPickedContract[]> {
	const roster = mine?.roster;
	const nowMs = mine?.nowMs ?? Date.now();
	const { cards, content } = known ?? (await readPicks(week, bars, roster));
	const { infos, tasks } = content;
	const pinned = week.pinnedContractId ? String(week.pinnedContractId) : null;
	const out = week.picks.flatMap((pick): GuildPickedContract[] => {
		const id = String(pick.contractId);
		const bar = bars.get(id);
		if (!bar) {
			return [];
		}
		const info: ContractInfo | undefined = infos.get(id);
		const picker = cards.get(String(pick.pickedById));
		const points = mine ? (mine.raw.get(id)?.get(mine.viewerId) ?? 0) : null;
		const members =
			roster && mine
				? membersOf(roster, mine.raw.get(id), bar.goal, cards, nowMs)
				: undefined;
		const countsFrom = members?.find(
			(m) => m.player.userId === mine?.viewerId
		)?.countsFrom;
		return [
			{
				cap: bar.cap,
				category: info?.category ?? "job",
				completed: bar.completed,
				contractId: id,
				contributors: bar.contributors,
				description: info?.description ?? "",
				goal: bar.goal,
				medal: bar.medal ?? null,
				members,
				mine:
					points === null
						? null
						: {
								counted: countedPart(points, bar.goal),
								...(countsFrom ? { countsFrom } : {}),
								raw: points,
							},
				minimum: bar.minimum,
				name: info?.name || pick.name || "Contract",
				pickedAt: pick.pickedAt.toISOString(),
				pickedBy: picker ? toPlayer(pick.pickedById, picker) : null,
				pinned: pinned === id,
				progress: bar.progress,
				qualified: bar.qualified,
				tasks: (tasks.get(id) ?? [])
					.map((t) => t.description ?? "")
					.filter(Boolean),
				top: bar.top.map((t) => ({
					amount: t.amount,
					player: toPlayer(t.userId, cards.get(String(t.userId))),
				})),
			},
		];
	});
	return out.sort((a, b) => Number(b.pinned) - Number(a.pinned));
}
