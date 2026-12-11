// Shared helpers of the presentation-gamemodes game domain: the acting
// player, Titan+ status, per-key last-write-wins stamps and the
// `GameCosmetics` document of a player.
import { GameCosmeticsModel, ProfileModel } from "@hype/db";
import { isPlusActive } from "../../core/badges";

import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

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

/** Another player by SteamID64 (copy source, kill victim). */
export async function playerBySteamId(
	ctx: EventCtx,
	steamId: string
): Promise<Player> {
	const doc = await ProfileModel.findOne(
		{ steamId },
		{ steamId: 1, userId: 1 },
		{ session: ctx.session }
	).lean<{ steamId: string; userId: ObjectId }>();
	if (!doc?.userId) {
		return ctx.reject("NOT_PRESENT", `Unknown player ${steamId}`);
	}
	return { steamId: doc.steamId, userId: doc.userId };
}

/** Titan+ active at `at` (`Profile.plusUntil`). */
export async function plusActive(
	ctx: EventCtx,
	userId: ObjectId,
	at: Date
): Promise<boolean> {
	const doc = await ProfileModel.findOne(
		{ userId },
		{ plusUntil: 1 },
		{ session: ctx.session }
	).lean<{ plusUntil?: Date | null }>();
	return isPlusActive(doc?.plusUntil, at);
}

/** Rejects `PLUS_REQUIRED` unless the actor had Titan+ when the event happened. */
export async function requirePlus(ctx: EventCtx, player: Player) {
	if (!(await plusActive(ctx, player.userId, ctx.occurredAt))) {
		ctx.reject("PLUS_REQUIRED", "This requires an active Titan+");
	}
}

/** A per-key stamp of a Mongoose Map (Map or plain object after `lean`). */
export function stampOf(map: unknown, key: string): Date | null {
	let v: unknown = null;
	if (map instanceof Map) {
		v = map.get(key);
	} else if (map && typeof map === "object") {
		v = (map as Record<string, unknown>)[key];
	}
	return v instanceof Date ? v : null;
}

/**
 * Last-write-wins: true when the event is at least as new as every stored
 * stamp of the key (a newer website or game write wins over a replay).
 */
export function isNewest(ctx: EventCtx, ...stamps: (Date | null)[]): boolean {
	return stamps.every(
		(s) => s === null || s.getTime() <= ctx.occurredAt.getTime()
	);
}

/** The player's `GameCosmetics` (created with defaults on first write). */
export async function cosmeticsDoc(ctx: EventCtx, player: Player) {
	await GameCosmeticsModel.updateOne(
		{ steamId: player.steamId },
		{ $setOnInsert: { steamId: player.steamId, userId: player.userId } },
		{ session: ctx.session, upsert: true }
	);
	const doc = await GameCosmeticsModel.findOne(
		{ steamId: player.steamId },
		null,
		{ session: ctx.session }
	).lean();
	if (!doc) {
		return ctx.retry("COSMETICS_UNAVAILABLE");
	}
	return doc;
}

/** UTC day `YYYY-MM-DD`. */
export const utcDay = (d: Date) => d.toISOString().slice(0, 10);

/** Unique strings in first-seen order. */
export const unique = (values: readonly string[]): string[] => [
	...new Set(values),
];
