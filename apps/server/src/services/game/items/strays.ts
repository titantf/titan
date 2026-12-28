// `items.stray.next`, `items.stray.feed` and `items.stray.gone` (#3610): the
// pets without an owner on the maps (pets_tf2). When one comes and which one is
// decided in ../../inventory/pets/strays.ts, who wins it over in ./stray-meal.ts.
import {
	itemsStrayFeed,
	itemsStrayGone,
	itemsStrayNext,
} from "@hype/game-contract";

import { itemRefs } from "../../inventory/found";
import {
	endStray,
	nextStray,
	retrySoon,
	strayOn,
} from "../../inventory/pets/strays";
import { addGameFound, type GameFound, recordGameFound } from "../core/found";
import { playPaysNothing } from "../core/idle-server";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";
import { feedStray } from "./stray-meal";

export function registerStrayEvents(): void {
	registerEvent(itemsStrayNext, async (ctx, payload, session) => {
		const stray = await nextStray(
			{
				...payload,
				now: ctx.receivedAt,
				pays: ctx.server.trust === "official" && !playPaysNothing(ctx.server),
				serverId: ctx.server._id,
			},
			session
		);
		if (stray) {
			const { id, kind, rarity, species } = stray;
			ctx.audit({ stray: { id, kind, rarity, species } });
		}
		return { stray };
	});

	registerEvent(itemsStrayFeed, async (ctx, payload, session) => {
		const owner = ownerOf(ctx);
		const { won, ...meal } = await feedStray(
			ctx,
			payload.stray,
			payload.food,
			session
		);
		ctx.budget("itemsDestroyed", 1);
		if (won) {
			ctx.budget("itemsOut", 1);
			// A pet that came back to who released it is not a find.
			const found: GameFound[] = [];
			if (!won.back) {
				addGameFound(found, { method: "drop" }, itemRefs([won.id], won.itemId));
			}
			await recordGameFound(ctx, owner, found);
		}
		ctx.touch(owner.steamId, "inventory");
		ctx.audit({ ...meal, inventoryId: won?.id, stray: payload.stray });
		return { ...meal, won: won !== null };
	});

	registerEvent(itemsStrayGone, async (ctx, { reason, stray }, session) => {
		const { _id: serverId } = ctx.server;
		const row = await strayOn(serverId, session);
		if (row && String(row._id) === stray) {
			await endStray(row, ctx.receivedAt, session);
			if (reason === "no_place") {
				await retrySoon(serverId, session);
			}
			ctx.audit({ reason, stray });
		}
		return {};
	});
}
