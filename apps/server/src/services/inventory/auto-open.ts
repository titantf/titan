// The two settings that open new things by themselves (#2281): chests and Pet
// Eggs. The history writers of the item gateway (./item-history.ts) and the
// end of a hold (./item-gateway-hold.ts) call `queueArrivals` for every copy a
// player receives, in the transaction that gives it. It leaves one row per
// chest or egg of a player who turned the setting on; the bulk jobs open them
// (../bulk-jobs/auto.ts). What the player had before is never in that list.
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { AutoOpeningModel, ProfileModel, StoreItemModel } from "@hype/db";

import { isChestFunction } from "./catalog";
import type { ClientSession, Id } from "./items";
import { TIME_CAPSULE_FUNCTION } from "./time-capsule";

/** The setting of each kind (contracts/player-settings.ts). */
export const AUTO_SETTINGS = {
	chests: "autoOpenChests",
	eggs: "autoHatchEggs",
} as const;

export type AutoKind = keyof typeof AUTO_SETTINGS;

/** A copy that reached an inventory. */
export interface Arrival {
	_id?: Id | null;
	itemId: Id;
	userId?: Id | null;
}

interface AutoSettings {
	autoHatchEggs?: boolean;
	autoOpenChests?: boolean;
}

/** What opens by itself: no Time Capsule, and no egg that summons a boss. */
function kindOf(item: {
	function?: string | null;
	type?: string | null;
}): AutoKind | null {
	if (item.type === PET_EGG_ITEM_TYPE) {
		return "eggs";
	}
	const fn = item.function ?? "";
	return isChestFunction(fn) && fn !== TIME_CAPSULE_FUNCTION ? "chests" : null;
}

/** The receivers with a setting on; nearly always none. */
async function receiversOf(
	arrivals: readonly Arrival[],
	session: ClientSession
): Promise<Map<string, AutoSettings>> {
	const ids = [
		...new Set(
			arrivals.flatMap((row) => (row.userId ? [String(row.userId)] : []))
		),
	];
	const profiles = await ProfileModel.find(
		{
			$or: [
				{ "gameSettings.autoOpenChests": true },
				{ "gameSettings.autoHatchEggs": true },
			],
			userId: { $in: ids },
		},
		{
			"gameSettings.autoHatchEggs": 1,
			"gameSettings.autoOpenChests": 1,
			userId: 1,
		},
		{ session }
	).lean<{ gameSettings?: AutoSettings; userId: Id }[]>();
	return new Map(
		profiles.map((row) => [String(row.userId), row.gameSettings ?? {}])
	);
}

/** Leaves a row for every arrival that its new owner lets open by itself. */
export async function queueArrivals(
	arrivals: readonly Arrival[],
	session: ClientSession
): Promise<void> {
	if (arrivals.length === 0) {
		return;
	}
	const settings = await receiversOf(arrivals, session);
	if (settings.size === 0) {
		return;
	}
	const theirs = arrivals.filter((row) => settings.has(String(row.userId)));
	const items = await StoreItemModel.find(
		{ _id: { $in: [...new Set(theirs.map((row) => String(row.itemId)))] } },
		{ function: 1, type: 1 },
		{ session }
	).lean<{ _id: Id; function?: string; type?: string }[]>();
	const kinds = new Map(items.map((item) => [String(item._id), kindOf(item)]));
	const at = new Date();
	const rows = theirs.flatMap(({ _id, itemId, userId }) => {
		const kind = kinds.get(String(itemId));
		return _id && kind && settings.get(String(userId))?.[AUTO_SETTINGS[kind]]
			? [{ at, inventoryId: _id, kind, userId }]
			: [];
	});
	if (rows.length > 0) {
		await AutoOpeningModel.insertMany(rows, { session });
	}
}
