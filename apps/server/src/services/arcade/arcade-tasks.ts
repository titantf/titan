// Arcade tasks (titantf/titan#989): a validated skill-game play advances the
// player's contract tasks and Campaign challenges whose Titan Law module is an
// arcade code (@hype/contracts/arcade-tasks), in the play's own transaction,
// through the same `contract:` / `challenge:` counter handlers the game
// servers feed (progress capped at the goal, completion and rewards there).
//
// Anti-abuse: only plays the game's own server-side rule accepted get here
// (play-reward.ts), luck and gambling games add nothing, and what plays add
// per code is capped per UTC day on the player's `daily` totals (the same
// document and day as the arcade XP caps). The contract counted is the one the
// game counts (the newest active run). A website player who never joined a
// game server gets the arcade challenges of the live Campaign sets that start
// on their own here (the `challenges-auto-start` job only sees players online
// in game); the rest of those sets follows when they join a server.
import {
	ARCADE_TASK_RULES,
	type ArcadeTaskCode,
	type ArcadeTaskPlay,
	arcadeTaskAllowance,
	arcadeTaskEvents,
} from "@hype/contracts/arcade-tasks";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeRequirementModel,
	ChallengeSetModel,
	ContractTaskModel,
	GamePlayerStateModel,
	LawModuleModel,
	type mongoose,
	UserChallengeModel,
} from "@hype/db";

import { startsOnItsOwn } from "../challenges/rules";
import { trackedRun } from "../game/challenges-contracts/contract-booster";
import { utcDay } from "../game/core/counters";
import {
	type CounterEntryInput,
	type EventCtx,
	getCounterPrefixHandler,
} from "../game/core/registry";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const taskKey = (code: ArcadeTaskCode) => `arcade:task:${code}`;

/** What this play adds per code after today's caps; raises the day totals. */
async function allowedToday(
	ctx: EventCtx,
	play: ArcadeTaskPlay
): Promise<Map<ArcadeTaskCode, number>> {
	const steamId = ctx.steamId as string;
	const day = utcDay(ctx.occurredAt);
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ daily: 1 },
		{ session: ctx.session }
	).lean<{ daily?: { day?: string; totals?: Record<string, number> } }>();
	const totals: Record<string, number> =
		state?.daily?.day === day ? { ...(state.daily.totals ?? {}) } : {};
	const out = new Map<ArcadeTaskCode, number>();
	let raised = false;
	for (const { amount, code } of arcadeTaskEvents(play)) {
		const today = totals[taskKey(code)] ?? 0;
		const allowed = arcadeTaskAllowance(code, amount, today);
		if (allowed <= 0) {
			continue;
		}
		out.set(code, allowed);
		if (ARCADE_TASK_RULES[code].dailyMax !== null) {
			totals[taskKey(code)] = today + allowed;
			raised = true;
		}
	}
	if (raised) {
		await GamePlayerStateModel.updateOne(
			{ steamId },
			{
				$set: { daily: { day, totals }, userId: ctx.userId },
				$setOnInsert: { steamId },
			},
			{ session: ctx.session, upsert: true }
		);
	}
	return out;
}

/** The delta for a task at `progress` of `goal`: a sum, or the best of one play. */
function deltaFor(
	code: ArcadeTaskCode,
	amount: number,
	progress: number,
	goal: number
): number {
	if (!ARCADE_TASK_RULES[code].reach) {
		return amount;
	}
	return Math.max(0, Math.min(goal, amount) - Math.max(0, progress));
}

async function contractEntries(
	userId: Id,
	codes: Map<string, ArcadeTaskCode>,
	amounts: Map<ArcadeTaskCode, number>,
	session: Session
): Promise<CounterEntryInput[]> {
	const run = await trackedRun(userId, session);
	if (!run) {
		return [];
	}
	const tasks = await ContractTaskModel.find(
		{ lawModuleId: { $in: [...codes.keys()] }, runId: run._id },
		{ goal: 1, lawModuleId: 1, progress: 1 },
		{ session }
	).lean();
	return tasks.flatMap((t) => {
		const code = codes.get(String(t.lawModuleId));
		const amount = code ? (amounts.get(code) ?? 0) : 0;
		const delta = code
			? deltaFor(code, amount, t.progress ?? 0, t.goal ?? 0)
			: 0;
		const parts = [String(run._id), String(t._id)];
		return delta > 0
			? [{ delta, key: `contract:${parts.join(":")}`, parts }]
			: [];
	});
}

interface ArcadeChallenge {
	_id: Id;
	lawModuleId?: Id | null;
	setId: Id;
}

/**
 * Rows for the arcade challenges of live, self-starting Campaign sets (in an
 * enabled category, needing no other set first) the player has none for.
 * A row the player has (active, done or disabled) is left as it is.
 */
