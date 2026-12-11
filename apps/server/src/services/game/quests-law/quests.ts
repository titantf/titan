// Quests (legacy `titan/quest/*`): the `quests` snapshot section, the
// server-side drop check, `quest:` counters (progress, completion, rewards),
// `quests.pin`, `quests.replace`, `quests.report` and `alterQuest` (Quest Alter
// consumable, exported for the store domain).
//
// PlayerQuest.status: 0 active, 1 completed, 2 retired (replaced by the drop
// check), 3 replaced by the player.
import {
	GameQuestDefModel,
	GameQuestStateModel,
	mongoose,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	QuestReportModel,
} from "@hype/db";
import { pick } from "@hype/db/lib/fair";
import { isObjectIdString } from "@hype/db/lib/text";
import type {
	QuestItem,
	QuestReward,
	QuestSummary,
	QuestsSection,
} from "@hype/game-contract";
import {
	LawFilterSchema,
	lawModuleClass,
	QUEST_COUNTER_RATES,
	QUEST_DROP_KEY,
	QUESTS,
	QuestsSectionSchema,
} from "@hype/game-contract";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import type { Reward } from "../core/rewards";
import type { ClientSession, ObjectId } from "../core/types";
import type { BattlepassStatus } from "./battlepass";
import { battlepassOpen, battlepassStatus } from "./battlepass";

type Id = ObjectId | string;

export const QUEST_STATUS = {
	active: 0,
	completed: 1,
	replaced: 3,
	retired: 2,
} as const;

const MS = 1000;

const unix = (d: Date | null | undefined) =>
	d ? Math.floor(d.getTime() / MS) : null;

const toId = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export interface QuestOwner {
	steamId: string;
	userId: ObjectId;
}

/** Legacy rows may carry only the SteamID64 (imported before the user signed in). */
const ownerFilter = (o: QuestOwner) => ({
	$or: [{ userId: o.userId }, { steamId: o.steamId }],
});

interface QuestLean {
	_id: ObjectId;
	description?: string | null;
	filter?: unknown;
	points?: number | null;
	reward?: number | null;
}

interface PlayerQuestLean {
	_id: ObjectId;
	pinned?: boolean | null;
	progress?: number | null;
	questId: ObjectId;
	receivedAt?: Date | null;
}

interface ActiveQuest {
	code: string;
	def: { retired: boolean; type: string } | null;
	pq: PlayerQuestLean;
	quest: QuestLean | null;
}

/** Active quests of a player, oldest first (the snapshot / hot-path order). */
async function loadActive(
	owner: QuestOwner,
	session?: ClientSession
): Promise<ActiveQuest[]> {
	const rows = await PlayerQuestModel.find(
		{ ...ownerFilter(owner), status: QUEST_STATUS.active },
		{ pinned: 1, progress: 1, questId: 1, receivedAt: 1 },
		{ session }
	)
		.sort({ receivedAt: 1, createdAt: 1, _id: 1 })
		.limit(50)
		.lean<PlayerQuestLean[]>();
	const questIds = [...new Set(rows.map((r) => String(r.questId)))];
	const [quests, defs] = await Promise.all([
		QuestModel.find(
			{ _id: { $in: questIds } },
			{ description: 1, filter: 1, points: 1, reward: 1 },
			{ session }
		).lean<QuestLean[]>(),
		GameQuestDefModel.find(
			{ questId: { $in: questIds } },
			{ code: 1, questId: 1, retired: 1, type: 1 },
			{ session }
		).lean<
			{ code: string; questId: ObjectId; retired?: boolean; type?: string }[]
		>(),
	]);
	const questById = new Map(quests.map((q) => [String(q._id), q]));
	const defById = new Map(defs.map((d) => [String(d.questId), d]));
	return rows.map((pq) => {
		const def = defById.get(String(pq.questId));
		return {
			code: def?.code ?? "",
			def: def ? { retired: def.retired ?? false, type: def.type ?? "" } : null,
			pq,
			quest: questById.get(String(pq.questId)) ?? null,
		};
	});
}

