// server-admin: server operations as outbox events (§8, §13).
//
// `titan-api` gives other plugins reads (`TitanAPI_Get`) and events, not
// arbitrary POSTs, so `titan-server` reports seed requests and RCON output as
// events. The handlers call the same `services/servers/game.ts` functions as
// `POST /seed` and `POST /rcon/:id`, so both paths stay equivalent; the event
// id makes each delivery exactly-once. Status events (heartbeat, map, round,
// player): ./status.ts.
//
// Legacy: titan/seed.sp (heartbeat_seed), titan/rcon.sp (UPDATE rcon SET response).

import {
	RCON_RESPONSE_MAX,
	serverRconAck,
	serverSeed,
} from "@hype/game-contract";

import { redactTokens } from "../../../routes/game/aliases";
import { ackRconCommand, createSeed } from "../../servers/game";
import { registerEvent } from "../core/registry";

export function registerServerOps(): void {
	registerEvent(serverSeed, async (ctx) => {
		if (!ctx.steamId) {
			return ctx.reject("NO_PLAYER");
		}
		const result = await createSeed(
			ctx.server._id,
			ctx.steamId,
			ctx.occurredAt
		);
		if (!result.ok) {
			return ctx.reject(
				result.reason,
				result.reason === "COOLDOWN"
					? "A seed request was sent recently"
					: "Invalid steamId"
			);
		}
		return { seedId: result.id };
	});

	registerEvent(serverRconAck, async (ctx, p) => {
		const response = redactTokens(p.response).slice(0, RCON_RESPONSE_MAX);
		const ok = await ackRconCommand(ctx.server._id, p.commandId, response);
		if (!ok) {
			ctx.reject("NOT_FOUND", "Command not found or already acknowledged");
		}
		return {};
	});
}
