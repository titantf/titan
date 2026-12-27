// `items.pet.feed` and `items.pet.rename` (#1608) and `items.pet.title`
// (#1949): the !pet menu of the game (pets_tf2). The rules are the website's
// (../../inventory/pets/care.ts and titles.ts), and a refusal there goes back to
// the plugin with its code: PET_FULL, NOT_OWNED, ITEM_NOT_FOUND, INVALID_NAME,
// NAME_NOT_ALLOWED, NOT_A_PET_TITLE, TITLE_NOT_EARNED, ITEM_WRAPPED.
import {
	itemsPetFeed,
	itemsPetRename,
	itemsPetTitle,
} from "@hype/game-contract";

import { feedPet, renamePet } from "../../inventory/pets/care";
import { setPetTitle } from "../../inventory/pets/titles";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";

export function registerPetEvents(): void {
	registerEvent(itemsPetFeed, async (ctx, { copy, food }, session) => {
		const owner = ownerOf(ctx);
		const { favourite, hunger, left, pet } = await feedPet(owner, copy, food, {
			event: ctx,
			session,
			via: "in-game",
		});
		ctx.budget("itemsDestroyed", 1);
		ctx.touch(owner.steamId, "inventory");
		// The rev watch leaves the food of a pet out (./index.ts).
		if (pet.equipped && hunger.before !== hunger.after) {
			ctx.touch(owner.steamId, "loadout");
		}
		ctx.audit({ food, inventoryId: copy });
		return {
			favourite,
			food: pet.food,
			hunger: hunger.after,
			left,
		};
	});

	registerEvent(itemsPetRename, async (ctx, { copy, name }, session) => {
		const owner = ownerOf(ctx);
		const pet = await renamePet(owner, copy, name, session);
		if (pet.equipped) {
			ctx.touch(owner.steamId, "loadout");
		}
		ctx.audit({ inventoryId: copy });
		return { name: pet.name };
	});

	registerEvent(itemsPetTitle, async (ctx, payload, session) => {
		const owner = ownerOf(ctx);
		const { copy, earned, title } = payload;
		const pet = await setPetTitle(
			owner,
			copy,
			{ earned: title ? null : earned || null, id: title || null },
			session
		);
		// Always: the title may have left the worn pet for this one.
		ctx.touch(owner.steamId, "loadout");
		ctx.audit({ earned, inventoryId: copy, title });
		return { text: pet.title?.text ?? "" };
	});
}