/** The (at most 5) quests the game shows and progresses. */
const visible = (active: ActiveQuest[]) =>
	active
		.filter((a) => a.quest && (a.quest.points ?? 0) > 0)
		.slice(0, QUESTS.maxActive);

const isHard = (q: QuestLean | null) => q?.reward === QUESTS.hardReward;

/**
 * Completion reward (legacy `T_CompleteQuest`): with an open battle pass,
 * 250 XP + `reward` BP XP only when `reward > 0` (a reward-0 quest paid
 * nothing); without one, `reward == 5` pays the normal tier and EVERY other
 * value (0, 7, 10, 15 …) the HARD tier (`StrEqual(sReward, "5")`).
 */
export function questReward(
	quest: QuestLean | null,
	bp: BattlepassStatus
): QuestReward {
	const reward = Math.trunc(quest?.reward ?? 0);
	if (battlepassOpen(bp)) {
		return reward > 0
			? { battlepassXp: reward, gems: 0, xp: QUESTS.battlepass.xp }
			: { battlepassXp: 0, gems: 0, xp: 0 };
	}
	const tier = reward === QUESTS.normalReward ? QUESTS.normal : QUESTS.hard;
	return { battlepassXp: 0, gems: tier.gems, xp: tier.xp };
}

const parseFilter = (raw: unknown) => {
	if (raw === null || raw === undefined) {
		return null;
	}
	const parsed = LawFilterSchema.safeParse(raw);
	return parsed.success ? parsed.data : null;
};

/** `quests` snapshot section (deterministic for a given stored state). */
export async function loadQuestsSection(
	owner: QuestOwner,
	profileStats: { questsCompleted?: number | null } | null | undefined,
	now = new Date()
): Promise<QuestsSection> {
	const [active, state, bp] = await Promise.all([
		loadActive(owner),
		GameQuestStateModel.findOne({ userId: owner.userId }).lean(),
		battlepassStatus(owner.userId, now),
	]);
	const items: QuestItem[] = visible(active).map(({ code, pq, quest }) => {
		const goal = Math.max(1, Math.trunc(quest?.points ?? 1));
		return {
			code,
			description: quest?.description ?? "",
			filter: parseFilter(quest?.filter),
			goal,
			hard: isHard(quest),
			id: String(pq._id),
			pinned: pq.pinned ?? false,
			progress: Math.min(goal, Math.max(0, Math.trunc(pq.progress ?? 0))),
			questId: String(pq.questId),
			receivedAt: unix(pq.receivedAt),
			reward: questReward(quest, bp),
		};
	});
	const lastDrop = state?.lastDropAt ?? null;
	const lastReplace = state?.lastReplaceAt ?? null;
	return QuestsSectionSchema.parse({
		completed: Math.max(0, Math.trunc(profileStats?.questsCompleted ?? 0)),
		items,
		lastCompletedAt: unix(state?.lastCompletedAt),
		milestone: state?.milestone ?? 0,
		nextDropAt: lastDrop
			? Math.floor(lastDrop.getTime() / MS) + QUESTS.dropIntervalSeconds
			: null,
		replaceAvailableAt: lastReplace
			? Math.floor(lastReplace.getTime() / MS) + QUESTS.replaceCooldownSeconds
			: null,
	});
}

/* ------------------------------- quest pool -------------------------------- */

