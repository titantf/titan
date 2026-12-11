// Where Chemistry Sets come from: the gem shop (Holy only), a rare bonus roll
// when a chest of the configured quality is opened, and a staff grant (root,
// with a reason, audit logged). Odds and prices are CHEMISTRY_RULES only.

import type {
	ChemistryGrantResult,
	ChemistryPurchaseResult,
	ChemistrySetView,
} from "@hype/contracts/chemistry";
import type { ChemistryRarity } from "@hype/contracts/chemistry-rules";
import {
	CHEMISTRY_RARITIES,
	CHEMISTRY_RULES,
} from "@hype/contracts/chemistry-rules";
import type { ItemDef } from "@hype/contracts/inventory";
import { cleanItemName, NotificationModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import { SUPPORT_SENDER } from "../../lib/site";
import { logStaffAction } from "../admin/logs";
import type {
	ClientSession,
	Id,
	Owner,
	StoreItemDoc,
} from "../inventory/items";
import { ChemistryError } from "./errors";
import { grantOne } from "./movement";
import { findOrCreateSetDefinition } from "./recipes";
import { loadAllowedTarget, rollDropTarget } from "./targets";
import { toSetView } from "./views";

const targetNotAllowed = () =>
	new ChemistryError(
		400,
		"CHEMISTRY_TARGET_NOT_ALLOWED",
		"A Chemistry Set cannot name this item."
	);

async function grantSet(
	owner: Owner,
	target: StoreItemDoc,
	rarity: ChemistryRarity,
	reason: "chemistry.drop" | "chemistry.purchase" | "chemistry.grant",
	session: ClientSession,
	actorId?: Id
): Promise<{ inventoryId: string; set: ChemistrySetView }> {
	const { recipe, set } = await findOrCreateSetDefinition(
		target,
		rarity,
		session
	);
	const inventoryId = await grantOne(owner, set._id, reason, session, actorId);
	return {
		inventoryId,
		set: await toSetView(inventoryId, recipe, session),
	};
}

/** POST /api/chemistry/purchases: buy the shop set for a target, in gems. */
export function purchaseSet(
	owner: Owner,
	targetItemId: Id
): Promise<ChemistryPurchaseResult> {
	const { gems, rarity } = CHEMISTRY_RULES.shop;
	return withTransaction(async (session) => {
		const target = await loadAllowedTarget(targetItemId, session);
		if (!target) {
			throw targetNotAllowed();
		}
		const balance = await debit(owner.userId, "gems", gems, {
			meta: { rarity, targetItemId: String(target._id) },
			reason: "chemistry.purchase",
			ref: { id: target._id, type: "StoreItem" },
			session,
		});
		const { set } = await grantSet(
			owner,
			target,
			rarity,
			"chemistry.purchase",
			session
		);
		return { gems: balance, set };
	});
}

/**
 * The bonus set rolled when a chest is opened: per rarity, rarest first, one
 * independent per-million roll each, at most one set. Null when nothing hits
 * or the chest is not of the configured quality.
 */
export function rollSetRarity(
	chest: { function?: string | null; quality?: string | null },
	roll: () => number = () => randomInt(0, 1_000_000)
): ChemistryRarity | null {
	const { chestQuality, perMillion } = CHEMISTRY_RULES.chestDrop;
	if (chest.function !== "Chest" || chest.quality !== chestQuality) {
		return null;
	}
	for (const rarity of [...CHEMISTRY_RARITIES].reverse()) {
		if (roll() < perMillion[rarity]) {
			return rarity;
		}
	}
	return null;
}

/**
 * Inside the chest-open transaction: maybe grant a bonus set. Returns the
 * set's definition view when one dropped.
 */
export async function maybeDropSet(
	owner: Owner,
	chest: { function?: string | null; quality?: string | null },
	session: ClientSession
): Promise<ItemDef | null> {
	const rarity = rollSetRarity(chest);
	if (!rarity) {
		return null;
	}
	const target = await rollDropTarget();
	if (!target) {
		return null;
	}
	const { set } = await grantSet(
		owner,
		target,
		rarity,
		"chemistry.drop",
		session
	);
	return set.set;
}

export interface StaffActor {
	name: string;
	steamId: string;
	userId: Id;
}

/** POST /api/chemistry/admin/grants (root): give a player an unopened set. */
export function staffGrantSet(
	staff: StaffActor,
	recipient: Owner,
	targetItemId: Id,
	rarity: ChemistryRarity,
	reason: string
): Promise<Omit<ChemistryGrantResult, "recipient">> {
	return withTransaction(async (session) => {
		const target = await loadAllowedTarget(targetItemId, session);
		if (!target) {
			throw targetNotAllowed();
		}
		const { inventoryId, set } = await grantSet(
			recipient,
			target,
			rarity,
			"chemistry.grant",
			session,
			staff.userId
		);
		const setName = cleanItemName(set.set.name);
		await NotificationModel.create(
			[
				{
					category: "system",
					message: `${SUPPORT_SENDER} has granted you: ${setName}`,
					payload: { inventoryId, itemId: set.set.itemId },
					recipientId: recipient.userId,
					title: "New Item Acquired",
					type: "inventory.chemistry",
				},
			],
			{ session }
		);
		await logStaffAction(
			{ id: staff.userId, name: staff.name, steamId: staff.steamId },
			`granted "${recipient.steamId}" a ${setName} (reason: ${reason})`,
			{ session }
		);
		return { inventoryId, set: set.set };
	});
}
