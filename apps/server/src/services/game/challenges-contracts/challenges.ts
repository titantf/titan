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
import type { ChallengesSection, challengesPin } from "@hype/game-contract";
import type { z } from "zod";

import { fixRandomRewards } from "../../challenges/fixed-rewards";
import { ofOneMission } from "../../challenges/mvm-packs-data";
import { countsAtTime } from "../../challenges/newyear-show";
import { unescapeNewlines } from "../../challenges/rules";
import { addGuildXp } from "../../guilds/xp";
import { taskPot } from "../../item-rewards/campaign";
import { refuseIdleLaw } from "../core/idle-server";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
	SectionLoadCtx,
} from "../core/registry";
import { type ActiveRow, opensAtOf } from "./active-row";
import { activeRows, counterRows, listMoved } from "./active-rows";
import { challengeLaw } from "./bot-tasks";
import { noteFirstPoints } from "./campaign-proof";
import { clampDelta, goalCap, unix } from "./caps";
import {
	objectiveProgress,
	objectivesDone,
	sectionObjectives,
} from "./challenge-objectives";
import { targetsOf } from "./challenge-target";
import { stepViews } from "./first-steps-section";
import { isStepOnHold } from "./game-fit";
import { payWithinLimit } from "./limited-payout";
import { refuseByPlace } from "./place-refusals";
import { setTracked } from "./player-tracking";
import { sectionRewardLimit } from "./reward-limit";
import { snapshotMap } from "./session-map";
import { paySetBonus, setBonusReached } from "./set-bonus";

type Id = mongoose.Types.ObjectId;

/** The longest name the game keeps (`name[64]`), in bytes. */
const GAME_NAME_BYTES = 63;

/* --------------------------------- section --------------------------------- */

/** The rows of the list, with what the game shows of each step. */
async function sectionRows(ctx: SectionLoadCtx, userId: Id) {
	const map = await snapshotMap(ctx.server._id, ctx.steamId);
	const { modules, rows } = await activeRows(userId, new Date(), {
		id: ctx.server._id,
		map,
		tags: ctx.server.tags,
	});
	return { modules, rows, stepTexts: await stepViews(rows) };
}

export async function loadChallengesSection(
	ctx: SectionLoadCtx
): Promise<ChallengesSection> {
	if (!ctx.userId) {
		return { items: [] };
	}
	const [{ modules, rows, stepTexts }, limit] = await Promise.all([
		sectionRows(ctx, ctx.userId),
		sectionRewardLimit(ctx.userId, new Date()),
	]);
	return {
		...limit,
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
				...(ofOneMission(challenge.stepKey) && { mission: true }),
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

/** The player's steps of one pack, read once for a completion (#4611). */
async function packRows(ctx: EventCtx, userId: Id, setId: Id) {
	return await UserChallengeModel.find(
		{ setId, userId },
		{ challengeId: 1, fixedRewards: 1, status: 1 },
		{ session: ctx.session }
	).lean();
}

/**
 * Is the pack done, so its bonus is due? Steps on hold count on neither side.
 * `rows` are read after the claim, so the step that just finished is in them.
 */
async function packDone(
	ctx: EventCtx,
	setId: Id,
	rows: Awaited<ReturnType<typeof packRows>>,
	requirement: number
): Promise<boolean> {
	// A pack without a bonus: its steps say nothing more.
	if (requirement < 0) {
		return false;
	}
	const steps = await ChallengeModel.find(
		{ setId },
		{ "filter.gamemodes.any": 1 },
		{ session: ctx.session }
	).lean();
	const onHold = new Set(
		steps.filter((s) => isStepOnHold(s.filter)).map((s) => String(s._id))
	);
	const completed = rows.filter(
		(r) => r.status === "completed" && !onHold.has(String(r.challengeId))
	);
	return setBonusReached(
		requirement,
		completed.length,
		steps.length - onHold.size
	);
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
	const rows = await packRows(ctx, userId, set._id);
	const fixed = rows.some((r) => r.fixedRewards === true);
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

	const requirement = setDoc?.rewardRequirement ?? -1;
	const bonus = (await packDone(ctx, set._id, rows, requirement))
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

/**
 * The new points in the game, by their place in its list. `edges` is null when
 * an item was completed. A completed or ended item leaves the list: indexes
 * shift, so the game fetches it again.
 */
async function showPoints(
	ctx: EventCtx,
	hot: readonly [string, number][],
	edges: readonly number[] | null
): Promise<void> {
	const steamId = ctx.steamId as string;
	if (!edges || (hot.length > 0 && (await listMoved(ctx, edges)))) {
		ctx.touch(steamId, "challenges");
		return;
	}
	for (const [path, value] of hot) {
		ctx.hot(steamId, path, value);
	}
}

/** `challenge:<userChallengeId>[:<objective>]` handler. */
export async function applyChallengeCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const userId = ctx.userId as Id;
	const active = await counterRows(ctx, entries, window);
	const { map } = active;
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
	// One the game's list has no place for has nothing to show there.
	const show = (i: number, value: [string, number]) => {
		if (i < active.listed) {
			hot.push(value);
		}
	};
	// Progress writes go out in one bulkWrite at the end (#4611). A completion
	// waits for them only when its own row is in there: the points of its
	// objectives are saved while the row is still active.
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
		if (pending.some(({ _id }) => _id === r.row._id)) {
			await flush();
		}
		await completeChallenge(ctx, userId, r);
	};
	for (const entry of allowed) {
		const target = targetOf(entry);
		if (
			!(
				target &&
				countsAtTime(target.code, ctx.occurredAt, window.from) &&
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
			show(i, [`${path}.objectives.${n}.progress`, points[n] ?? 0]);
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
		show(i, [`${path}.progress`, row.progress]);
	}
	await flush();
	await showPoints(ctx, hot, touched ? null : active.edges);
	return { ignored };
}
