// Challenge sets start on their own (#644). Every enabled set in an enabled
// group that is past its unlock time, not expired and not an event set
// counts for every player, with no Accept step and no staff action. The game
// counts only a player's challenge rows, so the `challenges-auto-start` job
// gives each player on a game server a row per challenge of those sets (once
// the sets they need first are done) and brings back the sets a player had
// disabled. A set with an event code starts when a player redeems it
// (event-codes.ts), and one to unlock with gems when they pay (gem-unlock.ts):
// here those go on for who has them, with the steps staff added since. One with
// a code that the player turned off stays off. The one for new players
// (./first-steps.ts) starts with their first join, and here for who is still in
// their first days (one that staff switched on after they joined). A run with nothing new
// writes nothing.
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	GamePresenceModel,
	type mongoose,
	UserChallengeModel,
	type UserChallengeStatus,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { syncRunningCampaigns } from "../events/campaign-dates";
import { STEP_IN_PLAY } from "../game/challenges-contracts/game-fit";
import { newPlayersAmong } from "./first-steps";
import {
	type EventLink,
	isEventSet,
	isLive,
	needsGems,
	startsOnItsOwn,
} from "./rules";

type Id = mongoose.Types.ObjectId;

export interface StartableSet {
	/** Its challenges, in id order. */
	challengeIds: string[];
	id: string;
	/** Of an event code: once the player turned it off, it stays off. */
	keepsOff?: boolean;
	/** Starts for new players, and goes on for who has challenges of it (#2089). */
	newPlayersOnly?: boolean;
	/** Unlocked with gems (#190) or a code: only for who has challenges of it. */
	ownersOnly?: boolean;
	/** Sets to finish first (challenge_requirements). */
	requiredSetIds: string[];
	/** The campaign of an event: only for players on this server (#1495). */
	serverId?: string | null;
}

export interface PlayerRow {
	challengeId: string;
	setId: string;
	status: UserChallengeStatus;
}

export interface SetStart {
	/** Challenges of the set the player has no row for yet. */
	missing: string[];
	/** The player had disabled the set: its disabled rows become active. */
	reenable: boolean;
	setId: string;
}

/**
 * What starts for one player: for each set whose required sets are all done
 * (every challenge completed, as unmetRequirements reads it), the challenges
 * the player has no row for (a new set, or challenges staff added later) and
 * whether disabled rows come back. Sets with nothing to do are left out.
 */
export function planPlayerStart(
	sets: readonly StartableSet[],
	challengesBySet: ReadonlyMap<string, readonly string[]>,
	rows: readonly PlayerRow[],
	isNew = false
): SetStart[] {
	const owned = new Set(rows.map((r) => r.challengeId));
	const completed = new Set(
		rows.filter((r) => r.status === "completed").map((r) => r.challengeId)
	);
	const disabled = new Set(
		rows.filter((r) => r.status === "disabled").map((r) => r.setId)
	);
	const done = (setId: string) =>
		(challengesBySet.get(setId) ?? []).every((id) => completed.has(id));
	const started = new Set(rows.map((r) => r.setId));
	const out: SetStart[] = [];
	for (const set of sets) {
		const closed = set.ownersOnly || (set.newPlayersOnly && !isNew);
		if (closed && !started.has(set.id)) {
			continue;
		}
		if (set.keepsOff && disabled.has(set.id)) {
			continue;
		}
		if (!set.requiredSetIds.every(done)) {
			continue;
		}
		const missing = set.challengeIds.filter((id) => !owned.has(id));
		const reenable = disabled.has(set.id);
		if (missing.length > 0 || reenable) {
			out.push({ missing, reenable, setId: set.id });
		}
	}
	return out;
}

export interface AutoStartResult {
	/** Sets a player had disabled that count again (one per player and set). */
	reenabled: number;
	/** Challenge rows given to players. */
	rows: number;
	/** Sets that started for at least one player, with how many. */
	started: { name: string; players: number; setId: string }[];
}

