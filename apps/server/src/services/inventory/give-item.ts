// One free copy of an item for one player, given on the server itself (no
// staff account behind it): what a change took from a player and we owe them
// (#1485). Once per player and item: a second run finds the first copy in the
// item history and does nothing, also when the player no longer has it.
import {
	InventoryItemModel,
	ItemHistoryModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { SUPPORT_SENDER } from "../../lib/site";
import { logStaffAction } from "../admin/logs";
import { InventoryError } from "./errors";
import { itemRefs, recordFound } from "./found";
import { grantItems } from "./items";
import { equipItem } from "./loadout";
import { activeLoadoutPreset } from "./name-tags";

/** Who the staff log names for a change made on the server. */
const SERVER = { id: null, name: "Server script" } as const;

export interface GiveItemInput {
	/** Exact name of the store item. */
	itemName: string;
	/** Goes in the staff log. */
	reason: string;
	/** Loadout slot to wear it in, in the preset the player uses now. */
	slot?: number;
	steamId: string;
}

export interface GiveItemPlan {
	/** The player got this item from the server before: nothing to do. */
	given: boolean;
	itemId: mongoose.Types.ObjectId;
	/** Copies the player has now. */
	owned: number;
	owner: { steamId: string; userId: mongoose.Types.ObjectId };
	preset: number;
	/** What happens to the slot: a choice the player made there stays. */
	wear: "equip" | "keep" | "none";
}

/** What a run would do. Changes nothing. */
export async function planGiveItem(
	{ itemName, slot, steamId }: GiveItemInput,
	session?: mongoose.ClientSession
): Promise<GiveItemPlan> {
	const options = session ? { session } : {};
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ gameSettings: 1, userId: 1 },
		options
	).lean();
	if (!profile?.userId) {
		throw new InventoryError(404, "NO_PLAYER", "No account with that SteamID.");
	}
	const items = await StoreItemModel.find(
		{ name: itemName },
		{ _id: 1 },
		options
	)
		.limit(2)
		.lean();
	const [item] = items;
	if (!item || items.length > 1) {
		throw new InventoryError(
			404,
			"ITEM_NOT_FOUND",
			`${items.length === 0 ? "No item has" : "More than one item has"} that exact name.`
		);
	}
	const { userId } = profile;
	const preset = activeLoadoutPreset(profile.gameSettings);
	const given = await ItemHistoryModel.exists({
		event: "created",
		holderId: userId,
		itemId: item._id,
		origin: "staff",
	}).session(session ?? null);
	const taken =
		slot === undefined
			? null
			: await LoadoutSlotModel.exists({ preset, slot, userId }).session(
					session ?? null
				);
	const wearIn = taken ? "keep" : "equip";
	return {
		given: given !== null,
		itemId: item._id,
		owned: await InventoryItemModel.countDocuments(
			{ itemId: item._id, userId },
			options
		),
		owner: { steamId, userId },
		preset,
		wear: slot === undefined ? "none" : wearIn,
	};
}

/**
 * Give the copy, wear it when the slot is free, tell the player and write the
 * staff log, all or nothing. Returns the plan it followed; with `given` true
 * nothing was changed.
 */
export function giveItemOnServer(input: GiveItemInput): Promise<GiveItemPlan> {
	return withTransaction(async (session) => {
		const plan = await planGiveItem(input, session);
		if (plan.given) {
			return plan;
		}
		const { itemId, owner, preset, wear } = plan;
		const ids = await grantItems(owner, itemId, 1, session, {
			cause: { origin: "staff" },
		});
		const [inventoryId] = ids;
		if (!inventoryId) {
			throw new Error("giveItemOnServer: the grant created no row");
		}
		if (wear === "equip" && input.slot !== undefined) {
			await equipItem(owner, inventoryId, preset, input.slot, { session });
		}
		await recordFound(
			{
				method: "staff",
				notice: () => ({
					message: `${SUPPORT_SENDER} has given you: ${input.itemName}`,
					payload: {
						inventoryId: String(inventoryId),
						itemId: String(itemId),
					},
					title: "New Item Acquired",
					type: "items.found",
				}),
				recipients: [{ ...owner, refs: itemRefs(ids, itemId) }],
			},
			session
		);
		await logStaffAction(
			SERVER,
			`gave "${owner.steamId}" one ${input.itemName} on the server (${input.reason})`,
			{ session }
		);
		return plan;
	});
}
