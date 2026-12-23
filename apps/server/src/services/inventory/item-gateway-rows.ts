// The rows the item gateway (./item-gateway.ts) takes and returns. Types only;
// the gateway exports them, import them from there.
import type { mongoose } from "@hype/db";
import type { KeptWeapon } from "@hype/game-contract";

import type { StoredItemOrigin } from "./item-origin";

type ObjectId = mongoose.Types.ObjectId;

export interface ItemOwner {
	steamId: string;
	userId: string | ObjectId;
}

/** An inventory row as the gateway reads it. */
export interface InventoryRowLean {
	_id: ObjectId;
	createdAt?: Date;
	favourite?: boolean;
	itemId: ObjectId;
	legacyId?: number | string | null;
	loadoutSlot?: number | null;
	/** Gift, giveaway prize or staff grant (#1053), carried with the copy. */
	origin?: StoredItemOrigin | null;
	paidPrice?: number | null;
	quantity?: number;
	serial?: number | null;
	steamId?: string | null;
	/** The effect id of an Unusual title (#1449), carried with the copy. */
	unusual?: number | null;
	userId: ObjectId;
	/** A weapon kept from an MvM robot, giant or Legend (#1348), carried with the copy. */
	weapon?: KeptWeapon | null;
}