async function startArcadeChallenges(
	ctx: EventCtx,
	userId: Id,
	challenges: ArcadeChallenge[]
): Promise<void> {
	const { session } = ctx;
	const setIds = [...new Set(challenges.map((c) => String(c.setId)))];
	const [sets, needs, owned] = await Promise.all([
		ChallengeSetModel.find(
			{ _id: { $in: setIds }, enabled: true },
			{
				categoryId: 1,
				code: 1,
				enabled: 1,
				eventId: 1,
				expiresAt: 1,
				unlockAt: 1,
			},
			{ session }
		).lean(),
		ChallengeRequirementModel.find(
			{ setId: { $in: setIds } },
			{ setId: 1 },
			{ session }
		).lean(),
		UserChallengeModel.find(
			{ challengeId: { $in: challenges.map((c) => c._id) }, userId },
			{ challengeId: 1 },
			{ session }
		).lean(),
	]);
	const categories = await ChallengeCategoryModel.find(
		{ _id: { $in: sets.map((s) => s.categoryId) }, enabled: true },
		{ _id: 1 },
		{ session }
	).lean();
	const openCategory = new Set(categories.map((c) => String(c._id)));
	const gated = new Set(needs.map((r) => String(r.setId)));
	const open = new Set(
		sets
			.filter(
				(s) =>
					startsOnItsOwn(s, ctx.occurredAt) &&
					openCategory.has(String(s.categoryId)) &&
					!gated.has(String(s._id))
			)
			.map((s) => String(s._id))
	);
	const have = new Set(owned.map((r) => String(r.challengeId)));
	const missing = challenges.filter(
		(c) => open.has(String(c.setId)) && !have.has(String(c._id))
	);
	if (missing.length === 0) {
		return;
	}
	await UserChallengeModel.bulkWrite(
		missing.map((c) => ({
			updateOne: {
				filter: { challengeId: c._id, userId },
				update: {
					$setOnInsert: {
						completedAt: null,
						pinned: false,
						progress: 0,
						receivedAt: ctx.occurredAt,
						setId: c.setId,
						status: "active",
						steamId: ctx.steamId as string,
					},
				},
				upsert: true,
			},
		})),
		{ ordered: true, session }
	);
}

async function challengeEntries(
	ctx: EventCtx,
	userId: Id,
	codes: Map<string, ArcadeTaskCode>,
	amounts: Map<ArcadeTaskCode, number>
): Promise<CounterEntryInput[]> {
	const { session } = ctx;
	const challenges = await ChallengeModel.find(
		{ lawModuleId: { $in: [...codes.keys()] } },
		{ lawModuleId: 1, points: 1, setId: 1 },
		{ session }
	).lean();
	if (challenges.length === 0) {
		return [];
	}
	await startArcadeChallenges(ctx, userId, challenges);
	const byId = new Map(challenges.map((c) => [String(c._id), c]));
	const rows = await UserChallengeModel.find(
		{
			challengeId: { $in: challenges.map((c) => c._id) },
			status: "active",
			userId,
		},
		{ challengeId: 1, progress: 1 },
		{ session }
	).lean();
	return rows.flatMap((r) => {
		const challenge = byId.get(String(r.challengeId));
		const code = codes.get(String(challenge?.lawModuleId));
		const amount = code ? (amounts.get(code) ?? 0) : 0;
		const delta =
			code && challenge
				? deltaFor(code, amount, r.progress ?? 0, challenge.points ?? 0)
				: 0;
		const id = String(r._id);
		return delta > 0 ? [{ delta, key: `challenge:${id}`, parts: [id] }] : [];
	});
}

/**
 * Count one validated arcade play toward the player's contract and Campaign
 * arcade tasks, with the play's context (website or in-game farm event).
 */
export async function countArcadeTasks(
	ctx: EventCtx,
	play: ArcadeTaskPlay
): Promise<void> {
	const userId = ctx.userId as Id | null;
	const events = arcadeTaskEvents(play);
	if (!(userId && ctx.steamId) || events.length === 0) {
		return;
	}
	const modules = await LawModuleModel.find(
		{ code: { $in: events.map((e) => e.code) } },
		{ code: 1 },
		{ session: ctx.session }
	).lean();
	if (modules.length === 0) {
		return;
	}
	const codes = new Map(
		modules.map((m) => [String(m._id), m.code as ArcadeTaskCode])
	);
	const amounts = await allowedToday(ctx, play);
	if (amounts.size === 0) {
		return;
	}
	// One play is one moment: no counter window beyond the module's burst.
	const window = { from: ctx.occurredAt, to: ctx.occurredAt };
	const contract = getCounterPrefixHandler("contract");
	if (contract) {
		const entries = await contractEntries(userId, codes, amounts, ctx.session);
		if (entries.length > 0) {
			await contract(ctx, entries, window);
		}
	}
	const challenge = getCounterPrefixHandler("challenge");
	if (challenge) {
		const entries = await challengeEntries(ctx, userId, codes, amounts);
		if (entries.length > 0) {
			await challenge(ctx, entries, window);
		}
	}
}
