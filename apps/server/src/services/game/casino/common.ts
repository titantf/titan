// Shared helpers of the casino game domain: the acting player, wallet escrow
// moves (always with `ref` + `reason`, inside the caller's transaction) and
// the provably-fair primitives.
import { STAKES_CLOSED } from "@hype/contracts/casino-stakes";
import { TRADE_BANNED_CODE } from "@hype/contracts/trade-bans";
import { mongoose, ProfileModel } from "@hype/db";
import { generateServerSeed, hashSeed } from "@hype/db/lib/fair";
import { applyDeltas, type WalletRef } from "@hype/db/lib/wallet";

import { valueStakesOpen } from "../../../lib/value-stakes";
import { PARTNER_BANNED } from "../../core/bans";
import { tradeBannedAmong } from "../../core/trade-bans";
import { loadProfileCards } from "../../core/user-cards";
import {
	creditsHeldUntil,
	holdText,
	NEW_ACCOUNT_HOLD,
} from "../../welcome-boost/hold";
import {
	bumpWindowCount,
	DAY_MS,
	readWindowCounts,
	windowStart,
} from "../core/rate-windows";
import type { EventCtx } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";

export interface Player {
	steamId: string;
	userId: ObjectId;
}

/** The acting player of a player event (non-null after `ensureGamePlayer`). */
export function actor(ctx: EventCtx): Player {
	if (!(ctx.steamId && ctx.userId)) {
		return ctx.reject("PROFILE_NOT_FOUND", "No acting player");
	}
	return { steamId: ctx.steamId, userId: ctx.userId };
}

/** Another player by SteamID64 (bounty target, duel opponent); NOT_PRESENT without a profile. */
export async function playerBySteamId(
	ctx: EventCtx,
	steamId: string
): Promise<Player & { name: string }> {
	const doc = await ProfileModel.findOne(
		{ steamId },
		{ name: 1, steamId: 1, userId: 1 },
		{ session: ctx.session }
	).lean<{ name?: string; steamId: string; userId: ObjectId }>();
	if (!doc?.userId) {
		return ctx.reject("NOT_PRESENT", `Unknown player ${steamId}`);
	}
	return { name: doc.name ?? "", steamId: doc.steamId, userId: doc.userId };
}

/** Display names by SteamID64 ("" when unknown). */
export async function namesOf(
	steamIds: readonly string[],
	session?: ClientSession | null
): Promise<Map<string, string>> {
	const cards = await loadProfileCards(steamIds, { by: "steamId", session });
	return new Map([...cards].map(([steamId, card]) => [steamId, card.name]));
}

/** Where a wallet move comes from (an event, or a document for job refunds). */
export interface Settlement {
	/** Count value flow against the server budget (event context: `ctx.budget`). */
	budget?: (field: "creditsSpentCents", amount: number) => void;
	/** Report a changed balance (event context: `ctx.hot`). */
	hot?: (
		steamId: string,
		field: "wallet.credits" | "wallet.luckycoins",
		amount: number
	) => void;
	meta?: Record<string, unknown>;
	reason: string;
	ref: WalletRef;
	session: ClientSession;
}

/** Settlement bound to an event (ledger `ref: GameEvent`, hot balances). */
export function eventSettlement(
	ctx: EventCtx,
	meta?: Record<string, unknown>
): Settlement {
	return {
		budget: (field, amount) => ctx.budget(field, amount),
		hot: (steamId, field, amount) => ctx.hot(steamId, field, amount),
		meta: { eventId: ctx.eventId, ...meta },
		reason: `game:${ctx.type}`,
		ref: { id: ctx.gameEventId, type: "GameEvent" },
		session: ctx.session,
	};
}

/**
 * What a game holds or pays: Lucky Coins, or the credits of a game from before
 * #1770 (and the credits a towers run pays).
 */
export interface Stake {
	cents: number;
	coins: number;
}

/**
 * Pay a player (stake back or winnings). Nothing to pay is a no-op that still
 * returns the balances.
 */
