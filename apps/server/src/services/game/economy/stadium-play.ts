// Playing on the map of a pet stadium that you or your guild hold (#6994): more
// XP there, and a little food for the pets inside.
//
// The bonus is one more boost of the reward kernel, on top of the others. The
// limits are theirs too: the caps per day clamp the base XP before any boost,
// the budget of the server counts the XP after all of them, and the rewards that
// no boost raises stay as they are.
import { STADIUM_PLAY } from "@hype/contracts/pets/stadium-play";

import { stadiumMap } from "../../inventory/pets/stadium-maps";
import {
	feedByPlay,
	isStadiumHolder,
	stadiumHolders,
} from "../../inventory/pets/stadium-play";
import { activeSecondsOf } from "../../welcome-boost/start";
import { playedMap } from "../challenges-contracts/session-map";
import { playPaysNothing } from "../core/idle-server";
import type { EventCtx } from "../core/registry";
import type { XpBoostInput } from "../core/rewards";
import type { PlaytimeCount, PlaytimePay } from "../players-chat/playtime";
import { UNBOOSTED_REASONS } from "./boosts";
import { countPlay } from "./play-clock";

/** Play is handed on in parts of this many seconds: a write each, no more. */
const PART = 300;

async function look(ctx: EventCtx): Promise<string | null> {
	const { server, session, userId } = ctx;
	// Only where a player can take one.
	if (
		!userId ||
		ctx.origin === "site" ||
		server.trust !== "official" ||
		playPaysNothing(server)
	) {
		return null;
	}
	const holders = await stadiumHolders(ctx.receivedAt);
	if (holders.size === 0) {
		return null;
	}
	const map = stadiumMap(await playedMap(ctx));
	const holder = holders.get(map);
	return holder && (await isStadiumHolder(holder, userId, session))
		? map
		: null;
}

/** By the context of one run of the transaction, as in core/session-row.ts. */
const found = new WeakMap<EventCtx, string | null>();

/** The stadium of the map they play on, when they or their guild hold it. */
async function ownStadium(ctx: EventCtx): Promise<string | null> {
	const before = found.get(ctx);
	if (before !== undefined) {
		return before;
	}
	const map = await look(ctx);
	found.set(ctx, map);
	return map;
}

/** Multiplier of an XP grant: 1.1 for the holder on the map, else 1. */
export async function stadiumXpBoost({
	ctx,
	reason,
	userId,
}: XpBoostInput): Promise<number> {
	if (
		UNBOOSTED_REASONS.has(reason) ||
		String(userId) !== String(ctx.userId) ||
		(await ownStadium(ctx)) === null
	) {
		return 1;
	}
	ctx.audit({ stadiumXpPct: STADIUM_PLAY.xpPct });
	return 1 + STADIUM_PLAY.xpPct / 100;
}

/** Playtime listener: not AFK on the map, the holder feeds the pets inside. */
export async function countStadiumPlay(
	ctx: EventCtx,
	{ afk, state, team, window }: PlaytimeCount
): Promise<PlaytimePay | undefined> {
	const active = activeSecondsOf({ ...team, afk });
	const map = active > 0 ? await ownStadium(ctx) : null;
	if (map === null) {
		return;
	}
	const { accrual } = await state.load();
	const { seconds, until } = countPlay(
		{ seconds: accrual.stadiumSec ?? 0, until: accrual.stadiumUntil ?? 0 },
		{ active, now: ctx.occurredAt, window }
	);
	const left = seconds % PART;
	state.setAccrual({ stadiumSec: left, stadiumUntil: until });
	if (seconds < PART) {
		return;
	}
	return async () => await feedByPlay(map, seconds - left, ctx.receivedAt);
}
