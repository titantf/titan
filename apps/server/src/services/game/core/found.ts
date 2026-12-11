// Found-items entries of game grants. Every `item` reward of the reward
// kernel lands in the player's found-items inbox (services/inventory/found),
// in the event transaction:
// - the player is in a live session on the server that raised the event: the
//   batch response notice shows it in game now, so the entry is written seen
//   on "game" (it never pops up on the website later);
// - anyone else (a gift to a player who left, a reward settled later): unseen,
//   with one `items` notification, until the website or a game join claims it.
import type { FoundMethod } from "@hype/contracts/found";
import { GamePresenceModel } from "@hype/db";
import type { FoundRef } from "../../inventory/found";
import { recordFound } from "../../inventory/found";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";

/** How an item reached the player, when the grant reason alone does not say it. */
export interface FoundVia {
	from?: { name: string; userId?: ObjectId | null } | null;
	method: FoundMethod;
}

/** Grant reason prefix -> method (first match wins; anything else is a reward). */
const REASON_METHODS: readonly (readonly [string, FoundMethod])[] = [
	["loot:", "drop"],
	["battlepass.", "season"],
	["contracts.", "contract"],
	["store.use.", "crate"],
	// Supply fragments and Stack of Chests / Basket of Eggs opened by the actor.
	["Chest_", "crate"],
	["Item_", "crate"],
];

export function foundMethodForReason(reason: string): FoundMethod {
	return (
		REASON_METHODS.find(([prefix]) => reason.startsWith(prefix))?.[1] ??
		"reward"
	);
}

/** Items of one grant, grouped by how they were found. */
export interface GameFound {
	refs: FoundRef[];
	via: FoundVia;
}

/** Add refs to the group of `via` (one group per method and sender). */
export function addGameFound(
	groups: GameFound[],
	via: FoundVia,
	refs: readonly FoundRef[]
): void {
	const key = (v: FoundVia) => `${v.method}:${String(v.from?.userId ?? "")}`;
	const group = groups.find((g) => key(g.via) === key(via));
	if (group) {
		group.refs.push(...refs);
	} else {
		groups.push({ refs: [...refs], via });
	}
}

/**
 * Is the player in a live session on the server that raised this event? Also
 * asked for the acting player: an event flushed from the outbox after they
 * left must wait for the website or their next join.
 */
async function isLiveHere(ctx: EventCtx, steamId: string): Promise<boolean> {
	const open = await GamePresenceModel.exists({
		endedAt: null,
		serverId: ctx.server._id,
		steamId,
	}).session(ctx.session);
	return open !== null;
}

/** Write the found entries of one kernel grant (see the header). */
export async function recordGameFound(
	ctx: EventCtx,
	user: { steamId: string; userId: ObjectId },
	groups: readonly GameFound[]
): Promise<void> {
	if (groups.length === 0) {
		return;
	}
	const live = await isLiveHere(ctx, user.steamId);
	for (const { refs, via } of groups) {
		// biome-ignore lint/performance/noAwaitInLoops: one write per group in the event transaction
		await recordFound(
			{
				from: via.from ?? null,
				method: via.method,
				recipients: [{ ...user, refs }],
				seenOn: live ? "game" : null,
			},
			ctx.session,
			ctx.occurredAt
		);
	}
}