/** A random enabled quest the player does not hold (optionally of a gamemode type). */
async function pickQuest(
	exclude: readonly ObjectId[],
	type: { eq?: string; ne?: string } | null,
	session: ClientSession
): Promise<{
	_id: ObjectId;
	description: string;
	points: number;
	reward: number;
} | null> {
	const defFilter: Record<string, unknown> = {
		code: { $ne: "" },
		retired: { $ne: true },
	};
	if (type?.eq !== undefined) {
		defFilter.type = type.eq;
	} else if (type?.ne !== undefined) {
		defFilter.type = { $ne: type.ne };
	}
	const defs = await GameQuestDefModel.find(
		defFilter,
		{ questId: 1 },
		{ session }
	)
		.limit(5000)
		.lean<{ questId: ObjectId }[]>();
	const excluded = new Set(exclude.map(String));
	const ids = defs
		.map((d) => d.questId)
		.filter((id) => !excluded.has(String(id)));
	if (ids.length === 0) {
		return null;
	}
	const candidates = await QuestModel.find(
		{ _id: { $in: ids }, enabled: true, points: { $gt: 0 } },
		{ description: 1, points: 1, reward: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean<
			{
				_id: ObjectId;
				description?: string;
				points?: number;
				reward?: number;
			}[]
		>();
	if (candidates.length === 0) {
		return null;
	}
	const q = pick(candidates);
	return {
		_id: q._id,
		description: q.description ?? "",
		points: q.points ?? 0,
		reward: q.reward ?? 0,
	};
}

async function insertQuest(
	owner: QuestOwner,
	questId: ObjectId,
	at: Date,
	session: ClientSession
): Promise<ObjectId> {
	const [doc] = await PlayerQuestModel.create(
		[
			{
				pinned: false,
				progress: 0,
				questId,
				receivedAt: at,
				status: QUEST_STATUS.active,
				steamId: owner.steamId,
				userId: owner.userId,
			},
		],
		{ session }
	);
	return doc?._id as ObjectId;
}

/* ------------------------------- drop check -------------------------------- */

export interface DropResult {
	dropped: number;
	replaced: number;
}

/**
 * Legacy `Timer_DropQuests` + `T_CheckQuests`: one new quest every 3 h while
 * fewer than 5 are active (`lastDropAt` only moves when a quest dropped, so a
 * completion frees a slot at the next check), and every active quest of a
 * retired definition is replaced. Idempotent: guarded by `lastDropAt`.
 */
export async function dropCheck(
	ctx: EventCtx,
	owner: QuestOwner,
	at: Date
): Promise<DropResult> {
	const { session } = ctx;
	const result: DropResult = { dropped: 0, replaced: 0 };
	const active = await loadActive(owner, session);
	const held = active.map((a) => a.pq.questId);
	let activeCount = active.length;
	for (const a of active) {
		if (!a.def?.retired) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential picks must not repeat a quest
		const next = await pickQuest(held, null, session);
		await PlayerQuestModel.updateOne(
			{ _id: a.pq._id, status: QUEST_STATUS.active },
			{ $set: { status: QUEST_STATUS.retired } },
			{ session }
		);
		activeCount -= 1;
		if (next) {
			await insertQuest(owner, next._id, at, session);
			held.push(next._id);
			activeCount += 1;
		}
		result.replaced += 1;
	}
	const state = await GameQuestStateModel.findOne(
		{ userId: owner.userId },
		{ lastDropAt: 1 },
		{ session }
	).lean<{ lastDropAt?: Date | null }>();
	const lastDropAt = state?.lastDropAt ?? null;
	const due =
		!lastDropAt ||
		at.getTime() - lastDropAt.getTime() >= QUESTS.dropIntervalSeconds * MS;
	if (due && activeCount < QUESTS.maxActive) {
		const next = await pickQuest(held, null, session);
		if (next) {
			const claimed = await GameQuestStateModel.updateOne(
				{ lastDropAt, userId: owner.userId },
				{
					$set: { lastDropAt: at, steamId: owner.steamId },
					$setOnInsert: { milestone: 0 },
				},
				{ session, upsert: !state }
			);
			if (claimed.modifiedCount + claimed.upsertedCount > 0) {
				await insertQuest(owner, next._id, at, session);
				result.dropped = 1;
			}
		}
	}
	if (result.dropped + result.replaced > 0) {
		ctx.touch(owner.steamId, "quests");
		ctx.notice(owner.steamId, "quests.dropped", result);
	}
	return result;
}

/* -------------------------------- counters --------------------------------- */

function clampFor(code: string, window: CounterWindow): number {
	const rate = QUEST_COUNTER_RATES[lawModuleClass(code)];
	const minutes =
		Math.max(0, window.to.getTime() - window.from.getTime()) / 60_000;
	return Math.floor(rate * minutes + rate);
}

async function completeQuest(
	ctx: EventCtx,
	owner: QuestOwner,
	a: ActiveQuest,
	goal: number,
	bp: BattlepassStatus
): Promise<void> {
	const { session } = ctx;
	const done = await PlayerQuestModel.updateOne(
		{ _id: a.pq._id, status: QUEST_STATUS.active },
		{
			$set: {
				completedAt: ctx.occurredAt,
				progress: goal,
				status: QUEST_STATUS.completed,
			},
		},
		{ session }
	);
	if (done.modifiedCount === 0) {
		return;
	}
	const profile = await ProfileModel.findOneAndUpdate(
		{ userId: owner.userId },
		{ $inc: { "stats.questsCompleted": 1 } },
		{ projection: { stats: 1 }, returnDocument: "after", session }
	).lean<{ stats?: { questsCompleted?: number } }>();
	ctx.hot(
		owner.steamId,
		"stats.questsCompleted",
		profile?.stats?.questsCompleted ?? 0
	);
	const state = await GameQuestStateModel.findOne(
		{ userId: owner.userId },
		{ milestone: 1 },
		{ session }
	).lean<{ milestone?: number }>();
	const milestone = ((state?.milestone ?? 0) + 1) % QUESTS.milestoneSize;
	await GameQuestStateModel.updateOne(
		{ userId: owner.userId },
		{
			$set: {
				lastCompletedAt: ctx.occurredAt,
				milestone,
				steamId: owner.steamId,
			},
			$setOnInsert: { lastDropAt: null, lastReplaceAt: null },
		},
		{ session, upsert: true }
	);
	const reward = questReward(a.quest, bp);
	const rewards: Reward[] =
		reward.xp > 0
			? [{ baseMilliXp: reward.xp * MS, kind: "xp", reason: "questCompleted" }]
			: [];
	if (reward.battlepassXp > 0) {
		rewards.push({ amount: reward.battlepassXp, kind: "battlepassXp" });
	}
	if (reward.gems > 0) {
		rewards.push({ amount: reward.gems, kind: "gems" });
	}
	const summary = await ctx.rewards.grant(owner.userId, rewards, {
		reason: "quests.completed",
	});
	ctx.touch(owner.steamId, "quests");
	ctx.notice(owner.steamId, "quests.completed", {
		battlepassXp: reward.battlepassXp,
		description: a.quest?.description ?? "",
		gems: reward.gems,
		hard: isHard(a.quest),
		milestone,
		playerQuestId: String(a.pq._id),
		questId: String(a.pq.questId),
		xp: summary.xp,
	});
}

interface ProgressRun {
	bp: BattlepassStatus | null;
	clamped: boolean;
	readonly owner: QuestOwner;
	readonly shown: ActiveQuest[];
	readonly window: CounterWindow;
}

/** One `quest:<playerQuestId>` entry; false when the key is ignored. */
async function applyQuestEntry(
	ctx: EventCtx,
	run: ProgressRun,
	entry: CounterEntryInput
): Promise<boolean> {
	const id = entry.parts[0] ?? "";
	const index = run.shown.findIndex((s) => String(s.pq._id) === id);
	const active = index >= 0 ? run.shown[index] : undefined;
	if (!(isObjectIdString(id) && entry.parts.length === 1 && active?.quest)) {
		return false;
	}
	const goal = Math.max(1, Math.trunc(active.quest.points ?? 1));
	const before = Math.max(0, Math.trunc(active.pq.progress ?? 0));
	let cap = Math.min(entry.delta, clampFor(active.code, run.window));
	if (run.window.allow) {
		const rate = QUEST_COUNTER_RATES[lawModuleClass(active.code)];
		cap = run.window.allow(entry.key, cap, rate, rate);
	}
	if (entry.delta > cap) {
		run.clamped = true;
	}
	const after = Math.min(goal, before + Math.min(entry.delta, cap));
	if (after === before && after < goal) {
		return true;
	}
	await PlayerQuestModel.updateOne(
		{ _id: active.pq._id, status: QUEST_STATUS.active },
		{ $set: { progress: after } },
		{ session: ctx.session }
	);
	active.pq.progress = after;
	ctx.hot(run.owner.steamId, `quests.items.${index}.progress`, after);
	if (after >= goal) {
		run.bp ??= await battlepassStatus(
			run.owner.userId,
			ctx.occurredAt,
			ctx.session
		);
		await completeQuest(ctx, run.owner, active, goal, run.bp);
	}
	return true;
}

/**
 * `quest:` prefix handler: `quest:<playerQuestId>` progress (capped at the goal
 * and by the module class), completion + rewards once; then the drop check
 * (`quest:drop` only triggers the check).
 */
export async function applyQuestCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const ignored: string[] = [];
	const { steamId, userId } = ctx;
	if (!(steamId && userId)) {
		return { ignored: entries.map((e) => e.key) };
	}
	const owner: QuestOwner = { steamId, userId };
	const progressEntries = entries.filter((e) => e.key !== QUEST_DROP_KEY);
	if (progressEntries.length > 0) {
		const run: ProgressRun = {
			bp: null,
			clamped: false,
			owner,
			shown: visible(await loadActive(owner, ctx.session)),
			window,
		};
		for (const e of progressEntries) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered writes
			if (!(await applyQuestEntry(ctx, run, e))) {
				ignored.push(e.key);
			}
		}
		if (run.clamped) {
			ctx.audit({ clamped: true, questClamped: true });
		}
	}
	await dropCheck(ctx, owner, ctx.occurredAt);
	return { ignored };
}