/** Writes per bulk call. */
const CHUNK = 1000;

/** The sets that can start for a player on these servers. */
export const setsFor = (
	sets: readonly StartableSet[],
	serverIds: ReadonlySet<string>
): StartableSet[] =>
	sets.filter((s) => !s.serverId || serverIds.has(s.serverId));

/** Players start it with an event code, and with nothing else. */
const hasCode = (set: EventLink): boolean =>
	(set.code ?? "") !== "" && !(set.eventId || set.tournamentId);

interface LiveSets {
	challengesBySet: Map<string, string[]>;
	names: Map<string, string>;
	sets: StartableSet[];
	/** The live sets and the sets they need first. */
	watchedSetIds: string[];
}

/**
 * The sets that start on their own now, with their challenges, the campaigns of
 * the events that run now, and the sets that go on for who has them.
 */
async function liveSets(now: Date): Promise<LiveSets | null> {
	const categories = await ChallengeCategoryModel.find(
		{ enabled: true },
		{ _id: 1 }
	).lean();
	const docs = await ChallengeSetModel.find(
		{
			$or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
			categoryId: { $in: categories.map((c) => c._id) },
			enabled: true,
			unlockAt: { $lte: now },
		},
		{
			code: 1,
			enabled: 1,
			eventId: 1,
			expiresAt: 1,
			freeAt: 1,
			gemPrice: 1,
			name: 1,
			newPlayersOnly: 1,
			serverId: 1,
			tournamentId: 1,
			unlockAt: 1,
		}
	).lean();
	const live = docs.filter(
		(s) =>
			startsOnItsOwn({ ...s, newPlayersOnly: false }, now) ||
			(!isEventSet(s) && needsGems(s, now)) ||
			(hasCode(s) && isLive(s, now)) ||
			(s.eventId && s.serverId && isLive(s, now))
	);
	if (live.length === 0) {
		return null;
	}
	const liveIds = live.map((s) => s._id);
	const requirements = await ChallengeRequirementModel.find(
		{ setId: { $in: liveIds } },
		{ requiredSetId: 1, setId: 1 }
	).lean();
	const watchedSetIds = [
		...new Set([
			...liveIds.map(String),
			...requirements.map((r) => String(r.requiredSetId)),
		]),
	];
	// A step on hold starts for nobody, and keeps no other set waiting.
	const challenges = await ChallengeModel.find(
		{ ...STEP_IN_PLAY, setId: { $in: watchedSetIds } },
		{ setId: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	const challengesBySet = new Map<string, string[]>();
	for (const c of challenges) {
		const list = challengesBySet.get(String(c.setId)) ?? [];
		list.push(String(c._id));
		challengesBySet.set(String(c.setId), list);
	}
	const sets = live.flatMap((s): StartableSet[] => {
		const challengeIds = challengesBySet.get(String(s._id)) ?? [];
		return challengeIds.length > 0
			? [
					{
						challengeIds,
						id: String(s._id),
						keepsOff: hasCode(s),
						newPlayersOnly: s.newPlayersOnly,
						ownersOnly: hasCode(s) || (!s.eventId && needsGems(s, now)),
						requiredSetIds: requirements
							.filter((r) => String(r.setId) === String(s._id))
							.map((r) => String(r.requiredSetId)),
						serverId: s.eventId ? String(s.serverId) : null,
					},
				]
			: [];
	});
	return {
		challengesBySet,
		names: new Map(live.map((s) => [String(s._id), s.name])),
		sets,
		watchedSetIds,
	};
}

export interface OnlinePlayer {
	/** The servers of the player's open sessions. */
	serverIds: Set<string>;
	steamId: string;
	userId: Id;
}

/** Players with an open game session, one per account. */
export async function playersOnline(): Promise<OnlinePlayer[]> {
	const open = await GamePresenceModel.find(
		{ endedAt: null, userId: { $ne: null } },
		{ serverId: 1, steamId: 1, userId: 1 }
	).lean();
	const byUser = new Map<string, OnlinePlayer>();
	for (const p of open) {
		if (!p.userId) {
			continue;
		}
		const player = byUser.get(String(p.userId)) ?? {
			serverIds: new Set<string>(),
			steamId: p.steamId,
			userId: p.userId,
		};
		player.serverIds.add(String(p.serverId));
		byUser.set(String(p.userId), player);
	}
	return [...byUser.values()];
}

export type Write = Parameters<typeof UserChallengeModel.bulkWrite>[0][number];

/** Write challenge rows; one a player got at the same moment is fine. */
export async function writeRows(
	ops: Write[],
	signal?: AbortSignal
): Promise<void> {
	for (let i = 0; i < ops.length; i += CHUNK) {
		// Shutdown (`stopJobs`): the next run picks up the rest.
		if (signal?.aborted) {
			return;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: bounded chunks, in order
			await UserChallengeModel.bulkWrite(ops.slice(i, i + CHUNK), {
				ordered: false,
			});
		} catch (error) {
			// A row a player got at the same moment (accept, another run): the
			// other writes of the chunk went through.
			if (!isDuplicateKeyError(error)) {
				throw error;
			}
		}
	}
}

/**
 * Start every live set for the players on a game server (job
 * `challenges-auto-start`). Players who join later get theirs on the next
 * run; a set that unlocks reaches the players online within one run. The
 * campaign of an event starts for the players on the event's server only.
 */
export async function startLiveSets(
	now = new Date(),
	signal?: AbortSignal
): Promise<AutoStartResult> {
	const result: AutoStartResult = { reenabled: 0, rows: 0, started: [] };
	await syncRunningCampaigns(now);
	const live = await liveSets(now);
	if (!live || live.sets.length === 0) {
		return result;
	}
	const players = await playersOnline();
	if (players.length === 0) {
		return result;
	}
	const rows = await UserChallengeModel.find(
		{
			setId: { $in: live.watchedSetIds },
			userId: { $in: players.map((p) => p.userId) },
		},
		{ challengeId: 1, setId: 1, status: 1, userId: 1 }
	).lean();
	const rowsByUser = new Map<string, PlayerRow[]>();
	for (const r of rows) {
		const list = rowsByUser.get(String(r.userId)) ?? [];
		list.push({
			challengeId: String(r.challengeId),
			setId: String(r.setId),
			status: r.status,
		});
		rowsByUser.set(String(r.userId), list);
	}
	const fresh = live.sets.some((s) => s.newPlayersOnly)
		? await newPlayersAmong(players, now)
		: new Set<string>();
	const ops: Write[] = [];
	const playersBySet = new Map<string, number>();
	for (const player of players) {
		const plan = planPlayerStart(
			setsFor(live.sets, player.serverIds),
			live.challengesBySet,
			rowsByUser.get(String(player.userId)) ?? [],
			fresh.has(String(player.userId))
		);
		for (const start of plan) {
			playersBySet.set(start.setId, (playersBySet.get(start.setId) ?? 0) + 1);
			for (const challengeId of start.missing) {
				ops.push({
					updateOne: {
						filter: { challengeId, userId: player.userId },
						update: {
							$setOnInsert: {
								completedAt: null,
								pinned: false,
								progress: 0,
								receivedAt: now,
								setId: start.setId,
								status: "active",
								steamId: player.steamId,
							},
						},
						upsert: true,
					},
				});
			}
			result.rows += start.missing.length;
			if (start.reenable) {
				ops.push({
					updateMany: {
						filter: {
							setId: start.setId,
							status: "disabled",
							userId: player.userId,
						},
						update: { $set: { status: "active" } },
					},
				});
				result.reenabled += 1;
			}
		}
	}
	await writeRows(ops, signal);
	result.started = [...playersBySet].map(([setId, count]) => ({
		name: live.names.get(setId) ?? setId,
		players: count,
		setId,
	}));
	return result;
}
