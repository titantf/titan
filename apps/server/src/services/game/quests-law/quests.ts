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
import {
	LawFilterSchema,
	lawModuleClass,
	QUEST_COUNTER_RATES,
	QUEST_DROP_KEY,
	QUESTS,
	type QuestItem,
	type QuestSummary,
	type QuestsSection,
	QuestsSectionSchema,
} from "@hype/game-contract";
import { setTracked } from "../challenges-contracts/player-tracking";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { type BattlepassStatus, battlepassStatus } from "./battlepass";
import { doableQuest, neverCounts } from "./outlive-quests";
import { completeQuest, settleFull } from "./quest-complete";
import {
	type ActiveQuest,
	isHard,
	loadActive,
	ownerFilter,
	QUEST_STATUS,
	type QuestOwner,
	questReward,
	visible,
} from "./quest-rows";

type Id = ObjectId | string;

const MS = 1000;

const unix = (d: Date | null | undefined) =>
	d ? Math.floor(d.getTime() / MS) : null;

const toId = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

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
		{ code: 1, questId: 1 },
		{ session }
	)
		.limit(5000)
		.lean<{ code: string; questId: ObjectId }[]>();
	const codes = new Map(defs.map((d) => [String(d.questId), d.code]));
	const codeOf = (id: ObjectId) => codes.get(String(id)) ?? "";
	const excluded = new Set(exclude.map(String));
	const ids = defs
		.map((d) => d.questId)
		.filter((id) => !excluded.has(String(id)));
	if (ids.length === 0) {
		return null;
	}
	const enabled = await QuestModel.find(
		{ _id: { $in: ids }, enabled: true, points: { $gt: 0 } },
		{ description: 1, filter: 1, points: 1, reward: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean<
			{
				_id: ObjectId;
				description?: string;
				filter?: unknown;
				points?: number;
				reward?: number;
			}[]
		>();
	const candidates = enabled.filter(
		(row) => !neverCounts(codeOf(row._id), row.filter)
	);
	if (candidates.length === 0) {
		return null;
	}
	const picked = pick(candidates);
	const q = doableQuest(codeOf(picked._id), picked);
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
 * Quests already at their goal complete first (`settleFull`), so a full one is
 * paid, not retired, and its slot is free for this drop.
 */
export async function dropCheck(
	ctx: EventCtx,
	owner: QuestOwner,
	at: Date
): Promise<DropResult> {
	const { session } = ctx;
	const result: DropResult = { dropped: 0, replaced: 0 };
	const all = await loadActive(owner, session);
	const settled = await settleFull(ctx, owner, all);
	const active = all.filter((a) => !settled.has(String(a.pq._id)));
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
	requireOwner(ctx);
	// A pin is tracking on the side panel (#748): one list with the rest.
	const done = await setTracked(
		ctx,
		{ id: payload.playerQuestId, kind: "quest" },
		payload.pinned
	);
	return { pinned: done.tracked, playerQuestId: payload.playerQuestId };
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
		return ctx.reject("NOT_FOUND", "Not one of your active daily contracts");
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
		return ctx.reject(
			"COOLDOWN",
			"You can replace one daily contract every 6 hours"
		);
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
		return ctx.reject(
			"NO_QUEST_AVAILABLE",
			"No daily contract fits this replacement"
		);
	}
	// A quest at its goal completes and pays; only an unfinished one is dropped.
	const settled = await settleFull(ctx, owner);
	if (!settled.has(String(current._id))) {
		await PlayerQuestModel.updateOne(
			{ _id: current._id, status: QUEST_STATUS.active },
			{ $set: { status: QUEST_STATUS.replaced } },
			{ session }
		);
	}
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
		return ctx.reject("NOT_FOUND", "Unknown daily contract");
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
