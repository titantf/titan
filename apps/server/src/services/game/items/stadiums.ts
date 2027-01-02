// `items.stadium.place`, `.challenge`, `.feed` and `.callBack` (#6994): the pet
// stadium of a map from the menu in the game (pets_tf2). The rules, the battle
// and every change are those of the site: ../../inventory/pets/stadiums.ts.
import { shownPetFood } from "@hype/contracts/pets/care";
import {
	itemsStadiumCallBack,
	itemsStadiumChallenge,
	itemsStadiumFeed,
	itemsStadiumPlace,
} from "@hype/game-contract";

import { InventoryError } from "../../inventory/errors";
import { battleForGame } from "../../inventory/pets/stadium-game";
import { stadiumMap } from "../../inventory/pets/stadium-maps";
import {
	callPetBack,
	challengeStadium,
	feedStadiumPet,
	placePet,
} from "../../inventory/pets/stadiums";
import { playPaysNothing } from "../core/idle-server";
import { type EventCtx, registerEvent } from "../core/registry";
import type { GameServerCtx } from "../core/types";
import { ownerOf } from "./common";

/** Players can take and fight for stadiums on this server. */
export const hasStadiums = (
	server: Pick<GameServerCtx, "tags" | "trust">
): boolean => server.trust === "official" && !playPaysNothing(server);

/** The player, on a server where stadiums can be taken. */
function challengerOf(ctx: EventCtx) {
	if (!hasStadiums(ctx.server)) {
		throw new InventoryError(
			404,
			"STADIUM_NOT_FOUND",
			"This server has no pet stadium."
		);
	}
	return ownerOf(ctx);
}

export function registerStadiumEvents(): void {
	registerEvent(itemsStadiumPlace, async (ctx, payload) => {
		const owner = challengerOf(ctx);
		const map = stadiumMap(payload.map);
		const first = await placePet(owner, map, payload.pet, ctx.receivedAt, ctx);
		ctx.touch(owner.steamId, "inventory", "loadout");
		ctx.audit({ first, map, pet: payload.pet });
		return { first };
	});

	registerEvent(itemsStadiumChallenge, async (ctx, payload, session) => {
		const owner = challengerOf(ctx);
		const map = stadiumMap(payload.map);
		const id = await challengeStadium(
			owner,
			map,
			payload.pets,
			ctx.profile?.name || "another player",
			ctx.receivedAt,
			ctx
		);
		const battle = await battleForGame(id, session);
		ctx.touch(owner.steamId, "inventory", "loadout");
		ctx.audit({ battle: String(id), map, pets: payload.pets, won: battle.won });
		return battle;
	});

	registerEvent(itemsStadiumFeed, async (ctx, payload) => {
		const owner = ownerOf(ctx);
		const map = stadiumMap(payload.map);
		const { food, left } = await feedStadiumPet(
			owner,
			map,
			payload.food,
			ctx.receivedAt,
			ctx
		);
		ctx.budget("itemsDestroyed", 1);
		ctx.touch(owner.steamId, "inventory");
		ctx.audit({ fed: payload.food, food, left, map });
		return { food: shownPetFood(food), left };
	});

	registerEvent(itemsStadiumCallBack, async (ctx, payload) => {
		const owner = ownerOf(ctx);
		const map = stadiumMap(payload.map);
		await callPetBack(owner, map, ctx.receivedAt);
		ctx.touch(owner.steamId, "inventory", "loadout");
		ctx.audit({ map });
		return {};
	});
}
