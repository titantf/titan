// Tasks the website counts by itself (titantf/titan#989, #2592): something the
// player did advances their contract tasks and Campaign challenges whose Titan
// Law module has one of the caller's codes, in the transaction of what they
// did, through the same `contract:` / `challenge:` counter handlers the game
// servers feed (progress capped at the goal, completion and rewards there).
// Arcade plays come from ../arcade/arcade-tasks.ts, pets from ./pet-tasks.ts.
//
// Anti-abuse: what a code may add per UTC day is capped on the player's `daily`
// totals (the same document and day as the arcade XP caps). Every contract the
// player is on counts it, once each (#1858). A website player who never joined
// a game server gets the challenges of the live Campaign sets that start on
// their own here (the `challenges-auto-start` job only sees players online in
// game); the rest of those sets follows when they join a server.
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

import {
	OBJECTIVE_FIELDS,
	objectiveGoal,
	objectiveProgress,
	objectivesOf,
} from "../game/challenges-contracts/challenge-objectives";
import { activeRuns } from "../game/challenges-contracts/contract-info";
import { utcDay } from "../game/core/counters";
import {
	type CounterEntryInput,
	type CounterWindow,
	type EventCtx,
	getCounterPrefixHandler,
} from "../game/core/registry";
import { startsOnItsOwn } from "./rules";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface SiteTaskRule {
	/** What a UTC day may add at most; null for a "reach" code. */
	dailyMax: number | null;
	/** Progress is the best value of one time, not a sum. */
	reach: boolean;
}

export interface SiteTaskEvent<Code extends string> {
	amount: number;
	code: Code;
}

export interface SiteTasks<Code extends string> {
	/**
	 * The moment it counts at in Campaigns, when that is not the context's; the
	 * daily limits and contracts always go by the context.
	 */
	countsAt?: Date;
	events: readonly SiteTaskEvent<Code>[];
	/** The key of a code's day total. */
	keyOf: (code: Code) => string;
	rules: Readonly<Record<Code, SiteTaskRule>>;
}

