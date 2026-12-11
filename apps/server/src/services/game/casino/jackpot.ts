// In-game jackpot (legacy titan/casino/jackpot.sp, rows 156–157): deposits
// are escrowed into this server's open round; the draw picks the winner
// weighted by deposit with a provably-fair roll and pays the whole pot.
import { GameJackpotRoundModel } from "@hype/db";
import { pickWeighted, roll } from "@hype/db/lib/fair";
import type {
	JackpotCurrent,
	JackpotDepositPayload,
	JackpotDepositResult,
	JackpotDrawPayload,
	JackpotDrawResult,
} from "@hype/game-contract";
import {
	JACKPOT_MAX_ENTRANTS,
	JACKPOT_MIN_ENTRANTS,
} from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import {
	actor,
	commitSeed,
	eventSettlement,
	namesOf,
	payCredits,
	takeStake,
} from "./common";

const chanceBp = (cents: number, total: number) =>
	total > 0 ? Math.round((cents * 10_000) / total) : 0;

export async function applyJackpotDeposit(
	ctx: EventCtx,
	p: JackpotDepositPayload
): Promise<JackpotDepositResult> {
	const me = actor(ctx);
	const { session } = ctx;
	const serverId = ctx.server._id;
	const other = await GameJackpotRoundModel.findOne(
		{ roundId: { $ne: p.roundId }, serverId, status: "open" },
		{ roundId: 1 },
		{ session }
	).lean();
	if (other) {
		ctx.reject(
			"ROUND_MISMATCH",
			`Round ${other.roundId} is still open on this server`
		);
	}
	const existing = await GameJackpotRoundModel.findOne(
		{ roundId: p.roundId, serverId },
		{ entries: 1, status: 1 },
		{ session }
	).lean();
	if (existing) {
		if (existing.status !== "open") {
			ctx.reject("ROUND_CLOSED", "This jackpot round has ended");
		}
		if (existing.entries.some((e) => String(e.userId) === String(me.userId))) {
			ctx.reject("ALREADY_ENTERED", "You already entered this round");
		}
		if (existing.entries.length >= JACKPOT_MAX_ENTRANTS) {
			ctx.reject("ROUND_FULL", "This jackpot round is full");
		}
	} else {
		await GameJackpotRoundModel.updateOne(
			{ roundId: p.roundId, serverId },
			{
				$setOnInsert: {
					...commitSeed(p.roundId),
					entries: [],
					installId: ctx.install.installId,
					lastEventAt: ctx.occurredAt,
					map: "",
					roundId: p.roundId,
					serverId,
					startedAt: ctx.occurredAt,
					status: "open",
					totalCents: 0,
				},
			},
			{ session, upsert: true }
		);
	}
	const s = eventSettlement(ctx, { roundId: p.roundId });
	const { credits } = await takeStake(s, me, p.amountCents);
	const name = ctx.profile?.name ?? "";
	const round = await GameJackpotRoundModel.findOneAndUpdate(
		{
			[`entries.${JACKPOT_MAX_ENTRANTS - 1}`]: { $exists: false },
			"entries.userId": { $ne: me.userId },
			roundId: p.roundId,
			serverId,
			status: "open",
		},
		{
			$inc: { totalCents: p.amountCents },
			$max: { lastEventAt: ctx.occurredAt },
			$push: {
				entries: {
					cents: p.amountCents,
					eventId: ctx.eventId,
					name,
					steamId: me.steamId,
					userId: me.userId,
				},
			},
		},
		{ returnDocument: "after", session }
	).lean();
	if (!round) {
		// Changed between the read and the write (another deposit, a draw).
		return ctx.retry("ROUND_CHANGED", 500);
	}
	ctx.audit({ roundId: p.roundId, totalCents: round.totalCents });
	return {
		balanceCents: credits,
		chanceBp: chanceBp(p.amountCents, round.totalCents),
		depositCents: p.amountCents,
		entrants: round.entries.length,
		roundId: p.roundId,
		started: round.entries.length === 1,
		totalCents: round.totalCents,
	};
}

export async function applyJackpotDraw(
	ctx: EventCtx,
	p: JackpotDrawPayload
): Promise<JackpotDrawResult> {
	const { session } = ctx;
	const round = await GameJackpotRoundModel.findOne(
		{ roundId: p.roundId, serverId: ctx.server._id },
		null,
		{ session }
	)
		.select("+serverSeed")
		.lean();
	if (!round) {
		return ctx.reject("ROUND_NOT_FOUND", "Unknown jackpot round");
	}
	if (round.status !== "open") {
		ctx.reject("ROUND_CLOSED", "This jackpot round has ended");
	}
	if (round.entries.length < JACKPOT_MIN_ENTRANTS) {
		ctx.reject("NOT_ENOUGH_ENTRANTS", "A draw needs two entrants");
	}
	const nonce = round.entries.length;
	const rand = roll(round.serverSeed, round.clientSeed, nonce);
	const winner = pickWeighted(round.entries, (e) => e.cents, rand);
	const closed = await GameJackpotRoundModel.findOneAndUpdate(
		{ _id: round._id, status: "open", totalCents: round.totalCents },
		{
			$set: {
				drawEventId: ctx.eventId,
				drawnAt: ctx.occurredAt,
				lastEventAt: ctx.occurredAt,
				status: "drawn",
				winnerSteamId: winner.steamId,
				winnerUserId: winner.userId,
			},
		},
		{ session }
	).lean();
	if (!closed) {
		return ctx.retry("ROUND_CHANGED", 500);
	}
	await payCredits(
		eventSettlement(ctx, { roundId: p.roundId }),
		{ steamId: winner.steamId, userId: winner.userId },
		round.totalCents
	);
	// Only the other entrants' deposits move between players.
	ctx.budget("p2pTransfersCents", round.totalCents - winner.cents);
	const names = await namesOf([winner.steamId], session);
	ctx.notice(winner.steamId, "casino.jackpot.won", {
		roundId: p.roundId,
		totalCents: round.totalCents,
	});
	ctx.audit({ roundId: p.roundId, winnerSteamId: winner.steamId });
	return {
		chanceBp: chanceBp(winner.cents, round.totalCents),
		entrants: round.entries.length,
		proof: {
			clientSeed: round.clientSeed,
			nonce,
			serverSeed: round.serverSeed,
			serverSeedHash: round.serverSeedHash,
		},
		roundId: p.roundId,
		totalCents: round.totalCents,
		winnerDepositCents: winner.cents,
		winnerName: names.get(winner.steamId) || winner.name || "",
		winnerSteamId: winner.steamId,
	};
}

/** This server's open round (the plugin resumes its HUD after a reload). */
export async function currentJackpot(
	serverId: ObjectId
): Promise<JackpotCurrent> {
	const round = await GameJackpotRoundModel.findOne({
		serverId,
		status: "open",
	})
		.sort({ startedAt: -1 })
		.lean();
	if (!round) {
		return { round: null };
	}
	return {
		round: {
			entries: round.entries.map((e) => ({
				cents: e.cents,
				name: e.name ?? "",
				steamId: e.steamId,
			})),
			roundId: round.roundId,
			serverSeedHash: round.serverSeedHash,
			totalCents: round.totalCents,
		},
	};
}
