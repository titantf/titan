// `contract:<runId>:<taskId>` counters: task progress or score CP of the
// contracts a player is on (x2 under a Contract Booster, a little more with a
// pet that is good at it, #1608). Several contracts
// count at the same time (#1858): one batch may name the tasks of many runs,
// and each run moves on its own, once per event. A run whose needed steps are
// done still counts the bonus steps that pay credits (#1795), until it is
// turned in or its time runs out. A side run that expired before its last
// points arrived counts those made in time (#2968).
import type { mongoose } from "@hype/db";
import { ContractRunModel } from "@hype/db";
import { CONTRACT_FEES, scoreHitCap } from "@hype/game-contract";

import {
	nextTaskStarts,
	taskCountsOn,
	taskWaits,
} from "../../player-contracts/targets";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import { petExtra, petTenths } from "../economy/pet-perks";
import { dealFrontLegendDamage } from "../presentation-gamemodes/legends";
import { clampDelta, goalCap, isObjectId, moduleCodes } from "./caps";
import { boostDelta, contractBoostFactor } from "./contract-booster";
import {
	type ContractInfo,
	type HeldRun,
	heldRuns,
	lateSideRuns,
	runClock,
	saveTaskProgress,
	singleRun,
	type TaskRow,
	tasksOf,
} from "./contract-info";
import { refuseTasks } from "./place-refusals";
import { playerJobsAllowed } from "./player-jobs";
import { bonusCentsOf, stepDone, stepsComplete } from "./steps";
import { weekMarkAt } from "./week-mark";

type Id = mongoose.Types.ObjectId;

interface RunProgress {
	changed: Set<number>;
	ignored: string[];
	progress: number[];
	score: number;
}

/** A score contract pays CP for every hit: its hit rate always applies. */
const paceOf = (info: ContractInfo, window: CounterWindow): CounterWindow =>
	info.scoreGoal > 0 ? { ...window, verified: false } : window;

/** Apply counter entries to the in-memory task progress / score (no writes). */
function accumulate(
	ctx: EventCtx,
	run: { _id: Id; score?: number | null },
	info: ContractInfo,
	tasks: TaskRow[],
	modules: Map<string, string>,
	entries: CounterEntryInput[],
	window: CounterWindow,
	grow: (n: number) => number
): RunProgress {
	const index = new Map(tasks.map((t, i) => [String(t._id), i]));
	const pace = paceOf(info, window);
	const out: RunProgress = {
		changed: new Set(),
		ignored: [],
		progress: tasks.map((t) => Math.max(0, Math.floor(t.progress ?? 0))),
		score: Math.max(0, Math.floor(run.score ?? 0)),
	};
	for (const entry of entries) {
		const [runId, taskId] = entry.parts;
		const ok =
			entry.parts.length === 2 &&
			runId === String(run._id) &&
			isObjectId(taskId);
		const i = ok ? index.get(taskId) : undefined;
		const task = i === undefined ? undefined : tasks[i];
		// A task limited to other servers (#1003) counts nothing here.
		// One that waits for the task before it (#1003) counts nothing yet.
		if (
			i === undefined ||
			!(task && taskCountsOn(task.data, ctx.server._id)) ||
			taskWaits(tasks, i, out.progress)
		) {
			out.ignored.push(entry.key);
			continue;
		}
		const goal = Math.max(0, Math.floor(task.goal ?? 0));
		const module = modules.get(String(task.lawModuleId)) ?? "";
		// Score hits are capped by the module's hit rate, task points by its cap
		// grown to the goal (#1128); a booster and a pet raise what is left.
		const cap =
			info.scoreGoal > 0
				? scoreHitCap(module)
				: goalCap(ctx.server, module, goal);
		const n = grow(clampDelta(ctx, entry.key, entry.delta, module, pace, cap));
		if (info.scoreGoal > 0) {
			// Each qualifying hit is worth the task's CP (legacy: score += task points).
			out.score = Math.min(info.scoreGoal, out.score + n * goal);
		} else {
			out.progress[i] = Math.min(goal, (out.progress[i] ?? 0) + n);
			out.changed.add(i);
		}
	}
	if (info.scoreGoal === 0) {
		out.score = out.progress.reduce((n, p) => n + p, 0);
	}
	return out;
}

