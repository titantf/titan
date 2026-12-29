// `quest:` counters: progress, completion and the drop check of a window.
import { PlayerQuestModel } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import {
	lawModuleClass,
	QUEST_COUNTER_RATES,
	QUEST_DROP_KEY,
} from "@hype/game-contract";

import { refuseByPlace } from "../challenges-contracts/place-refusals";
import { refuseIdleLaw } from "../core/idle-server";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import { type BattlepassStatus, battlepassStatus } from "./battlepass";
import { completeQuest } from "./quest-complete";
import { dropCheck } from "./quest-drops";
import { isOver } from "./quest-expiry";
import {
	type ActiveQuest,
	hasPlusAt,
	isPaused,
	loadActive,
	QUEST_STATUS,
	type QuestOwner,
	visible,
} from "./quest-rows";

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
	/** New progress to save, by quest: together, after the last entry (#4611). */
	readonly progress: Map<string, ActiveQuest["pq"]>;
	readonly shown: ActiveQuest[];
	readonly window: CounterWindow;
}

/** Save the progress of the quests that are not done yet, in one write. */
async function saveProgress(ctx: EventCtx, run: ProgressRun): Promise<void> {
	if (run.progress.size === 0) {
		return;
	}
	await PlayerQuestModel.bulkWrite(
		[...run.progress.values()].map((pq) => ({
			updateOne: {
				filter: { _id: pq._id, status: QUEST_STATUS.active },
				update: { $set: { progress: pq.progress } },
			},
		})),
		{ ordered: true, session: ctx.session }
	);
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
	// Made before its time ran out and sent just after: that still counts.
	if (isOver(active.pq, run.window.from)) {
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
	active.pq.progress = after;
	ctx.hot(run.owner.steamId, `quests.items.${index}.progress`, after);
	if (after < goal) {
		run.progress.set(id, active.pq);
	} else {
		// Its last progress is saved with the completion itself.
		run.progress.delete(id);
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
		const active = await loadActive(owner, ctx.session);
		const member = await hasPlusAt(owner, ctx.occurredAt, ctx.session);
		const paused = new Set(
			active.filter((a) => isPaused(a, member)).map((a) => String(a.pq._id))
		);
		if (progressEntries.some(({ parts }) => paused.has(parts[0] ?? ""))) {
			// Titan+ ended and the game still counts it: it reads its list again.
			ctx.touch(owner.steamId, "quests");
		}
		const run: ProgressRun = {
			bp: null,
			clamped: false,
			owner,
			progress: new Map(),
			shown: visible(active, member),
			window,
		};
		const questOf = ({ parts }: CounterEntryInput) =>
			run.shown.find((s) => String(s.pq._id) === parts[0]);
		const paid = refuseIdleLaw(
			ctx,
			"quests",
			progressEntries,
			(entry) => questOf(entry)?.code
		);
		const { allowed, refused } = await refuseByPlace(
			ctx,
			"quests",
			paid.allowed,
			window,
			(entry) => {
				const held = questOf(entry);
				return held && { code: held.code, filter: held.quest?.filter };
			}
		);
		ignored.push(...paid.refused, ...refused);
		for (const e of allowed) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered writes
			if (!(await applyQuestEntry(ctx, run, e))) {
				ignored.push(e.key);
			}
		}
		// Before the drop check, which reads the quests again.
		await saveProgress(ctx, run);
		if (run.clamped) {
			ctx.audit({ clamped: true, questClamped: true });
		}
	}
	await dropCheck(ctx, owner, ctx.occurredAt);
	return { ignored };
}
