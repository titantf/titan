// Challenges (legacy titan/challenge/{function,pin,timer,menu}.sp):
// - `challenges` snapshot section (≤ 60 active challenges of live sets);
// - `challenges.pin`;
// - `challenge:<userChallengeId>` counters: progress capped at the goal,
//   completion + rewards + set bonus in the event transaction.
// `GET /challenges/catalog` is in ./challenge-catalog.ts.
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeSetRewardModel,
	ChallengeUserStateModel,
	type mongoose,
	PLUS_MONTH_MS,
	UserChallengeModel,
} from "@hype/db";
import {
	type ChallengesSection,
	type challengesPin,
	MAX_GAME_CHALLENGES,
} from "@hype/game-contract";
import type { z } from "zod";

import { isLive, plusMonthsLabel, unlockTime } from "../../challenges/rules";
import { extendPlus, notifyPlusGift } from "../../commerce/plus";
import { finishPot, taskPot } from "../../item-rewards/campaign";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import { clampDelta, goalCap, isObjectId, moduleCodes, unix } from "./caps";
import { type GameServerAt, keepForServer } from "./game-fit";
import { filterOf } from "./law";
import { payRewards } from "./payout";
import { setTracked } from "./player-tracking";
import type { NoticeReward } from "./rewards";
import { counterMap, snapshotMap } from "./session-map";

type Id = mongoose.Types.ObjectId;

/* --------------------------------- section --------------------------------- */

interface ActiveRow {
	challenge: {
		_id: Id;
		filter?: unknown;
		lawModuleId?: Id | null;
		map?: string | null;
		name: string;
		parameters?: string | null;
		points: number;
		unlockAt?: Date | null;
	};
	row: { _id: Id; pinned: boolean; progress: number; setId: Id };
	set: {
		_id: Id;
		categoryId: Id;
		code?: string | null;
		enabled: boolean;
		eventId?: Id | null;
		expiresAt?: Date | null;
		name: string;
		unlockAt?: Date | null;
	};
}

interface ActiveRows {
	/** LAW module codes by module id. */
	modules: Map<string, string>;
	rows: ActiveRow[];
}

/** The campaign of an event counts on the event's server only (#1495). */
const countsOn = (
	set: { eventId?: Id | null; serverId?: Id | null },
	serverId: unknown
) => !set.eventId || String(set.serverId) === String(serverId);

/**
 * The user's progressable challenges on this server, with its tags and map,
 * in snapshot order (name, then id). The snapshot and the counters both read
 * it for the same game session, so a counter's index is the one the server
 * was sent.
 */
async function activeRows(
	userId: Id,
	now: Date,
	server: GameServerAt & { id: unknown },
	session?: mongoose.ClientSession
): Promise<ActiveRows> {
	const opts = session ? { session } : {};
	const rows = await UserChallengeModel.find(
		{ status: "active", userId },
		{ challengeId: 1, pinned: 1, progress: 1, setId: 1 },
		opts
	).lean();
	if (rows.length === 0) {
		return { modules: new Map(), rows: [] };
	}
	const [challenges, sets] = await Promise.all([
		ChallengeModel.find(
			{ _id: { $in: rows.map((r) => r.challengeId) } },
			{
				filter: 1,
				lawModuleId: 1,
				map: 1,
				name: 1,
				parameters: 1,
				points: 1,
				unlockAt: 1,
			},
			opts
		).lean(),
		ChallengeSetModel.find(
			{ _id: { $in: [...new Set(rows.map((r) => String(r.setId)))] } },
			{
				categoryId: 1,
				code: 1,
				enabled: 1,
				eventId: 1,
				expiresAt: 1,
				name: 1,
				serverId: 1,
				unlockAt: 1,
			},
			opts
		).lean(),
	]);
	const challengeById = new Map(challenges.map((c) => [String(c._id), c]));
	const setById = new Map(sets.map((s) => [String(s._id), s]));
	const out: ActiveRow[] = [];
	for (const row of rows) {
		const challenge = challengeById.get(String(row.challengeId));
		const set = setById.get(String(row.setId));
		if (
			challenge &&
			set &&
			unlockTime(challenge.unlockAt) <= now.getTime() &&
			isLive(set, now) &&
			countsOn(set, server.id)
		) {
			out.push({
				challenge: challenge as ActiveRow["challenge"],
				row: {
					_id: row._id,
					pinned: row.pinned,
					progress: row.progress,
					setId: row.setId,
				},
				set: set as ActiveRow["set"],
			});
		}
	}
	const modules = await moduleCodes(
		out.map((r) => r.challenge.lawModuleId),
		session
	);
	const byName = (a: ActiveRow, b: ActiveRow) =>
		a.challenge.name.localeCompare(b.challenge.name) ||
		String(a.row._id).localeCompare(String(b.row._id));
	const kept =
		out.length > MAX_GAME_CHALLENGES
			? keepForServer(out, modules, server, byName, MAX_GAME_CHALLENGES)
			: out;
	return { modules, rows: kept.sort(byName) };
}

