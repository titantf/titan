// One-time change (#4808): the text items without a picture get the one all
// other text items have, and two item names are corrected. Made as a staff
// edit, so each item's history shows it. A marker in `data_migrations` makes
// it once, so a later edit by staff stays.
import { TITLE_ITEM_IMAGE } from "@hype/contracts/player-titles";
import { mongoose, StoreItemModel } from "@hype/db";

import { updateStaffItem } from "./mutations";
import { StaffItemError } from "./rules";
import { automaticActor } from "./workshop-backfill";

/** `data_migrations` marker. */
export const FIX_ITEM_LOOKS_ID = "fix-item-looks-4808";
export const FIX_ITEM_LOOKS_REASON = "Missing picture or wrong name, #4808";

export interface ItemLooksReport {
	/** The names of the items it changed, as they are now. */
	changed: string[];
	/** Items the edit rules refused, with the reason: for staff to look at. */
	skipped: string[];
}

interface ItemRow {
	_id: mongoose.Types.ObjectId;
	image?: string | null;
	name: string;
	type: string;
}

const LEAVE_MESSAGE = "Leave Message";
const PICTURE_TYPES = ["Gravestone Message", LEAVE_MESSAGE];
const DOUBLE_THEME = /Super Buu Theme Theme/u;

/** The name an item should have. */
function correctName({ name, type }: ItemRow): string {
	return type === LEAVE_MESSAGE && name === "Ragequit"
		? `${LEAVE_MESSAGE}: ${name}`
		: name.replace(DOUBLE_THEME, "Super Buu Theme");
}

const needsPicture = ({ image, type }: ItemRow): boolean =>
	!image && PICTURE_TYPES.includes(type);

/**
 * Corrects the items once. Null: done before, or no staff account to name yet
 * (the next run tries again).
 */
export async function fixItemLooksOnce(): Promise<ItemLooksReport | null> {
	const markers = mongoose.connection.collection<
		ItemLooksReport & { _id: string; at: Date }
	>("data_migrations");
	if (await markers.findOne({ _id: FIX_ITEM_LOOKS_ID })) {
		return null;
	}
	const actor = await automaticActor("Pictures and names (automatic)");
	if (!actor) {
		return null;
	}
	const items = await StoreItemModel.find(
		{
			$or: [
				{ image: { $in: [null, ""] }, type: { $in: PICTURE_TYPES } },
				{ name: "Ragequit", type: LEAVE_MESSAGE },
				{ name: DOUBLE_THEME },
			],
		},
		{ image: 1, name: 1, type: 1 }
	)
		.sort({ _id: 1 })
		.lean<ItemRow[]>();
	const report: ItemLooksReport = { changed: [], skipped: [] };
	for (const item of items) {
		const name = correctName(item);
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a few items, each its own transaction
			await updateStaffItem(actor, String(item._id), {
				confirmOwned: true,
				name,
				reason: FIX_ITEM_LOOKS_REASON,
				...(needsPicture(item) ? { image: TITLE_ITEM_IMAGE } : {}),
			});
			report.changed.push(name);
		} catch (error) {
			if (!(error instanceof StaffItemError)) {
				throw error;
			}
			report.skipped.push(`${item.name}: ${error.message}`);
		}
	}
	await markers.insertOne({
		_id: FIX_ITEM_LOOKS_ID,
		at: new Date(),
		...report,
	});
	return report;
}