export async function payOut(
	s: Settlement,
	player: Player,
	{ cents, coins }: Stake
): Promise<{ credits: number; luckycoins: number }> {
	const balances = await applyDeltas(
		player.userId,
		{
			...(cents > 0 ? { credits: cents } : {}),
			...(coins > 0 ? { luckycoins: coins } : {}),
		},
		{ meta: s.meta, reason: s.reason, ref: s.ref, session: s.session }
	);
	s.hot?.(player.steamId, "wallet.credits", balances.credits);
	if (coins > 0) {
		s.hot?.(player.steamId, "wallet.luckycoins", balances.luckycoins);
	}
	return { credits: balances.credits, luckycoins: balances.luckycoins };
}

/** Pay `cents` credits to a player; returns the new credits balance. */
export const payCredits = async (
	s: Settlement,
	player: Player,
	cents: number
): Promise<number> => (await payOut(s, player, { cents, coins: 0 })).credits;

/**
 * Refuse a new credit stake while they are closed (#1770); a game for nothing
 * goes on, and games already open are finished or refunded as ever.
 */
export function requireOpenStakes(ctx: EventCtx, cents: number): void {
	if (cents > 0 && !valueStakesOpen()) {
		ctx.reject(STAKES_CLOSED, "Bets with credits are closed");
	}
}

/** Refuse a game the player has too few Lucky Coins for. */
export async function requireCoins(
	ctx: EventCtx,
	player: Player,
	coins: number
): Promise<void> {
	if (coins <= 0) {
		return;
	}
	const profile = await ProfileModel.findOne(
		{ userId: player.userId },
		{ luckycoins: 1 },
		{ session: ctx.session }
	).lean<{ luckycoins?: number }>();
	if ((profile?.luckycoins ?? 0) < coins) {
		ctx.reject("NOT_ENOUGH_LUCKY_COINS", `This costs ${coins} Lucky Coins`);
	}
}

/**
 * Refuse a move of credits or Lucky Coins between players while one of them has a trade ban
 * (#1695, ../../core/trade-bans.ts). What was put in before the ban is settled
 * or refunded as ever.
 */
export async function requireMayTrade(
	ctx: EventCtx,
	me: Player,
	others: Player[] = []
): Promise<void> {
	const [own, ...rest] = await tradeBannedAmong(
		[me, ...others],
		ctx.receivedAt,
		ctx.session
	);
	if (own) {
		ctx.reject(TRADE_BANNED_CODE, "You have a trade ban");
	}
	if (rest.some(Boolean)) {
		ctx.reject(PARTNER_BANNED, "The other player cannot trade right now");
	}
}

/** Refuse a stake other players can win from an account too new to send credits (#1716). */
export async function requireMaySendCredits(
	ctx: EventCtx,
	me: Player,
	cents: number
): Promise<void> {
	if (cents <= 0) {
		return;
	}
	const [until] = await creditsHeldUntil([me], ctx.receivedAt, ctx.session);
	if (until) {
		ctx.reject(NEW_ACCOUNT_HOLD, holdText(until));
	}
}

/** Take `cents` credits (and optionally lucky coins) into escrow. Throws InsufficientFunds. */
export async function takeStake(
	s: Settlement,
	player: Player,
	cents: number,
	luckyCoins = 0
): Promise<{ credits: number; luckycoins: number }> {
	const deltas: { credits?: number; luckycoins?: number } = {};
	if (cents > 0) {
		deltas.credits = -cents;
		s.budget?.("creditsSpentCents", cents);
	}
	if (luckyCoins > 0) {
		deltas.luckycoins = -luckyCoins;
	}
	const balances = await applyDeltas(player.userId, deltas, {
		meta: s.meta,
		reason: s.reason,
		ref: s.ref,
		session: s.session,
	});
	s.hot?.(player.steamId, "wallet.credits", balances.credits);
	if (luckyCoins > 0) {
		s.hot?.(player.steamId, "wallet.luckycoins", balances.luckycoins);
	}
	return { credits: balances.credits, luckycoins: balances.luckycoins };
}