export async function loadChallengesSection(
	ctx: SectionLoadCtx
): Promise<ChallengesSection> {
	if (!ctx.userId) {
		return { items: [] };
	}
	const map = await snapshotMap(ctx.server._id, ctx.steamId);
	const { modules, rows } = await activeRows(ctx.userId, new Date(), {
		id: ctx.server._id,
		map,
		tags: ctx.server.tags,
	});
	return {
		items: rows.map(({ challenge, row, set }) => ({
			categoryId: String(set.categoryId),
			challengeId: String(challenge._id),
			expiresAt: unix(set.expiresAt),
			filter: filterOf(challenge),
			goal: Math.max(0, Math.floor(challenge.points)),
			id: String(row._id),
			module: modules.get(String(challenge.lawModuleId)) ?? "",
			name: challenge.name,
			pinned: row.pinned,
			progress: Math.max(0, Math.floor(row.progress)),
			setId: String(set._id),
			setName: set.name,
		})),
	};
}

/* ----------------------------------- pin ----------------------------------- */

export async function applyPin(
	ctx: EventCtx,
	payload: z.infer<(typeof challengesPin)["payload"]>
) {
	// A pin is tracking on the side panel (#748): one list with the rest.
	const done = await setTracked(
		ctx,
		{ id: payload.userChallengeId, kind: "challenge" },
		payload.pinned
	);
	return { pinned: done.tracked, userChallengeId: payload.userChallengeId };
}

/* --------------------------------- counters -------------------------------- */

/** Legacy set-bonus rule (T_CheckChallengeSet): requirement 0 = all, n = exactly n completed. */
export function setBonusReached(
	requirement: number,
	completed: number,
	total: number
): boolean {
	if (requirement < 0) {
		return false;
	}
	return requirement === 0 ? completed === total : completed === requirement;
}

/**
 * The Titan Plus months of a set bonus, paid once per user and set (the
 * marker on the user's challenge state). Returns the reward line for the
 * notice, null when nothing was paid.
 */
async function payPlusBonus(
	ctx: EventCtx,
	userId: Id,
	set: { _id: Id; name: string },
	months: number
): Promise<{ label: string; quality: string } | null> {
	if (months <= 0) {
		return null;
	}
	const marked = await ChallengeUserStateModel.updateOne(
		{ plusSetIds: { $ne: set._id }, userId },
		{ $addToSet: { plusSetIds: set._id } },
		{ session: ctx.session }
	);
	if (marked.modifiedCount !== 1) {
		return null;
	}
	const label = plusMonthsLabel(months);
	const until = await extendPlus(userId, months * PLUS_MONTH_MS, ctx.session);
	await notifyPlusGift(
		userId,
		until,
		`Completing the ${set.name} campaign contract gave you ${label}.`,
		ctx.session
	);
	return { label, quality: "Unique" };
}

/** What a completion needs of the player's active row. */
export interface CompletableRow {
	challenge: { _id: Id; name: string; points: number };
	row: { _id: Id };
	set: { _id: Id; name: string };
}

/**
 * Completes an active challenge: its rewards, the set bonus when it was the
 * last one, and the notice to the player (`steamId`: the acting player unless
 * a server event completes it for others, like an MvM mission goal).
 */
