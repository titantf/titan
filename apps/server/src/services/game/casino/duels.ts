// Coinflip and betrayal rock-paper-scissors duels (legacy titan/casino/
// {coinflip,rps}.sp, rows 158–160). The legacy plugin moved money only when the
// duel was settled; here both stakes (Lucky Coins, #1770; 0 is a free game) are
// held (challenge, accept) and the
// server settles from its own flip or the sealed choices in one transaction.
import { GameDuelModel } from "@hype/db";
import { rollInt } from "@hype/db/lib/fair";
import {
	COIN_SIDES,
	DUEL_ACCEPT_GRACE_SECONDS,
	DUEL_EXPIRE_SECONDS,
	type DuelAcceptPayload,
	type DuelAcceptResult,
	type DuelCancelPayload,
	type DuelCancelResult,
	type DuelChoice,
	type DuelCreatePayload,
	type DuelCreateResult,
	RPS_CHOICES,
	type RpsChoice,
	rpsOutcome,
} from "@hype/game-contract";

import { blockRefusal } from "../../social/block-checks";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import {
	actor,
	commitSeed,
	eventSettlement,
	meterP2pLoss,
	meterP2pPair,
	newObjectId,
	type Player,
	payOut,
	playerBySteamId,
	requireCoins,
	requireMaySendCredits,
	requireMayTrade,
	requireOpenStakes,
	requireP2pLossRoom,
	takeStake,
	unix,
} from "./common";
import { cancelDuel, refundAll } from "./escrow";

const graceMs = (DUEL_EXPIRE_SECONDS + DUEL_ACCEPT_GRACE_SECONDS) * 1000;

const isRps = (c: DuelChoice): c is RpsChoice =>
	(RPS_CHOICES as readonly string[]).includes(c);

/** Open duels of these players that can no longer be accepted are cancelled (self-healing). */
async function cancelStaleDuels(
	ctx: EventCtx,
	userIds: readonly ObjectId[]
): Promise<void> {
	const stale = await GameDuelModel.find(
		{
			$or: [
				{ challengerUserId: { $in: userIds } },
				{ opponentUserId: { $in: userIds } },
			],
			expiresAt: { $lt: new Date(ctx.occurredAt.getTime() - graceMs) },
			status: "open",
		},
		{ _id: 1 },
		{ session: ctx.session }
	).lean();
	await refundAll(
		stale.map((d) => d._id),
		(id) => cancelDuel(eventSettlement(ctx), id, "expired", ctx.occurredAt)
	);
}

async function isBusy(ctx: EventCtx, userId: ObjectId): Promise<boolean> {
	const found = await GameDuelModel.exists({
		$or: [{ challengerUserId: userId }, { opponentUserId: userId }],
		status: "open",
	}).session(ctx.session);
	return found !== null;
}

export async function applyDuelCreate(
	ctx: EventCtx,
	p: DuelCreatePayload
): Promise<DuelCreateResult> {
	const me = actor(ctx);
	const stakeCents = p.stakeCents ?? 0;
	const stakeCoins = p.stakeCoins ?? 0;
	requireOpenStakes(ctx, stakeCents);
	await requireMaySendCredits(ctx, me, stakeCents);
	if (stakeCents + stakeCoins > 0) {
		await requireMayTrade(ctx, me);
	}
	if (p.opponentSteamId === me.steamId) {
		ctx.reject("CANNOT_TARGET_SELF", "You cannot duel yourself");
	}
	const opponent = await playerBySteamId(ctx, p.opponentSteamId);
	const refusal = await blockRefusal(me.userId, opponent.userId);
	if (refusal) {
		ctx.reject("BLOCKED", refusal);
	}
	await cancelStaleDuels(ctx, [me.userId, opponent.userId]);
	if (await isBusy(ctx, me.userId)) {
		ctx.reject("ALREADY_IN_DUEL", "You are already in an ongoing duel");
	}
	if (await isBusy(ctx, opponent.userId)) {
		ctx.reject("OPPONENT_BUSY", "The opponent is in another duel");
	}
	const duelId = newObjectId();
	const s = eventSettlement(ctx, { duelId: String(duelId), game: p.game });
	await requireCoins(ctx, me, stakeCoins);
	await requireP2pLossRoom(ctx, [me], stakeCents, stakeCoins);
	const balances = await takeStake(s, me, stakeCents, stakeCoins);
	const expiresAt = new Date(
		ctx.occurredAt.getTime() + DUEL_EXPIRE_SECONDS * 1000
	);
	await GameDuelModel.create(
		[
			{
				_id: duelId,
				...commitSeed(String(duelId)),
				challengerChoice: p.choice,
				challengerSteamId: me.steamId,
				challengerUserId: me.userId,
				claimedChoice: p.game === "rps" ? p.claimedChoice : undefined,
				createdAtGame: ctx.occurredAt,
				createEventId: ctx.eventId,
				expiresAt,
				game: p.game,
				installId: ctx.install.installId,
				lastEventAt: ctx.occurredAt,
				opponentSteamId: opponent.steamId,
				opponentUserId: opponent.userId,
				serverId: ctx.server._id,
				stakeCents,
				stakeCoins,
				status: "open",
			},
		],
		{ session: ctx.session }
	);
	ctx.audit({ duelId: String(duelId), stakeCents, stakeCoins });
	return {
		balanceCents: balances.credits,
		balanceCoins: balances.luckycoins,
		claimedChoice: p.game === "rps" ? (p.claimedChoice ?? null) : null,
		duelId: String(duelId),
		expiresAt: unix(expiresAt),
		game: p.game,
		opponentSteamId: opponent.steamId,
		stakeCents,
		stakeCoins,
	};
}