function reportCompletion(
	ctx: EventCtx,
	run: { _id: Id; acceptedAt?: Date | null },
	info: ContractInfo,
	taskCount: number
) {
	const deadline = run.acceptedAt
		? runClock(run.acceptedAt, info).deadline
		: ctx.occurredAt;
	const secondsLeft = Math.floor(
		(deadline.getTime() - ctx.occurredAt.getTime()) / 1000
	);
	// Player jobs send no notice: the plugin turns it into finish_job* law
	// progress, and player jobs never count toward other objectives. The
	// touch below still moves the run to "complete" in the ConTracker.
	if (!info.player) {
		ctx.notice(ctx.steamId, "contracts.completed", {
			author: info.author,
			kind: info.scoreGoal > 0 ? "score" : "tasks",
			late: secondsLeft < -CONTRACT_FEES.overdueGraceSeconds,
			level: info.level,
			name: info.name,
			onTime: secondsLeft > 0,
			runId: String(run._id),
			taskCount,
		});
	}
	ctx.touch(ctx.steamId as string, "contracts");
}

/** Did these numbers finish a bonus that pays credits? */
const bonusEarned = (
	tasks: readonly TaskRow[],
	changed: ReadonlySet<number>,
	progress: readonly number[]
): boolean =>
	tasks.some(
		(t, i) =>
			changed.has(i) &&
			bonusCentsOf(t) > 0 &&
			!stepDone(t) &&
			stepDone({ goal: t.goal, progress: progress[i] })
	);

/**
 * Can this run still count something? A finished one only for the bonus steps
 * of a player contract, and only until its deadline: the same clock that
 * decides whether it is paid.
 */
const stillCounts = (ctx: EventCtx, { info, run }: HeldRun): boolean =>
	run.status === "active" ||
	(info.player && ctx.occurredAt <= runClock(run.acceptedAt, info).deadline);

/** Split the entries of a run: once it is finished, only a bonus that pays is open. */
function openEntries(
	run: HeldRun["run"],
	tasks: readonly TaskRow[],
	entries: CounterEntryInput[]
): { closed: string[]; open: CounterEntryInput[] } {
	if (run.status !== "complete") {
		return { closed: [], open: entries };
	}
	const paying = new Set(
		tasks.filter((t) => bonusCentsOf(t) > 0).map((t) => String(t._id))
	);
	const isOpen = (e: CounterEntryInput) => paying.has(e.parts[1] ?? "");
	return {
		closed: entries.filter((e) => !isOpen(e)).map((e) => e.key),
		open: entries.filter(isOpen),
	};
}

/** What a Contract Booster and a worn pet make of a counted number. */
async function growthOn(
	ctx: EventCtx,
	{ info, run }: HeldRun
): Promise<(n: number) => number> {
	const boost = await contractBoostFactor(ctx, run._id, Boolean(info.player));
	// Neither works on a player job: its author pays for the whole of it.
	const tenths = info.player
		? 0
		: await petTenths(ctx, ctx.userId, "contracts");
	return (n) => {
		const boosted = boostDelta(n, boost);
		return boosted + petExtra(boosted, tenths);
	};
}

