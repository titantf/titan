// Towers (legacy titan/casino/tower.sp, rows 161–162). The legacy plugin
// generated the bomb layout in memory; here the server owns the ladder: the
// layout of every row is derived from a seed committed at start
// (HMAC(serverSeed, `${runId}:${row}`)), so the plugin can never peek or
// replay, and every step is one exactly-once event.
import { GameTowerRunModel, ProfileModel } from "@hype/db";
import { rollInt } from "@hype/db/lib/fair";
import type {
	TowersCashoutPayload,
	TowersCashoutResult,
	TowersDifficulty,
	TowersStartPayload,
	TowersStartResult,
	TowersStepPayload,
	TowersStepResult,
} from "@hype/game-contract";
import {
	TOWERS_LUCKY_COINS,
	TOWERS_RULES,
	towersMultiplier,
	towersPayout,
	towersRows,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import {
	actor,
	commitSeed,
	eventSettlement,
	newObjectId,
	payCredits,
	takeStake,
} from "./common";
import { refundTowerRun } from "./escrow";

/** Bomb columns (1-based) of a row (0-based) of a run. */
export function rowBombs(
	difficulty: TowersDifficulty,
	serverSeed: string,
	clientSeed: string,
	row: number
): number[] {
	const { bombs, columns } = TOWERS_RULES[difficulty];
	const pickedColumn = rollInt(serverSeed, clientSeed, row, columns) + 1;
	if (bombs === 1) {
		// easy / medium: the rolled column is the bomb.
		return [pickedColumn];
	}
	// hard: the rolled column is the only safe staircase.
	return Array.from({ length: columns }, (_, i) => i + 1).filter(
		(c) => c !== pickedColumn
	);
}

function layoutOf(
	difficulty: TowersDifficulty,
	serverSeed: string,
	clientSeed: string,
	totalRows: number
) {
	return Array.from({ length: totalRows }, (_, row) => ({
		bombs: rowBombs(difficulty, serverSeed, clientSeed, row),
	}));
}

export async function applyTowersStart(
	ctx: EventCtx,
	p: TowersStartPayload
): Promise<TowersStartResult> {
	const me = actor(ctx);
	const { session } = ctx;
	// Starting again cancels the previous run (legacy "Your previous game session has
	// been cancelled"); its stake is refunded instead of being forfeited.
	const active = await GameTowerRunModel.findOne(
		{ status: "active", userId: me.userId },
		{ _id: 1 },
		{ session }
	).lean();
	const replaced = active
		? await refundTowerRun(
				eventSettlement(ctx),
				active._id,
				"replaced",
				ctx.occurredAt
			)
		: null;
	const profile = await ProfileModel.findOne(
		{ userId: me.userId },
		{ luckycoins: 1 },
		{ session }
	).lean<{ luckycoins?: number }>();
	if ((profile?.luckycoins ?? 0) < TOWERS_LUCKY_COINS) {
		ctx.reject(
			"NOT_ENOUGH_LUCKY_COINS",
			`Towers costs ${TOWERS_LUCKY_COINS} lucky coins`
		);
	}
	const runId = newObjectId();
	const seed = commitSeed(String(runId));
	const balances = await takeStake(
		eventSettlement(ctx, { runId: String(runId) }),
		me,
		p.stakeCents,
		TOWERS_LUCKY_COINS
	);
	ctx.hot(me.steamId, "wallet.luckycoins", balances.luckycoins);
	const totalRows = towersRows(p.difficulty, p.stakeCents);
	await GameTowerRunModel.create(
		[
			{
				_id: runId,
				...seed,
				cleared: 0,
				difficulty: p.difficulty,
				installId: ctx.install.installId,
				lastEventAt: ctx.occurredAt,
				luckyCoins: TOWERS_LUCKY_COINS,
				serverId: ctx.server._id,
				sessionId: ctx.sessionId ?? "",
				stakeCents: p.stakeCents,
				startEventId: ctx.eventId,
				startedAt: ctx.occurredAt,
				status: "active",
				steamId: me.steamId,
				totalRows,
				userId: me.userId,
			},
		],
		{ session }
	);
	ctx.audit({ runId: String(runId), stakeCents: p.stakeCents });
	const rules = TOWERS_RULES[p.difficulty];
	return {
		balanceCents: balances.credits,
		columns: rules.columns,
		difficulty: p.difficulty,
		luckyCoins: balances.luckycoins,
		multipliers: rules.multipliers.slice(0, totalRows),
		replacedRefundCents: replaced?.cents ?? 0,
		runId: String(runId),
		serverSeedHash: seed.serverSeedHash,
		stakeCents: p.stakeCents,
		totalRows,
	};
}

async function loadActiveRun(ctx: EventCtx, runId: string) {
	const me = actor(ctx);
	const run = await GameTowerRunModel.findOne(
		{ _id: runId, userId: me.userId },
		null,
		{ session: ctx.session }
	)
		.select("+serverSeed")
		.lean();
	if (!run) {
		return ctx.reject("RUN_NOT_FOUND", "Unknown towers run");
	}
	if (run.status !== "active") {
		ctx.reject("RUN_NOT_ACTIVE", "This towers run has ended");
	}
	return { me, run };
}

export async function applyTowersStep(
	ctx: EventCtx,
	p: TowersStepPayload
): Promise<TowersStepResult> {
	const { me, run } = await loadActiveRun(ctx, p.runId);
	const difficulty = run.difficulty as TowersDifficulty;
	if (p.column > TOWERS_RULES[difficulty].columns) {
		ctx.reject("INVALID_COLUMN", "This staircase does not exist");
	}
	const bombs = rowBombs(
		difficulty,
		run.serverSeed,
		run.clientSeed,
		run.cleared
	);
	const safe = !bombs.includes(p.column);
	const cleared = safe ? run.cleared + 1 : run.cleared;
	const finished = safe && cleared >= run.totalRows;
	const multiplier = towersMultiplier(difficulty, cleared);
	const payoutCents = finished ? towersPayout(run.stakeCents, multiplier) : 0;
	let status: TowersStepResult["status"] = "active";
	if (!safe) {
		status = "lost";
	} else if (finished) {
		status = "cashedOut";
	}
	const updated = await GameTowerRunModel.findOneAndUpdate(
		{ _id: run._id, cleared: run.cleared, status: "active" },
		{
			$push: { picks: p.column },
			$set: {
				cleared,
				lastEventAt: ctx.occurredAt,
				payoutCents,
				status,
				...(status === "active" ? {} : { endedAt: ctx.occurredAt }),
			},
		},
		{ session: ctx.session }
	).lean();
	if (!updated) {
		return ctx.retry("RUN_CHANGED", 500);
	}
	const s = eventSettlement(ctx, { runId: p.runId });
	const balanceCents = await payCredits(s, me, payoutCents);
	if (payoutCents > run.stakeCents) {
		ctx.budget("creditsOutCents", payoutCents - run.stakeCents);
	}
	ctx.audit({ cleared, runId: p.runId, status });
	return {
		balanceCents,
		cleared,
		column: p.column,
		layout:
			status === "active"
				? null
				: layoutOf(difficulty, run.serverSeed, run.clientSeed, run.totalRows),
		multiplier,
		payoutCents,
		rowBombs: bombs,
		runId: p.runId,
		safe,
		stakeCents: run.stakeCents,
		status,
		totalRows: run.totalRows,
	};
}

export async function applyTowersCashout(
	ctx: EventCtx,
	p: TowersCashoutPayload
): Promise<TowersCashoutResult> {
	const { me, run } = await loadActiveRun(ctx, p.runId);
	const difficulty = run.difficulty as TowersDifficulty;
	const multiplier = towersMultiplier(difficulty, run.cleared);
	const payoutCents = towersPayout(run.stakeCents, multiplier);
	const updated = await GameTowerRunModel.findOneAndUpdate(
		{ _id: run._id, cleared: run.cleared, status: "active" },
		{
			$set: {
				endedAt: ctx.occurredAt,
				lastEventAt: ctx.occurredAt,
				payoutCents,
				status: "cashedOut",
			},
		},
		{ session: ctx.session }
	).lean();
	if (!updated) {
		return ctx.retry("RUN_CHANGED", 500);
	}
	const balanceCents = await payCredits(
		eventSettlement(ctx, { runId: p.runId }),
		me,
		payoutCents
	);
	if (payoutCents > run.stakeCents) {
		ctx.budget("creditsOutCents", payoutCents - run.stakeCents);
	}
	ctx.audit({ cleared: run.cleared, payoutCents, runId: p.runId });
	return {
		balanceCents,
		cleared: run.cleared,
		difficulty,
		layout: layoutOf(difficulty, run.serverSeed, run.clientSeed, run.totalRows),
		multiplier,
		payoutCents,
		runId: p.runId,
		stakeCents: run.stakeCents,
	};
}