/** The opponent's side must be the other coin side (coinflip) or any rps choice. */
function validOpponentChoice(
	game: string,
	challengerChoice: DuelChoice,
	choice: DuelChoice
): boolean {
	if (game === "coinflip") {
		return (
			(COIN_SIDES as readonly string[]).includes(choice) &&
			choice !== challengerChoice
		);
	}
	return isRps(choice);
}

type CoinSide = (typeof COIN_SIDES)[number];

/** Load the duel and check it can be accepted by this player with this choice. */
async function loadAcceptableDuel(
	ctx: EventCtx,
	me: Player,
	p: DuelAcceptPayload
) {
	const duel = await GameDuelModel.findOne(
		{ _id: p.duelId, serverId: ctx.server._id },
		null,
		{ session: ctx.session }
	)
		.select("+challengerChoice +serverSeed")
		.lean();
	if (!duel) {
		return ctx.reject("DUEL_NOT_FOUND", "Unknown duel");
	}
	if (
		String(duel.opponentUserId) !== String(me.userId) ||
		duel.challengerSteamId !== p.challengerSteamId
	) {
		ctx.reject("NOT_OPPONENT", "This challenge is not addressed to you");
	}
	if (duel.status !== "open") {
		ctx.reject("DUEL_CLOSED", "This duel has already ended");
	}
	if (ctx.occurredAt.getTime() > duel.createdAtGame.getTime() + graceMs) {
		ctx.reject("DUEL_EXPIRED", "The challenge expired");
	}
	if (
		!validOpponentChoice(
			duel.game,
			duel.challengerChoice as DuelChoice,
			p.choice
		)
	) {
		ctx.reject("INVALID_CHOICE", "Invalid choice for this duel");
	}
	return duel;
}

/** Coinflip: fair flip from the committed seed; rps: the sealed choices. */
function settle(
	game: string,
	seed: { clientSeed: string; serverSeed: string },
	challengerChoice: DuelChoice,
	opponentChoice: DuelChoice
): { flip: CoinSide | null; outcome: DuelAcceptResult["outcome"] } {
	if (game === "coinflip") {
		const flip =
			COIN_SIDES[rollInt(seed.serverSeed, seed.clientSeed, 0, 2)] ?? "heads";
		return {
			flip,
			outcome: flip === challengerChoice ? "challenger" : "opponent",
		};
	}
	const r = rpsOutcome(
		challengerChoice as RpsChoice,
		opponentChoice as RpsChoice
	);
	if (r === 0) {
		return { flip: null, outcome: "draw" };
	}
	return { flip: null, outcome: r > 0 ? "challenger" : "opponent" };
}