/** A fresh provably-fair commitment for a document id. */
export function commitSeed(clientSeed: string): {
	clientSeed: string;
	serverSeed: string;
	serverSeedHash: string;
} {
	const serverSeed = generateServerSeed();
	return { clientSeed, serverSeed, serverSeedHash: hashSeed(serverSeed) };
}

export const newObjectId = (): ObjectId => new mongoose.Types.ObjectId();

/** Unix seconds of a date. */
export const unix = (d: Date): number => Math.floor(d.getTime() / 1000);

/**
 * Game-originated player-to-player flows are server-relayed (the server
 * chooses both RPS choices and both counterparties), so beyond the server's
 * hourly `p2pTransfersCents` budget every player and every pair is capped
 * per UTC day: a compromised token can not drain one player, nor pump one
 * beneficiary through repeated duels with the same account.
 */
export const P2P_DAILY_LOSS_CENTS = 1_000_000;
/** The same cap for Lucky Coins lost in duels (#1770). */
export const P2P_DAILY_LOSS_COINS = 100_000;
/** Settled duels between the same two accounts per UTC day. */
export const P2P_PAIR_DUELS_PER_DAY = 20;

/** `$inc` a per-day counter inside the event transaction; returns the new count. */
const bumpDaily = (
	ctx: EventCtx,
	key: string,
	amount: number
): Promise<number> =>
	bumpWindowCount(key, windowStart(ctx.occurredAt, DAY_MS), {
		amount,
		keepMs: 2 * DAY_MS,
		session: ctx.session,
	});

const centsLostKey = (steamId: string) => `p2p:loss:${steamId}`;
const coinsLostKey = (steamId: string) => `p2p:coins:${steamId}`;

const overDailyLoss = (ctx: EventCtx): never =>
	ctx.reject(
		"P2P_DAILY_LIMIT",
		"Daily limit for player-to-player losses reached"
	);

/**
 * Refuse a duel one of `players` could not lose under the daily caps. Asked
 * before it starts, so the answer never depends on who would win.
 */
export async function requireP2pLossRoom(
	ctx: EventCtx,
	players: readonly Pick<Player, "steamId">[],
	cents: number,
	coins: number
): Promise<void> {
	if (cents <= 0 && coins <= 0) {
		return;
	}
	const lost = await readWindowCounts(
		players.flatMap((p) => [centsLostKey(p.steamId), coinsLostKey(p.steamId)]),
		windowStart(ctx.occurredAt, DAY_MS),
		ctx.session
	);
	const over = players.some(
		({ steamId }) =>
			(cents > 0 &&
				lost(centsLostKey(steamId)) + cents > P2P_DAILY_LOSS_CENTS) ||
			(coins > 0 && lost(coinsLostKey(steamId)) + coins > P2P_DAILY_LOSS_COINS)
	);
	if (over) {
		overDailyLoss(ctx);
	}
}

/** Count what `steamId` lost today (duel loss, bounty placed); rejects above the caps. */
export async function meterP2pLoss(
	ctx: EventCtx,
	steamId: string,
	cents: number,
	coins = 0
): Promise<void> {
	const over =
		(cents > 0 &&
			(await bumpDaily(ctx, centsLostKey(steamId), cents)) >
				P2P_DAILY_LOSS_CENTS) ||
		(coins > 0 &&
			(await bumpDaily(ctx, coinsLostKey(steamId), coins)) >
				P2P_DAILY_LOSS_COINS);
	if (over) {
		overDailyLoss(ctx);
	}
}

/** Count one settled duel between two accounts today; rejects above the cap. */
export async function meterP2pPair(
	ctx: EventCtx,
	a: string,
	b: string
): Promise<void> {
	const [x, y] = a < b ? [a, b] : [b, a];
	const total = await bumpDaily(ctx, `p2p:pair:${x}:${y}`, 1);
	if (total > P2P_PAIR_DUELS_PER_DAY) {
		ctx.reject(
			"P2P_PAIR_LIMIT",
			"Too many duels between the same players today"
		);
	}
}
