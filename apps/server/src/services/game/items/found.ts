// `items.found.claim`: on join the player's unseen found items are claimed on
// "game" inside the event transaction and returned, so the plugin prints them
// the TF2 way. One claim per entry ever (services/inventory/found/claim.ts):
// what the website showed first is never returned, and what this returns the
// website never shows. Only the acting player's own entries; the payload
// carries nothing the server would trust.
import { itemsFoundClaim } from "@hype/game-contract";

import { claimFoundForGame } from "../../inventory/found";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";

export function registerFoundEvents(): void {
	registerEvent(itemsFoundClaim, async (ctx, _payload, session) => {
		const owner = ownerOf(ctx);
		const items = await claimFoundForGame(owner, session, ctx.occurredAt);
		if (items.length > 0) {
			ctx.audit({ foundClaimed: items.length });
		}
		return {
			items: items.map((item) => ({
				from: item.from ?? null,
				id: item.id,
				method: item.method,
				name: item.name,
				quality: item.quality ?? "",
			})),
		};
	});
}
