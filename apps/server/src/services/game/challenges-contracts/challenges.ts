// Challenges (legacy titan/challenge/{function,pin,timer,menu}.sp):
// - `challenges` snapshot section (≤ 96 active challenges of live sets);
// - `challenges.pin`;
// - `challenge:<userChallengeId>[:<objective>]` counters: progress capped at
//   the goal, completion + rewards + set bonus in the event transaction
//   (several objectives: ./challenge-objectives.ts).
// `GET /challenges/catalog` is in ./challenge-catalog.ts.
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";
import {
	type ChallengesSection,
	type challengesPin,
	MAX_GAME_CHALLENGES,
} from "@hype/game-contract";
import type { z } from "zod";

import {
	fixRandomRewards,
	hasFixedRewards,
} from "../../challenges/fixed-rewards";
import { countsAtTime } from "../../challenges/newyear-show";
import { isLive, unescapeNewlines, unlockTime } from "../../challenges/rules";
import { addGuildXp } from "../../guilds/xp";
import { taskPot } from "../../item-rewards/campaign";
import { refuseIdleLaw } from "../core/idle-server";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import {
	type ActiveRow,
	CHALLENGE_FIELDS,
	opensAtOf,
	ROW_FIELDS,
	SET_FIELDS,
} from "./active-row";
import { challengeLaw } from "./bot-tasks";
import { noteFirstPoints } from "./campaign-proof";
import { clampDelta, goalCap, isObjectId, moduleCodes, unix } from "./caps";
import {
	lawModulesOf,
	objectiveProgress,
	objectivesDone,
	sectionObjectives,
} from "./challenge-objectives";
import { targetsOf } from "./challenge-target";
import { stepViews } from "./first-steps-section";
import {
	type GameServerAt,
	isStepOnHold,
	keepForServer,
	STEP_IN_PLAY,
	STEP_ON_HOLD,
} from "./game-fit";
import { payWithinLimit } from "./limited-payout";
import { modesOnMap } from "./map-modes";
import { refuseByPlace } from "./place-refusals";
import { setTracked } from "./player-tracking";
import { sectionRewardLimit } from "./reward-limit";
import { counterMap, snapshotMap } from "./session-map";
import { paySetBonus, setBonusReached } from "./set-bonus";

type Id = mongoose.Types.ObjectId;

/** The longest name the game keeps (`name[64]`), in bytes. */
const GAME_NAME_BYTES = 63;