export async function completeChallenge(
	ctx: EventCtx,
	userId: Id,
	entry: CompletableRow,
	steamId = ctx.steamId
): Promise<void> {
	const { challenge, row, set } = entry;
	// Serialise completions of one user (set-bonus counts must see each other).
	await ChallengeUserStateModel.updateOne(
		{ userId },
		{ $inc: { version: 1 }, $setOnInsert: { userId } },
		{ session: ctx.session, upsert: true }
	);
	const claimed = await UserChallengeModel.updateOne(
		{ _id: row._id, status: "active" },
		{
			$set: {
				completedAt: ctx.occurredAt,
				progress: challenge.points,
				status: "completed",
			},
		},
		{ session: ctx.session }
	);
	if (claimed.modifiedCount !== 1) {
		return;
	}
	const rewardRows = await ChallengeRewardModel.find(
		{ challengeId: challenge._id },
		{ itemId: 1, quantity: 1 },
		{ session: ctx.session }
	).lean();
	const setDoc = await ChallengeSetModel.findById(
		set._id,
		{ plusMonths: 1, rewardRequirement: 1, rewardsFrom: 1 },
		{ session: ctx.session }
	).lean();
	const player = { steamId, userId };
	// Items a host gave are in a pot of their own, one per reward (#1496).
	const held = Boolean(setDoc?.rewardsFrom);
	const rewards = await payRewards(ctx, player, rewardRows, {
		name: challenge.name,
		pot: held ? taskPot(challenge._id) : null,
		reason: "challenges.completed",
	});

	const [completed, total] = await Promise.all([
		UserChallengeModel.countDocuments(
			{ setId: set._id, status: "completed", userId },
			{ session: ctx.session }
		),
		ChallengeModel.countDocuments({ setId: set._id }, { session: ctx.session }),
	]);
	let bonus: {
		name: string;
		rewards: NoticeReward[];
	} | null = null;
	if (setBonusReached(setDoc?.rewardRequirement ?? -1, completed, total)) {
		const setRows = await ChallengeSetRewardModel.find(
			{ setId: set._id },
			{ itemId: 1, quantity: 1 },
			{ session: ctx.session }
		).lean();
		const setRewards = await payRewards(ctx, player, setRows, {
			name: set.name,
			pot: held ? finishPot(set._id) : null,
			reason: "challenges.setCompleted",
		});
		const plus = await payPlusBonus(ctx, userId, set, setDoc?.plusMonths ?? 0);
		bonus = {
			name: set.name,
			rewards: [...setRewards, ...(plus ? [plus] : [])],
		};
	}
	ctx.notice(steamId, "challenges.completed", {
		name: challenge.name,
		rewards,
		set: bonus,
		setName: set.name,
		userChallengeId: String(row._id),
	});
}

/** `challenge:<userChallengeId>` handler. */
export async function applyChallengeCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const userId = ctx.userId as Id;
	const steamId = ctx.steamId as string;
	const ignored: string[] = [];
	const { modules, rows } = await activeRows(
		userId,
		ctx.occurredAt,
		{
			id: ctx.server._id,
			map: await counterMap(ctx),
			tags: ctx.server.tags,
		},
		ctx.session
	);
	const byId = new Map(rows.map((r, i) => [String(r.row._id), { i, r }]));
	let touched = false;
	const hot: [string, number][] = [];
	// Progress writes go out in one bulkWrite (was one updateOne per entry).
	// They are flushed before each completion and at the end, so the writes
	// reach the database in the same order as before.
	let pending: { _id: Id; progress: number }[] = [];
	const flush = async () => {
		if (pending.length === 0) {
			return;
		}
		const writes = pending;
		pending = [];
		await UserChallengeModel.bulkWrite(
			writes.map(({ _id, progress }) => ({
				updateOne: {
					filter: { _id, status: "active" },
					update: { $set: { progress } },
				},
			})),
			{ ordered: true, session: ctx.session }
		);
	};
	const flushThenComplete = async (r: (typeof rows)[number]) => {
		await flush();
		await completeChallenge(ctx, userId, r);
	};
	for (const entry of entries) {
		const [id] = entry.parts;
		const found =
			entry.parts.length === 1 && isObjectId(id) ? byId.get(id) : undefined;
		if (!found) {
			ignored.push(entry.key);
			continue;
		}
		const { i, r } = found;
		const module = modules.get(String(r.challenge.lawModuleId)) ?? "";
		const goal = Math.max(0, Math.floor(r.challenge.points));
		const delta = clampDelta(
			ctx,
			entry.key,
			entry.delta,
			module,
			window,
			goalCap(ctx.server, module, goal)
		);
		const next = Math.min(goal, Math.floor(r.row.progress) + delta);
		if (next >= goal) {
			// biome-ignore lint/performance/noAwaitInLoops: completions are ordered in one transaction
			await flushThenComplete(r);
			touched = true;
			continue;
		}
		pending.push({ _id: r.row._id, progress: next });
		r.row.progress = next;
		hot.push([`challenges.items.${i}.progress`, next]);
	}
	await flush();
	if (touched) {
		// A completed item leaves the list: indexes shift, refetch the section.
		ctx.touch(steamId, "challenges");
	} else {
		for (const [path, value] of hot) {
			ctx.hot(steamId, path, value);
		}
	}
	return { ignored };
}
