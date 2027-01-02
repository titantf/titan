// `items.weapon.lend` (#7016): a weapon its owner dropped in game is out on that
// server, on the ground or with a teammate who borrows it, or it is back. While
// it is out the copy cannot leave its owner (../../inventory/lent.ts).
//
// Each report counts for a few minutes, so a server that stops never locks a
// weapon. Only the owner's copy is written to; for one that is gone or another
// player's by now the answer is `lent` false, nothing changed.
//
// The player's sections carry none of it (./index.ts, `ignoreFields`).
import { itemsWeaponLend } from "@hype/game-contract";

import { lendCopy } from "../../inventory/item-gateway-wear";
import { LEND_LEASE_MS } from "../../inventory/lent";
import { registerEvent } from "../core/registry";
import { ownerOf } from "./common";

export function registerWeaponLendEvent(): void {
	registerEvent(itemsWeaponLend, async (ctx, payload, session) => {
		const { inventoryId, lent } = payload;
		const until = lent ? new Date(Date.now() + LEND_LEASE_MS) : null;
		const { userId } = ownerOf(ctx);
		const found = await lendCopy(inventoryId, userId, until, session);
		return { lent: lent && found };
	});
}
