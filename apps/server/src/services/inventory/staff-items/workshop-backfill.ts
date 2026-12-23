// Item submissions accepted in the workshop but not in the shop: accepted
// before the accept listed them (#646), or with no price before an accept
// priced them (#1330). Each accepted item submission with no store item made
// from it is listed the way an accept lists it now (`listingOf`), recorded
// on the item's history with the submission, and its creator gets a copy
// (#473). Safe to run again: a listed submission is skipped, and the unique
// index on item_changes.submissionId refuses a second item. A store item with the same name, made by hand, is
// left to staff (counted, never touched). Counts only unless `apply`. The
// `workshop-shop-listing` job (jobs/pkg-workshop.ts) runs it on each deploy
// and hourly.
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import {
	type mongoose,
	StoreItemChangeModel,
	StoreItemModel,
	UserModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import type { ItemActor } from "./audit";
import { createStaffItem } from "./mutations";
import { listingOf, WORKSHOP_LISTING_REASON } from "./submission";
import { giveCreatorCopy } from "./workshop-creator-copy";
import { holdForFiles, requestItemPublish } from "./workshop-hold";

export interface WorkshopBackfillCounts {
	/** Accepted item submissions (not deleted). */
	accepted: number;
	/** A store item was already made from the submission. */
	alreadyListed: number;
	/** Not sellable as it is (not a shop category, no function). */
	cannotList: number;
	/** Submissions whose listing this run tried and could not save (apply only). */
	failed: string[];
	/** Listed by this run (apply only). */
	listed: number;
	/** A store item of the same name exists, not linked: left to staff. */
	sameName: number;
	/** Would be listed by an apply run. */
	toList: number;
}

type SubmissionDoc = Parameters<typeof listingOf>[0];

export async function backfillWorkshopListings({
	actor,
	apply,
}: {
	/** The staff member the history rows name (apply only). */
	actor?: ItemActor;
	apply: boolean;
}): Promise<WorkshopBackfillCounts> {
	if (apply && !actor) {
		throw new Error("backfillWorkshopListings: apply needs an actor");
	}
	const docs = await WorkshopSubmissionModel.find({
		deleted: { $ne: true },
		result: "accepted",
		type: "Item",
	})
		.sort({ createdAt: 1 })
		.lean<SubmissionDoc[]>();
	const linkRows = await StoreItemChangeModel.find(
		{ submissionId: { $in: docs.map((doc) => doc._id) } },
		{ submissionId: 1 }
	).lean();
	const linked = new Set(linkRows.map((row) => String(row.submissionId)));
	const open = docs.filter((doc) => !linked.has(String(doc._id)));
	const listings = open.flatMap((doc) => {
		const values = listingOf(doc);
		return values ? [{ id: String(doc._id), values }] : [];
	});
	const named = await StoreItemModel.find(
		{ name: { $in: listings.map((listing) => listing.values.name) } },
		{ name: 1 }
	).lean<{ name: string }[]>();
	const taken = new Set(named.map((item) => item.name));
	const toList = listings.filter((listing) => !taken.has(listing.values.name));
	const counts: WorkshopBackfillCounts = {
		accepted: docs.length,
		alreadyListed: docs.length - open.length,
		cannotList: open.length - listings.length,
		failed: [],
		listed: 0,
		sameName: listings.length - toList.length,
		toList: toList.length,
	};
	if (apply && actor) {
		const run = await listInTurn({ ...actor, isRoot: true }, toList);
		counts.failed = run.failed;
		counts.listed = run.listed;
	}
	return counts;
}

/**
 * The history's actor for what a job does and no staff member made by hand:
 * the earliest root account, else the earliest admin (#646: no individual
 * staff member, `item_changes.actorId` is required), named as the job.
 */
export async function automaticActor(name: string): Promise<ItemActor | null> {
	for (const role of ["root", "admin"]) {
		// biome-ignore lint/performance/noAwaitInLoops: at most two lookups, in order
		const user = await UserModel.findOne({ role }, { _id: 1 })
			.sort({ _id: 1 })
			.lean<{ _id: mongoose.Types.ObjectId }>();
		if (user) {
			return {
				id: String(user._id),
				isRoot: true,
				name,
				role,
				steamId: null,
			};
		}
	}
	return null;
}

/**
 * The `workshop-shop-listing` job: lists every accepted item submission that
 * is not in the shop and can be sold as it is. Null without a staff account
 * to name (an empty database).
 */
export async function listAcceptedWorkshopItems() {
	const actor = await automaticActor("Workshop shop listing (automatic)");
	return actor ? await backfillWorkshopListings({ actor, apply: true }) : null;
}

/**
 * One item, one transaction, one after the other. An item that cannot be
 * saved is counted and skipped: it does not keep the others out of the shop.
 */
async function listInTurn(
	actor: ItemActor,
	listings: { id: string; values: StaffItemValues }[]
): Promise<{ failed: string[]; listed: number }> {
	const failed: string[] = [];
	let listed = 0;
	for (const { id, values } of listings) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one small transaction per item, in order
			const hold = await holdForFiles(id, values.price);
			await createStaffItem(
				actor,
				{ ...values, price: hold.price, reason: WORKSHOP_LISTING_REASON },
				{
					inTransaction: async (session) => {
						await requestItemPublish(session, id, hold);
						await giveCreatorCopy(session, id);
					},
					submissionId: id,
				}
			);
			listed += 1;
		} catch {
			failed.push(id);
		}
	}
	return { failed, listed };
}