/** Count the entries of one run. `paths`: where the game shows its progress. */
async function countRun(
	ctx: EventCtx,
	held: HeldRun,
	paths: readonly string[],
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<string[]> {
	const { info, run } = held;
	// A player job counts only where it may be paid: official servers, or
	// community ones once PLAYER_JOBS_COMMUNITY_ENABLED is on (#1174).
	if (info.player && !playerJobsAllowed(ctx.server)) {
		return entries.map((e) => e.key);
	}
	const steamId = ctx.steamId as string;
	const tasks = await tasksOf({ runId: run._id }, ctx.session);
	const { closed, open } = openEntries(run, tasks, entries);
	if (open.length === 0) {
		return closed;
	}
	const modules = await moduleCodes(
		tasks.map((t) => t.lawModuleId),
		ctx.session
	);
	const grow = await growthOn(ctx, held);
	const may = await refuseTasks(ctx, open, tasks, modules, window);
	const { changed, ignored, progress, score } = accumulate(
		ctx,
		run,
		info,
		tasks,
		modules,
		may.allowed,
		window,
		grow
	);
	ignored.push(...closed, ...may.refused);
	await saveTaskProgress(tasks, changed, progress, ctx.session);
	// A finished run stays as it is: `completedAt` decides whether it is paid.
	const complete =
		run.status !== "complete" &&
		(info.scoreGoal > 0
			? score >= info.scoreGoal
			: stepsComplete(tasks, progress));
	const counted = ignored.length < entries.length;
	// Always written: concurrent counter batches of one run conflict on this document.
	await ContractRunModel.updateOne(
		{ _id: run._id, status: run.status },
		{
			$set: {
				score,
				...(counted
					? {
							lastProgressAt: ctx.occurredAt,
							...weekMarkAt(run, info, tasks, ctx.occurredAt),
						}
					: {}),
				...(complete
					? { completedAt: ctx.occurredAt, status: "complete" }
					: {}),
			},
		},
		{ session: ctx.session }
	);
	if (complete) {
		reportCompletion(ctx, run, info, tasks.length);
		if (!info.player) {
			await dealFrontLegendDamage(ctx, "finish_contract", 1);
		}
		return ignored;
	}
	// The next task starts now: the game needs its rule, not only new numbers.
	// So does a bonus that is done: its reward line changes (contract-section.ts).
	if (
		nextTaskStarts(tasks, progress) ||
		bonusEarned(tasks, changed, progress)
	) {
		ctx.touch(steamId, "contracts");
		return ignored;
	}
	for (const path of paths) {
		ctx.hot(steamId, `${path}.score`, score);
		for (const i of changed) {
			ctx.hot(steamId, `${path}.tasks.${i}.progress`, progress[i] ?? 0);
		}
	}
	return ignored;
}

/** `contract:<runId>:<taskId>` handler. */
export async function applyContractCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	window: CounterWindow
): Promise<{ ignored: string[] }> {
	const held = ctx.userId ? await heldRuns(ctx.userId as Id, ctx.session) : [];
	const single = singleRun(held);
	const byRun = Map.groupBy(entries, (entry) => entry.parts[0] ?? "");
	const ignored: string[] = [];
	for (const [index, one] of held.entries()) {
		const runId = String(one.run._id);
		const own = byRun.get(runId);
		if (!(own && stillCounts(ctx, one))) {
			continue;
		}
		byRun.delete(runId);
		const paths = [
			...(one === single ? ["contracts.active"] : []),
			`contracts.list.${index}`,
		];
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one run after the other
		ignored.push(...(await countRun(ctx, one, paths, own, window)));
	}
	const late = ctx.userId
		? await lateSideRuns(
				ctx.userId as Id,
				[...byRun.keys()].filter(isObjectId),
				ctx.occurredAt,
				ctx.session
			)
		: [];
	for (const one of late) {
		const runId = String(one.run._id);
		const own = byRun.get(runId) ?? [];
		byRun.delete(runId);
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one run after the other
		ignored.push(...(await countRun(ctx, one, [], own, window)));
	}
	// Left over: another player's run, or one that is not running.
	for (const rest of byRun.values()) {
		ignored.push(...rest.map((e) => e.key));
	}
	return { ignored };
}
