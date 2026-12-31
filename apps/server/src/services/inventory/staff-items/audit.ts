// THE one place a staff change to an item is recorded. Every change is
// written twice, in the same transaction as the change itself: an
// `item_changes` row (the item's history: the stored value of each field
// before and after, the reason, the copies players held; append only, and
// what a revert reads) and one line in the staff log (/admin/logs) through
// `logStaffAction`. When the audit-trail build lands, swap the
// `logStaffAction` call in `recordChange` for its helper: nothing else in
// the item services writes audit rows.
import {
	formatStaffItemValue,
	STAFF_ITEM_FIELD_BY_KEY,
	type StaffItemFieldChange,
} from "@hype/contracts/staff-item-registry";
import type { StaffItemChangeAction } from "@hype/contracts/staff-items";
import {
	cleanItemName,
	type mongoose,
	ShopDailySaleModel,
	StoreItemChangeModel,
} from "@hype/db";

import { logStaffAction } from "../../admin/logs";
import { CATALOG_CACHE_PREFIX } from "../../commerce/catalog";
import { clearCatalogCache } from "../../game/store/catalog";
import { clearCache } from "../../stats/cache";
import { invalidateStoreCatalog } from "../catalog-cache";

/** The staff member making the change. */
export interface ItemActor {
	id: string;
	isRoot: boolean;
	name: string;
	/** Site role string of the user (the workshop accept service reads it). */
	role: string;
	steamId?: string | null;
}

export interface CopiesHeld {
	copies: number;
	players: number;
}

export interface ChangeEntry {
	action: StaffItemChangeAction;
	changes: StaffItemFieldChange[];
	item: { _id: mongoose.Types.ObjectId; name: string; quality: string };
	/** Copies players held when the change was made. */
	owned: CopiesHeld;
	reason: string;
	revertOf?: mongoose.Types.ObjectId;
	sourceItemId?: mongoose.Types.ObjectId;
	submissionId?: mongoose.Types.ObjectId;
}

const VERB: Record<StaffItemChangeAction, string> = {
	bulk: "bulk edited",
	create: "created",
	duplicate: "duplicated",
	edit: "edited",
	restore: "restored",
	retire: "retired",
	revert: "reverted a change to",
};

const changeText = (change: StaffItemFieldChange): string =>
	`${STAFF_ITEM_FIELD_BY_KEY[change.field].label.toLowerCase()} ${formatStaffItemValue(change.field, change.before)} -> ${formatStaffItemValue(change.field, change.after)}`;

const heldText = ({ copies, players }: CopiesHeld): string =>
	`${copies} ${copies === 1 ? "copy" : "copies"} held by ${players} ${players === 1 ? "player" : "players"}`;

/** `edited item "Epic Sword" (id): price 10.00 -> 5.00 [12 copies held by 3 players] reason: …` */
export function auditLine(entry: ChangeEntry): string {
	const label =
		`${entry.item.quality} ${cleanItemName(entry.item.name)}`.trim();
	const parts = [`${VERB[entry.action]} item "${label}" (${entry.item._id})`];
	if (entry.changes.length > 0) {
		parts.push(`: ${entry.changes.map(changeText).join("; ")}`);
	}
	parts.push(` [${heldText(entry.owned)}]`);
	if (entry.sourceItemId) {
		parts.push(` from item ${entry.sourceItemId}`);
	}
	if (entry.submissionId) {
		parts.push(` from workshop submission ${entry.submissionId}`);
	}
	if (entry.revertOf) {
		parts.push(` (undoes change ${entry.revertOf})`);
	}
	if (entry.reason) {
		parts.push(` reason: ${entry.reason}`);
	}
	return parts.join("");
}

/** Whether the sale an item had before `entry` was its daily deal. */
async function wasDailyDeal(
	session: mongoose.ClientSession,
	{ changes, item }: ChangeEntry
): Promise<boolean> {
	const before = changes.find((change) => change.field === "sale")?.before;
	if (typeof before !== "number" || before <= 0) {
		return false;
	}
	const deal = await ShopDailySaleModel.exists({
		endedAt: null,
		picks: { $elemMatch: { itemId: item._id, sale: before } },
	}).session(session);
	return deal !== null;
}

/** Write the history row and the staff log line (inside the transaction). */
export async function recordChange(
	session: mongoose.ClientSession,
	actor: ItemActor,
	entry: ChangeEntry
): Promise<void> {
	// Read before the item leaves the picks below.
	const dailyDeal = await wasDailyDeal(session, entry);
	await StoreItemChangeModel.create(
		[
			{
				action: entry.action,
				actorId: actor.id,
				actorName: actor.name,
				changes: entry.changes,
				dailyDeal: dailyDeal || undefined,
				itemId: entry.item._id,
				ownedCopies: entry.owned.copies,
				ownedPlayers: entry.owned.players,
				reason: entry.reason,
				revertOf: entry.revertOf,
				sourceItemId: entry.sourceItemId,
				submissionId: entry.submissionId,
			},
		],
		{ session }
	);
	if (entry.changes.some((change) => change.field === "sale")) {
		// A sale set by staff wins over the item's daily deal: it is theirs
		// now, so the end of the day (commerce/daily-sales.ts) leaves it on.
		await ShopDailySaleModel.updateMany(
			{ endedAt: null },
			{ $pull: { picks: { itemId: entry.item._id } } },
			{ session }
		);
	}
	await logStaffAction(actor, auditLine(entry), { session });
}

/**
 * After every committed change: make the game servers and this process see
 * it. The save moved the item's `updatedAt`, which IS the shop catalog
 * revision (`catalog` server section: the newest StoreItem `updatedAt`);
 * clearing the section's 10 s copy makes the next server sync report the new
 * revision, and plugins then fetch `GET /api/game/v1/catalog?since=<rev>`
 * (a retired or unpriced item arrives as `gone`). The inventory's item copy
 * (catalog-cache.ts) and the shared site shop pages (commerce/catalog.ts)
 * are dropped too. Other API processes catch up when their own copies
 * expire (60 s, 30 s and 10 s).
 */
export function invalidateItemCaches(): void {
	invalidateStoreCatalog();
	clearCatalogCache();
	clearCache(CATALOG_CACHE_PREFIX);
}

export const NO_COPIES: CopiesHeld = { copies: 0, players: 0 };
