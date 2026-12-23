// `items.weapon.wear` (#1599): the plugin saves how worn a kept robot or giant
// weapon is, one report per copy at wave end, drop, death, class change and
// leaving. Reports come late, twice or in any order, so the copy's durability
// only ever goes down and everything else changes nothing.
//
// A copy is removed only by a report that says so: `broken` with durability 0,
// for a robot's or giant's weapon this player owns. Durability 0 alone is
// stored as 1. The copy leaves through the item gateway, so it goes once, with
// one history entry (`destroyed`, via `worn-out`), and its loadout picks go
// with it (#1349).
//
// Saving wear does not touch the player's sections: neither the inventory nor
// the loadout section carries it (./index.ts, `ignoreFields`).
import { WEAPON_DURABILITY } from "@hype/contracts/weapon-wear";
import { InventoryItemModel } from "@hype/db";
import { itemsWeaponWear } from "@hype/game-contract";

import { endCopy, wearDownCopy } from "../../inventory/item-gateway";
import { pruneLoadout } from "../../inventory/loadout";
import { dropWeaponPicks } from "../../inventory/loadout-weapons";
import {
	ITEM_WRAPPED,
	isWrapped,
	NOT_WRAPPED,
	wrappedMessage,
} from "../../inventory/wrapped";
import { type EventCtx, registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { ownerOf } from "./common";

/** Sources whose weapons wear; a Legend's is not one of them. */
const WEARING_SOURCES = Object.keys(WEAPON_DURABILITY);

/** The answer for a copy that is not there (any more). */
const GONE = { destroyed: false, durability: 0 };

/** The worn-out copy leaves the inventory, once, and the loadout with it. */
async function breakCopy(
	ctx: EventCtx,
	copy: { _id: ObjectId; itemId: ObjectId; wrap?: unknown },
	session: ClientSession
) {
	if (isWrapped(copy)) {
		return ctx.reject(ITEM_WRAPPED, wrappedMessage("worn out"));
	}
	const owner = ownerOf(ctx);
	const removed = await endCopy(
		{
			_id: copy._id,
			userId: owner.userId,
			"weapon.source": { $in: WEARING_SOURCES },
			...NOT_WRAPPED,
		},
		{
			event: "destroyed",
			ref: { id: ctx.gameEventId, type: "GameEvent" },
			via: "worn-out",
		},
		session
	);
	if (!removed) {
		return GONE;
	}
	await dropWeaponPicks(owner.userId, copy._id, session);
	await pruneLoadout(owner.userId, { itemIds: [copy.itemId], session });
	ctx.budget("itemsDestroyed", 1);
	ctx.touch(owner.steamId, "inventory", "loadout");
	ctx.audit({ inventoryId: String(copy._id), wornOut: true });
	return { destroyed: true, durability: 0 };
}

export function registerWeaponWearEvent(): void {
	registerEvent(itemsWeaponWear, async (ctx, payload, session) => {
		const owner = ownerOf(ctx);
		const { broken, durability, inventoryId } = payload;
		const copy = await InventoryItemModel.findById(
			inventoryId,
			{ itemId: 1, userId: 1, weapon: 1, wrap: 1 },
			{ session }
		).lean();
		if (!copy) {
			return GONE;
		}
		if (String(copy.userId) !== String(owner.userId)) {
			return ctx.reject("NOT_OWNED", "This weapon belongs to another player");
		}
		const fresh = WEAPON_DURABILITY[copy.weapon?.source ?? ""];
		if (!(copy.weapon && fresh)) {
			return ctx.reject("NOT_WEARABLE", "This item never wears");
		}

		if (broken && durability === 0) {
			return breakCopy(ctx, copy, session);
		}

		const max = copy.weapon.maxDurability ?? fresh;
		const current = Math.min(copy.weapon.durability ?? max, max);
		const next = Math.max(durability, 1);
		if (next >= current) {
			return { destroyed: false, durability: current };
		}
		// Conditional in the database too, so a report never raises the number.
		const worn = await wearDownCopy(copy._id, owner.userId, next, session);
		return { destroyed: false, durability: worn ? next : current };
	});
}