/* --------------------------------- section --------------------------------- */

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
 * was sent. A website play has no list: `only` names the rows it adds to, so
 * that a player who holds more than the game takes still gets them (#2046).
 */
async function activeRows(
	userId: Id,
	now: Date,
	server: GameServerAt & { id: unknown },
	session?: mongoose.ClientSession,
	only?: readonly string[]
): Promise<ActiveRows> {
	const opts = session ? { session } : {};
	const rows = await UserChallengeModel.find(
		{ ...(only && { _id: { $in: only } }), status: "active", userId },
		ROW_FIELDS,
		opts
	).lean();
	if (rows.length === 0) {
		return { modules: new Map(), rows: [] };
	}
	const [challenges, sets] = await Promise.all([
		ChallengeModel.find(
			{ _id: { $in: rows.map((r) => r.challengeId) } },
			CHALLENGE_FIELDS,
			opts
		).lean(),
		ChallengeSetModel.find(
			{ _id: { $in: [...new Set(rows.map((r) => String(r.setId)))] } },
			SET_FIELDS,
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
			// Nobody can finish it: the game never lists it (#2000).
			!isStepOnHold(challenge.filter) &&
			unlockTime(challenge.unlockAt) <= now.getTime() &&
			isLive(set, now) &&
			countsOn(set, server.id)
		) {
			out.push({
				challenge: challenge as ActiveRow["challenge"],
				row: {
					_id: row._id,
					fixedRewards: row.fixedRewards,
					objectiveProgress: row.objectiveProgress,
					pinned: row.pinned,
					progress: row.progress,
					receivedAt: row.receivedAt,
					setId: row.setId,
				},
				set: set as ActiveRow["set"],
			});
		}
	}
	const modules = await moduleCodes(
		out.flatMap((r) => lawModulesOf(r.challenge)),
		session
	);
	const byName = (a: ActiveRow, b: ActiveRow) =>
		a.challenge.name.localeCompare(b.challenge.name) ||
		String(a.row._id).localeCompare(String(b.row._id));
	const kept =
		out.length > MAX_GAME_CHALLENGES
			? keepForServer(
					out,
					modules,
					{ ...server, modes: await modesOnMap(server) },
					byName,
					MAX_GAME_CHALLENGES
				)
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
	const now = new Date();
	const { modules, rows } = await activeRows(ctx.userId, now, {
		id: ctx.server._id,
		map,
		tags: ctx.server.tags,
	});
	const stepTexts = await stepViews(rows);
	return {
		...(await sectionRewardLimit(ctx.userId, now)),
		items: rows.map(({ challenge, row, set }) => {
			const module = modules.get(String(challenge.lawModuleId)) ?? "";
			const law = challengeLaw(challenge, module, GAME_NAME_BYTES);
			return {
				...sectionObjectives(
					challenge,
					row.objectiveProgress,
					modules,
					GAME_NAME_BYTES
				),
				categoryId: String(set.categoryId),
				challengeId: String(challenge._id),
				expiresAt: unix(set.expiresAt),
				...(law.description && {
					// The game drops a line break: the words around it would touch.
					task: unescapeNewlines(law.description).replaceAll("\n", " "),
				}),
				...stepTexts.get(String(row._id)),
				filter: law.filter,
				goal: Math.max(0, Math.floor(challenge.points)),
				id: String(row._id),
				module,
				name: law.name,
				pinned: row.pinned,
				progress: Math.max(0, Math.floor(row.progress)),
				setId: String(set._id),
				setName: set.name,
			};
		}),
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
	await addGuildXp(
		{ at: ctx.occurredAt, id: row._id, source: "challenge", userId },
		ctx.session
	);
	// Unlocked with gems: it pays no random item (#1770).
	const fixed = await hasFixedRewards(userId, set._id, ctx.session);
	const rewardRows = await ChallengeRewardModel.find(
		{ challengeId: challenge._id },
		{ itemId: 1, quantity: 1 },
		{ session: ctx.session }
	).lean();
	const setDoc = await ChallengeSetModel.findById(
		set._id,
		{ newPlayersOnly: 1, plusMonths: 1, rewardRequirement: 1, rewardsFrom: 1 },
		{ session: ctx.session }
	).lean();
	const player = { steamId, userId };
	// Items a host gave are in a pot of their own, one per reward (#1496).
	const held = Boolean(setDoc?.rewardsFrom);
	const rowsPaid = fixed
		? await fixRandomRewards(rewardRows, () => "", ctx.session)
		: rewardRows;
	// Over the limit staff set (#219) it is done, but never paid.
	const { limited, rewards } = await payWithinLimit(
		ctx,
		player,
		row._id,
		rowsPaid,
		{
			earned: {
				id: String(set._id),
				kind: "challenge",
				name: challenge.name,
			},
			name: challenge.name,
			pot: held ? taskPot(challenge._id) : null,
			reason: "challenges.completed",
			unlimited: Boolean(setDoc?.newPlayersOnly),
		}
	);

	const onHold = await ChallengeModel.find(
		{ ...STEP_ON_HOLD, setId: set._id },
		{ _id: 1 },
		{ session: ctx.session }
	).lean();
	const [completed, total] = await Promise.all([
		UserChallengeModel.countDocuments(
			{
				challengeId: { $nin: onHold.map((step) => step._id) },
				setId: set._id,
				status: "completed",
				userId,
			},
			{ session: ctx.session }
		),
		ChallengeModel.countDocuments(
			{ ...STEP_IN_PLAY, setId: set._id },
			{ session: ctx.session }
		),
	]);
	const requirement = setDoc?.rewardRequirement ?? -1;
	const bonus = setBonusReached(requirement, completed, total)
		? await paySetBonus(ctx, player, set, {
				fixed,
				held,
				plusMonths: setDoc?.plusMonths ?? 0,
			})
		: null;
	ctx.notice(steamId, "challenges.completed", {
		...(limited && { limited }),
		name: challenge.name,
		rewards,
		set: bonus,
		userChallengeId: String(row._id),
	});
}

/** The rows a website play adds to; undefined on a game server (`activeRows`). */
const namedRows = (ctx: EventCtx, entries: readonly CounterEntryInput[]) =>
	ctx.origin === "site"
		? entries.map(({ parts }) => parts[0]).filter(isObjectId)
		: undefined;

/** `challenge:<userChallengeId>[:<objective>]` handler. */
export async function applyChallengeCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const userId = ctx.userId as Id;
	const steamId = ctx.steamId as string;
	const map = await counterMap(ctx);
	const active = await activeRows(
		userId,
		ctx.occurredAt,
		{ id: ctx.server._id, map, tags: ctx.server.tags },
		ctx.session,
		namedRows(ctx, entries)
	);
	const targetOf = targetsOf(active.rows, active.modules);
	const paid = refuseIdleLaw(
		ctx,
		"challenges",
		entries,
		(entry) => targetOf(entry)?.code
	);
	const { allowed, refused } = await refuseByPlace(
		ctx,
		"challenges",
		paid.allowed,
		window,
		(entry) => {
			const target = targetOf(entry);
			return target && { code: target.code, filter: target.filter() };
		}
	);
	const ignored = [...paid.refused, ...refused];
	let touched = false;
	const hot: [string, number][] = [];
	// Progress writes go out in one bulkWrite, flushed before each completion
	// and at the end, so they reach the database in order.
	let pending: {
		_id: Id;
		set: { objectiveProgress?: number[]; progress: number };
	}[] = [];
	// Done in this batch: what else comes in for them has nothing to add to.
	const finished = new Set<ActiveRow>();
	const flush = async () => {
		if (pending.length === 0) {
			return;
		}
		const writes = pending;
		pending = [];
		await UserChallengeModel.bulkWrite(
			writes.map(({ _id, set }) => ({
				updateOne: {
					filter: { _id, status: "active" },
					update: { $set: set },
				},
			})),
			{ ordered: true, session: ctx.session }
		);
	};
	const flushThenComplete = async (r: ActiveRow) => {
		await flush();
		await completeChallenge(ctx, userId, r);
	};
	for (const entry of allowed) {
		const target = targetOf(entry);
		if (
			!(
				target &&
				countsAtTime(target.code, ctx.occurredAt) &&
				// The step for the next day (#2089): nothing counts before it opens.
				opensAtOf(target.r) <= ctx.occurredAt.getTime()
			)
		) {
			ignored.push(entry.key);
			continue;
		}
		const { code, goal, i, n, r } = target;
		if (finished.has(r)) {
			continue;
		}
		const { challenge, row } = r;
		const delta = clampDelta(
			ctx,
			entry.key,
			entry.delta,
			code,
			window,
			goalCap(ctx.server, code, goal)
		);
		const path = `challenges.items.${i}`;
		let needed = goal;
		if (n === null) {
			if (row.progress <= 0) {
				noteFirstPoints(ctx, map, challenge, delta);
			}
			row.progress = Math.min(goal, Math.floor(row.progress) + delta);
		} else {
			const points = objectiveProgress(challenge, row.objectiveProgress);
			points[n] = Math.min(goal, (points[n] ?? 0) + delta);
			row.objectiveProgress = points;
			row.progress = objectivesDone(challenge, points);
			needed = Math.max(1, challenge.points);
			// Kept when it completes too: the page shows what "any one" was.
			pending.push({
				_id: row._id,
				set: { objectiveProgress: points, progress: row.progress },
			});
			hot.push([`${path}.objectives.${n}.progress`, points[n] ?? 0]);
		}
		if (row.progress >= needed) {
			finished.add(r);
			// biome-ignore lint/performance/noAwaitInLoops: completions are ordered in one transaction
			await flushThenComplete(r);
			touched = true;
			continue;
		}
		if (n === null) {
			pending.push({ _id: row._id, set: { progress: row.progress } });
		}
		hot.push([`${path}.progress`, row.progress]);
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