/* --------------------------------- events ---------------------------------- */

function requireOwner(ctx: EventCtx): QuestOwner {
	if (!(ctx.steamId && ctx.userId)) {
		return ctx.reject("PROFILE_NOT_FOUND");
	}
	return { steamId: ctx.steamId, userId: ctx.userId };
}

export async function pinQuest(
	ctx: EventCtx,
	payload: { pinned: boolean; playerQuestId: string }
) {
	const owner = requireOwner(ctx);
	const res = await PlayerQuestModel.updateOne(
		{
			...ownerFilter(owner),
			_id: toId(payload.playerQuestId),
			status: QUEST_STATUS.active,
		},
		{ $set: { pinned: payload.pinned } },
		{ session: ctx.session }
	);
	if (res.matchedCount === 0) {
		ctx.reject("NOT_FOUND", "Not one of your active quests");
	}
	if (res.modifiedCount > 0) {
		ctx.touch(owner.steamId, "quests");
	}
	return { pinned: payload.pinned, playerQuestId: payload.playerQuestId };
}

export async function replaceQuest(
	ctx: EventCtx,
	payload: { mode: "same" | "different"; playerQuestId: string }
): Promise<{
	quest: QuestSummary;
	replacedId: string;
	replaceAvailableAt: number;
}> {
	const owner = requireOwner(ctx);
	const { session } = ctx;
	const current = await PlayerQuestModel.findOne(
		{
			...ownerFilter(owner),
			_id: toId(payload.playerQuestId),
			status: QUEST_STATUS.active,
		},
		{ questId: 1 },
		{ session }
	).lean<{ _id: ObjectId; questId: ObjectId }>();
	if (!current) {
		return ctx.reject("NOT_FOUND", "Not one of your active quests");
	}
	const state = await GameQuestStateModel.findOne(
		{ userId: owner.userId },
		{ lastReplaceAt: 1 },
		{ session }
	).lean<{ lastReplaceAt?: Date | null }>();
	const last = state?.lastReplaceAt ?? null;
	if (
		last &&
		ctx.occurredAt.getTime() - last.getTime() <
			QUESTS.replaceCooldownSeconds * MS
	) {
		return ctx.reject("COOLDOWN", "You can replace one quest every 6 hours");
	}
	const def = await GameQuestDefModel.findOne(
		{ questId: current.questId },
		{ type: 1 },
		{ session }
	).lean<{ type?: string }>();
	const type = def?.type ?? "";
	const held = await PlayerQuestModel.find(
		{ ...ownerFilter(owner), status: QUEST_STATUS.active },
		{ questId: 1 },
		{ session }
	).lean<{ questId: ObjectId }[]>();
	const next = await pickQuest(
		held.map((h) => h.questId),
		payload.mode === "same" ? { eq: type } : { ne: type },
		session
	);
	if (!next) {
		return ctx.reject("NO_QUEST_AVAILABLE", "No quest fits this replacement");
	}
	await PlayerQuestModel.updateOne(
		{ _id: current._id, status: QUEST_STATUS.active },
		{ $set: { status: QUEST_STATUS.replaced } },
		{ session }
	);
	const id = await insertQuest(owner, next._id, ctx.occurredAt, session);
	await GameQuestStateModel.updateOne(
		{ userId: owner.userId },
		{
			$set: { lastReplaceAt: ctx.occurredAt, steamId: owner.steamId },
			$setOnInsert: { lastDropAt: null, milestone: 0 },
		},
		{ session, upsert: true }
	);
	ctx.touch(owner.steamId, "quests");
	const quest: QuestSummary = {
		description: next.description,
		goal: Math.max(1, Math.trunc(next.points)),
		hard: next.reward === QUESTS.hardReward,
		id: String(id),
		questId: String(next._id),
	};
	ctx.notice(owner.steamId, "quests.replaced", quest);
	return {
		quest,
		replaceAvailableAt:
			Math.floor(ctx.occurredAt.getTime() / MS) + QUESTS.replaceCooldownSeconds,
		replacedId: String(current._id),
	};
}

