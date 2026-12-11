// Private player reads of the game API follow the snapshot rule (§7.1): the
// calling server may read private data, and the player has an open session on
// it (or one that ended < 10 min ago). Shared by the domain routers.
import type { Context } from "hono";

import { HttpError } from "../../lib/http";
import {
	presentOnServer,
	privateReadsAllowed,
} from "../../services/game/core/presence";
import type { GameEnv } from "./auth";
import { gameServer } from "./auth";

/** Throws 403 FORBIDDEN_CAPABILITY or 403 NOT_PRESENT. */
export async function assertPrivateRead(
	c: Context<GameEnv>,
	steamId: string
): Promise<void> {
	const server = gameServer(c);
	if (!privateReadsAllowed(server)) {
		throw new HttpError(
			403,
			"FORBIDDEN_CAPABILITY",
			"This server may not read private player data."
		);
	}
	const present = await presentOnServer(server._id, [steamId], new Date());
	if (!present.has(steamId)) {
		throw new HttpError(
			403,
			"NOT_PRESENT",
			"The player has no session on this server."
		);
	}
}
