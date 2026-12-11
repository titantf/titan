// Why a game event created an item: maps the reward kernel's `reason` to the
// cause the item history and the drops feed record, and names the server
// and map the event came from.
import { GameInstallModel } from "@hype/db";

import type { CauseServer, ItemCause } from "../../inventory";
import type { EventCtx } from "./registry";
import type { ObjectId } from "./types";

type Origin = ItemCause["origin"];

/**
 * First match wins. `origin` decides the feed: drop and event are server
 * drops, chest is an unbox, reward is a reward (contracts, quests, missions,
 * battle pass, challenges, level ups, weekly play time).
 */
const REASON_RULES: readonly [RegExp, Origin, string][] = [
	[/^loot:/u, "drop", "loot"],
	[/^Item_StackOfChests$/u, "drop", "stack-of-chests"],
	[/^Item_BasketOfEggs$/u, "drop", "basket-of-eggs"],
	[/Fragment/u, "chest", "fragment"],
	[/^contracts?\./u, "reward", "contract"],
	[/^quests?\./u, "reward", "quest"],
	[/^missions?\./u, "reward", "mission"],
	[/^battlepass\./u, "reward", "battlepass"],
	[/^challenges\./u, "reward", "challenge"],
	[/^levelUp$/u, "reward", "level-up"],
	[/^weekly-/u, "reward", "weekly-playtime"],
	[/^(?:playtime|timePlayed)$/u, "drop", "playtime"],
	[/^chest$/u, "reward", "reward-chest"],
	[/boss|seasonal/iu, "event", "boss"],
];

/** A reason nobody mapped is a reward of the event that granted it. */
export function classifyGameReason(reason: string): {
	activity: string;
	origin: Origin;
} {
	for (const [test, origin, activity] of REASON_RULES) {
		if (test.test(reason)) {
			return { activity, origin };
		}
	}
	return { activity: "game", origin: "reward" };
}

const servers = new WeakMap<EventCtx, Promise<CauseServer>>();

/** The calling server with the map its install last reported (one read per event). */
export function causeServer(ctx: EventCtx): Promise<CauseServer> {
	let server = servers.get(ctx);
	if (!server) {
		server = GameInstallModel.findOne(
			{ installId: ctx.install.installId },
			{ map: 1 },
			{ session: ctx.session }
		)
			.lean<{ map?: string }>()
			.then((install) => ({
				id: ctx.server._id,
				map: install?.map ?? "",
				name: ctx.server.name,
			}));
		servers.set(ctx, server);
	}
	return server;
}

/** The cause of an item the reward kernel grants for `reason`. */
export async function gameItemCause(
	ctx: EventCtx,
	reason: string,
	sourceItemId?: ObjectId | string
): Promise<ItemCause> {
	return {
		...classifyGameReason(reason),
		ref: { id: ctx.gameEventId, type: "GameEvent" },
		server: await causeServer(ctx),
		...(sourceItemId ? { sourceItemId } : {}),
	};
}