/** What the events add per code after today's caps; raises the day totals. */
async function allowedToday<Code extends string>(
	ctx: EventCtx,
	{ events, keyOf, rules }: SiteTasks<Code>
): Promise<Map<Code, number>> {
	const steamId = ctx.steamId as string;
	// The day `counters.delta` counts on too: a report that comes late must not
	// put the totals of today back to yesterday's.
	const day = utcDay(ctx.receivedAt);
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ daily: 1 },
		{ session: ctx.session }
	).lean<{ daily?: { day?: string; totals?: Record<string, number> } }>();
	const totals: Record<string, number> =
		state?.daily?.day === day ? { ...(state.daily.totals ?? {}) } : {};
	const out = new Map<Code, number>();
	let raised = false;
	for (const { amount, code } of events) {
		const { dailyMax } = rules[code];
		const today = Math.max(0, totals[keyOf(code)] ?? 0);
		const allowed =
			dailyMax === null ? amount : Math.min(amount, dailyMax - today);
		if (allowed <= 0) {
			continue;
		}
		out.set(code, allowed);
		if (dailyMax !== null) {
			totals[keyOf(code)] = today + allowed;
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

/** What one task of module `moduleId` at `progress` of `goal` gets. */
type DeltaOf = (moduleId: unknown, progress: number, goal: number) => number;

/** The delta for a task: the amount of its code, or what one time beat. */
function deltaBy<Code extends string>(
	codes: Map<string, Code>,
	amounts: Map<Code, number>,
	rules: SiteTasks<Code>["rules"]
): DeltaOf {
	return (moduleId, progress, goal) => {
		const code = codes.get(String(moduleId));
		const amount = code ? (amounts.get(code) ?? 0) : 0;
		if (!(code && rules[code].reach)) {
			return amount;
		}
		return Math.max(0, Math.min(goal, amount) - Math.max(0, progress));
	};
}

async function contractEntries(
	userId: Id,
	moduleIds: string[],
	deltaOf: DeltaOf,
	session: Session
): Promise<CounterEntryInput[]> {
	const runs = await activeRuns(userId, session);
	if (runs.length === 0) {
		return [];
	}
	const tasks = await ContractTaskModel.find(
		{
			lawModuleId: { $in: moduleIds },
			runId: { $in: runs.map((r) => r._id) },
		},
		{ goal: 1, lawModuleId: 1, progress: 1, runId: 1 },
		{ session }
	).lean();
	return tasks.flatMap((t) => {
		const delta = deltaOf(t.lawModuleId, t.progress ?? 0, t.goal ?? 0);
		const parts = [String(t.runId), String(t._id)];
		return delta > 0
			? [{ delta, key: `contract:${parts.join(":")}`, parts }]
			: [];
	});
}

interface CountedChallenge {
	_id: Id;
	setId: Id;
}

/**
 * Rows for the counted challenges of live, self-starting Campaign sets (in an
 * enabled category, needing no other set first) the player has none for.
 * A row the player has (active, done or disabled) is left as it is.
 */
async function startChallenges(
	ctx: EventCtx,
	userId: Id,
	challenges: CountedChallenge[]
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
				freeAt: 1,
				gemPrice: 1,
				newPlayersOnly: 1,
				tournamentId: 1,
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
	moduleIds: string[],
	deltaOf: DeltaOf
): Promise<CounterEntryInput[]> {
	const { session } = ctx;
	const ids = { $in: moduleIds };
	const challenges = await ChallengeModel.find(
		{ $or: [{ lawModuleId: ids }, { "objectives.lawModuleId": ids }] },
		{ ...OBJECTIVE_FIELDS, lawModuleId: 1, points: 1, setId: 1 },
		{ session }
	).lean();
	if (challenges.length === 0) {
		return [];
	}
	await startChallenges(ctx, userId, challenges);
	const byId = new Map(challenges.map((c) => [String(c._id), c]));
	const rows = await UserChallengeModel.find(
		{
			challengeId: { $in: challenges.map((c) => c._id) },
			status: "active",
			userId,
		},
		{ challengeId: 1, objectiveProgress: 1, progress: 1 },
		{ session }
	).lean();
	const entry = (
		moduleId: unknown,
		progress: number,
		goal: number,
		parts: string[]
	): CounterEntryInput[] => {
		const delta = deltaOf(moduleId, progress, goal);
		return delta > 0
			? [{ delta, key: `challenge:${parts.join(":")}`, parts }]
			: [];
	};
	return rows.flatMap((r) => {
		const challenge = byId.get(String(r.challengeId));
		if (!challenge) {
			return [];
		}
		const id = String(r._id);
		// Several objectives (#248): each counted one counts on its own.
		const objectives = objectivesOf(challenge);
		if (objectives.length > 0) {
			const points = objectiveProgress(challenge, r.objectiveProgress);
			return objectives.flatMap((objective, n) =>
				entry(objective.lawModuleId, points[n] ?? 0, objectiveGoal(objective), [
					id,
					String(n),
				])
			);
		}
		return entry(
			challenge.lawModuleId,
			r.progress ?? 0,
			challenge.points ?? 0,
			[id]
		);
	});
}

/**
 * Count what a player just did toward their contract tasks and Campaign
 * challenges, in the transaction of `ctx` (the website's or a game event's).
 */
export async function countSiteTasks<Code extends string>(
	ctx: EventCtx,
	tasks: SiteTasks<Code>
): Promise<void> {
	const { session, steamId } = ctx;
	const userId = ctx.userId as Id | null;
	if (!(userId && steamId) || tasks.events.length === 0) {
		return;
	}
	const modules = await LawModuleModel.find(
		{ code: { $in: tasks.events.map((e) => e.code) } },
		{ code: 1 },
		{ session }
	).lean();
	if (modules.length === 0) {
		return;
	}
	const amounts = await allowedToday(ctx, tasks);
	if (amounts.size === 0) {
		return;
	}
	const codes = new Map(modules.map((m) => [String(m._id), m.code as Code]));
	const moduleIds = [...codes.keys()];
	const deltaOf = deltaBy(codes, amounts, tasks.rules);
	// It is one moment, and its amounts are the server's own: the pace limits of
	// game servers would cut a 40,000 point run to 120 (#2046).
	const window: CounterWindow = {
		from: ctx.occurredAt,
		to: ctx.occurredAt,
		verified: true,
	};
	const contract = getCounterPrefixHandler("contract");
	if (contract) {
		const entries = await contractEntries(userId, moduleIds, deltaOf, session);
		if (entries.length > 0) {
			await contract(ctx, entries, window);
		}
	}
	const challenge = getCounterPrefixHandler("challenge");
	if (challenge) {
		const at = tasks.countsAt ?? ctx.occurredAt;
		const then: EventCtx = { ...ctx, occurredAt: at };
		const entries = await challengeEntries(then, userId, moduleIds, deltaOf);
		if (entries.length > 0) {
			await challenge(then, entries, { ...window, from: at, to: at });
		}
	}
}
