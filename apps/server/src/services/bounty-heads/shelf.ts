// The trophy shelf of a profile (#52): the bounty heads a player holds,
// newest first. They are inventory items, so a private profile or inventory
// keeps the shelf to its owner and staff, like the inventory itself.
import type { TrophyShelf } from "@hype/contracts/bounty-head";
import { TROPHY_SHELF_LIMIT } from "@hype/contracts/bounty-head-item";
import { InventoryItemModel, type mongoose, ProfileModel } from "@hype/db";

import {
	type HistoryViewer,
	hidesItems,
	isHistoryStaff,
	PRIVACY_FIELDS,
	type PrivacySettings,
} from "../inventory/history-players";
import { bountyHeadItemId } from "./item";
import { bountyHeadViews, type StoredBountyHead } from "./view";

interface HeadCopy {
	_id: mongoose.Types.ObjectId;
	bountyHead?: StoredBountyHead | null;
	serial?: number | null;
}

const EMPTY: TrophyShelf = { heads: [], total: 0 };

export async function trophyShelf(
	steamId: string,
	viewer: HistoryViewer | null
): Promise<TrophyShelf> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ ...PRIVACY_FIELDS, userId: 1 }
	).lean<{
		settings?: PrivacySettings | null;
		userId: mongoose.Types.ObjectId;
	}>();
	if (!profile) {
		return EMPTY;
	}
	const mayRead =
		!hidesItems(profile.settings) ||
		viewer?.id === String(profile.userId) ||
		isHistoryStaff(viewer);
	if (!mayRead) {
		return EMPTY;
	}
	const mine = {
		"bountyHead.claimEventId": { $type: "string" as const },
		itemId: await bountyHeadItemId(),
		userId: profile.userId,
	};
	const rows = await InventoryItemModel.find(mine, { bountyHead: 1, serial: 1 })
		.sort({ "bountyHead.claimedAt": -1 })
		.limit(TROPHY_SHELF_LIMIT)
		.lean<HeadCopy[]>();
	// Only a full shelf can leave heads out.
	const total =
		rows.length < TROPHY_SHELF_LIMIT
			? rows.length
			: await InventoryItemModel.countDocuments(mine);
	const views = await bountyHeadViews(rows.map((row) => row.bountyHead));
	return {
		heads: rows.flatMap((row, i) => {
			const head = views[i];
			return head
				? [{ head, id: String(row._id), serial: row.serial ?? null }]
				: [];
		}),
		total,
	};
}