export async function applyDuelAccept(
	ctx: EventCtx,
	p: DuelAcceptPayload
): Promise<DuelAcceptResult> {
	const me = actor(ctx);
	const duel = await loadAcceptableDuel(ctx, me, p);
	const { stakeCents } = duel;
	// Missing on a duel from before #1770.
	const stakeCoins = duel.stakeCoins ?? 0;
	if (stakeCents + stakeCoins > 0) {
		await requireMayTrade(ctx, me, [
			{ steamId: duel.challengerSteamId, userId: duel.challengerUserId },
		]);
	}
	await requireMaySendCredits(ctx, me, stakeCents);
	const challengerChoice = duel.challengerChoice as DuelChoice;
	const s = eventSettlement(ctx, { duelId: p.duelId, game: duel.game });
	await requireCoins(ctx, me, stakeCoins);
	const challenger: Player = {
		steamId: duel.challengerSteamId,
		userId: duel.challengerUserId,
	};
	await requireP2pLossRoom(ctx, [challenger, me], stakeCents, stakeCoins);
	await takeStake(s, me, stakeCents, stakeCoins);

	const { flip, outcome } = settle(duel.game, duel, challengerChoice, p.choice);
	const draw = outcome === "draw";
	const winner = outcome === "challenger" ? challenger : me;
	const loser = outcome === "challenger" ? me : challenger;
	const settled = await GameDuelModel.findOneAndUpdate(
		{ _id: duel._id, status: "open" },
		{
			$set: {
				acceptEventId: ctx.eventId,
				endedAt: ctx.occurredAt,
				flip: flip ?? undefined,
				lastEventAt: ctx.occurredAt,
				opponentChoice: p.choice,
				outcome,
				status: "settled",
				winnerSteamId: draw ? undefined : winner.steamId,
			},
		},
		{ session: ctx.session }
	).lean();
	if (!settled) {
		return ctx.retry("DUEL_CHANGED", 500);
	}
	await meterP2pPair(ctx, challenger.steamId, me.steamId);
	if (draw) {
		await payOut(s, challenger, { cents: stakeCents, coins: stakeCoins });
		await payOut(s, me, { cents: stakeCents, coins: stakeCoins });
	} else {
		await meterP2pLoss(ctx, loser.steamId, stakeCents, stakeCoins);
		await payOut(s, winner, { cents: stakeCents * 2, coins: stakeCoins * 2 });
		// Report the loser's balance too (unchanged since the escrow).
		await payOut(s, loser, { cents: 0, coins: 0 });
		ctx.budget("p2pTransfersCents", stakeCents);
	}
	ctx.audit({ duelId: p.duelId, outcome });
	const proof =
		duel.game === "coinflip"
			? {
					clientSeed: duel.clientSeed,
					nonce: 0,
					serverSeed: duel.serverSeed,
					serverSeedHash: duel.serverSeedHash,
				}
			: null;
	return {
		challengerChoice,
		challengerSteamId: duel.challengerSteamId,
		duelId: p.duelId,
		flip,
		game: duel.game,
		opponentChoice: p.choice,
		opponentSteamId: duel.opponentSteamId,
		outcome,
		proof,
		stakeCents,
		stakeCoins,
		winnerSteamId: draw ? null : winner.steamId,
	};
}

export async function applyDuelCancel(
	ctx: EventCtx,
	p: DuelCancelPayload
): Promise<DuelCancelResult> {
	const me = actor(ctx);
	const duel = await GameDuelModel.findOne(
		{ _id: p.duelId, serverId: ctx.server._id },
		null,
		{ session: ctx.session }
	).lean();
	if (!duel) {
		return ctx.reject("DUEL_NOT_FOUND", "Unknown duel");
	}
	if (
		String(duel.challengerUserId) !== String(me.userId) &&
		String(duel.opponentUserId) !== String(me.userId)
	) {
		ctx.reject("NOT_PARTICIPANT", "You are not part of this duel");
	}
	if (duel.status !== "open") {
		ctx.reject("DUEL_CLOSED", "This duel has already ended");
	}
	const refund = await cancelDuel(
		eventSettlement(ctx, { duelId: p.duelId }),
		duel._id,
		p.reason,
		ctx.occurredAt
	);
	if (refund.count === 0) {
		return ctx.retry("DUEL_CHANGED", 500);
	}
	return {
		challengerSteamId: duel.challengerSteamId,
		duelId: p.duelId,
		game: duel.game,
		opponentSteamId: duel.opponentSteamId,
		reason: p.reason,
		refundedCents: refund.cents,
		refundedCoins: refund.coins,
	};
}