export async function reportQuest(
	ctx: EventCtx,
	payload: { message: string; questId: string }
): Promise<{ reportId: string }> {
	const owner = requireOwner(ctx);
	const quest = await QuestModel.exists({ _id: toId(payload.questId) }).session(
		ctx.session
	);
	if (!quest) {
		return ctx.reject("NOT_FOUND", "Unknown quest");
	}
	const [report] = await QuestReportModel.create(
		[
			{
				createdAt: ctx.occurredAt,
				description: payload.message,
				questId: toId(payload.questId),
				steamId: owner.steamId,
				userId: owner.userId,
			},
		],
		{ session: ctx.session }
	);
	return { reportId: String(report?._id) };
}

/**
 * Quest Alter consumable (exported for the store domain's `store.use`): resets
 * the replace cooldown (legacy `UPDATE user SET quest_lastreplace = 0`).
 */
export async function alterQuest(
	ctx: EventCtx,
	userId: Id
): Promise<{ replaceAvailableAt: null }> {
	const uid = toId(userId);
	const profile = await ProfileModel.findOne(
		{ userId: uid },
		{ steamId: 1 },
		{ session: ctx.session }
	).lean<{ steamId?: string }>();
	await GameQuestStateModel.updateOne(
		{ userId: uid },
		{
			$set: { lastReplaceAt: null },
			$setOnInsert: {
				lastDropAt: null,
				milestone: 0,
				steamId: profile?.steamId,
			},
		},
		{ session: ctx.session, upsert: true }
	);
	if (profile?.steamId) {
		ctx.touch(profile.steamId, "quests");
	}
	return { replaceAvailableAt: null };
}
