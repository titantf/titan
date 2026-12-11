// Shared helpers of the casino game domain: the acting player, wallet escrow
// moves (always with `ref` + `reason`, inside the caller's transaction) and
// the provably-fair primitives.
import { mongoose, ProfileModel } from "@hype/db";
import { generateServerSeed, hashSeed } from "@hype/db/lib/fair";
import type { WalletRef } from "@hype/db/lib/wallet";
import { applyDeltas } from "@hype/db/lib/wallet";

import { loadProfileCards } from "../../core/user-cards";
import { bumpWindowCount, DAY_MS, windowStart } from "../core/rate-windows";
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
	hot?: (steamId: string, credits: number) => void;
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
		hot: (steamId, credits) => ctx.hot(steamId, "wallet.credits", credits),
		meta: { eventId: ctx.eventId, ...meta },
		reason: `game:${ctx.type}`,
		ref: { id: ctx.gameEventId, type: "GameEvent" },
		session: ctx.session,
	};
}

/**
 * Pay `cents` credits to a player (escrow return or winnings). Zero is a no-op
 * that still returns the balance. Returns the new credits balance.
 */
export async function payCredits(
	s: Settlement,
	player: Player,
	cents: number
): Promise<number> {
	const balances = await applyDeltas(
		player.userId,
		cents > 0 ? { credits: cents } : {},
		{ meta: s.meta, reason: s.reason, ref: s.ref, session: s.session }
	);
	s.hot?.(player.steamId, balances.credits);
	return balances.credits;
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
	s.hot?.(player.steamId, balances.credits);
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

/** Count `cents` lost by `steamId` today (duel loss, bounty placed); rejects above the cap. */
export async function meterP2pLoss(
	ctx: EventCtx,
	steamId: string,
	cents: number
): Promise<void> {
	if (cents <= 0) {
		return;
	}
	const total = await bumpDaily(ctx, `p2p:loss:${steamId}`, cents);
	if (total > P2P_DAILY_LOSS_CENTS) {
		ctx.reject(
			"P2P_DAILY_LIMIT",
			"Daily limit for player-to-player losses reached"
		);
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
