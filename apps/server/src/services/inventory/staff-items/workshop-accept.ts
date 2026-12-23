// Accepting a Workshop submission (#646): an item is listed in the shop, or
// where its creator meant it to go, in the accept's transaction, and its
// files are asked to be published (#679). Its creator gets a copy (#473,
// ./workshop-creator-copy). The listing itself: ./submission.
import { WorkshopSubmissionModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { forbiddenError, isModerator } from "../../workshop/common";
import { requestPublish, uploadOf } from "../../workshop/publish/request";
import { acceptSubmission } from "../../workshop/submissions";
import type { ItemActor } from "./audit";
import { createStaffItem } from "./mutations";
import { StaffItemError } from "./rules";
import {
	type SubmissionDoc,
	usedBy,
	WORKSHOP_LISTING_REASON,
	workshopListing,
} from "./submission";
import { giveCreatorCopy } from "./workshop-creator-copy";
import { holdForFiles, requestItemPublish } from "./workshop-hold";
import { placeItem, planPlacement } from "./workshop-place";

export interface WorkshopAcceptResult {
	/** Where the accept put it ("Shop", "Supply Store", ...), when it made an item. */
	destination?: string;
	/** It goes on sale when its files are published, not at once (#679). */
	held?: boolean;
	/** The store item the accept made, or null. */
	itemId: string | null;
	result: "accepted";
	tickets: number;
}

/**
 * POST /workshop/submissions/:id/accept. An item submission that no store
 * item was made from yet is listed in the shop with its own values, in the
 * accept's transaction: both or neither (#646). The values are the
 * submission's, not an edit by the reviewer, so the owner-only fields of the
 * Item Editor do not apply; the accept itself needs a moderator. An item
 * that cannot be sold as it is is not accepted (409): an accepted item is
 * always in the shop (#1330). Staff make it in the Item Editor ("Save and
 * accept") or close it. Other submissions are only accepted.
 */
export async function acceptWorkshopSubmission(
	actor: ItemActor,
	submissionId: string
): Promise<WorkshopAcceptResult> {
	if (!isModerator(actor.role)) {
		throw forbiddenError();
	}
	const reviewer = {
		id: actor.id,
		role: actor.role,
		steamId: actor.steamId ?? null,
	};
	const doc =
		await WorkshopSubmissionModel.findById(submissionId).lean<SubmissionDoc>();
	if (!doc || doc.deleted || doc.type !== "Item") {
		return {
			...(await acceptSubmission(reviewer, submissionId)),
			itemId: null,
		};
	}
	const madeItem = (await usedBy([doc._id])).get(String(doc._id));
	if (madeItem) {
		// Its item is there already: publish it, or bring it back (#679).
		const uploadId = await uploadOf(submissionId);
		const again = await withTransaction(async (session) => {
			const done = await acceptSubmission(reviewer, submissionId, session);
			await requestPublish(session, {
				heldPrice: null,
				itemId: madeItem,
				submissionId,
				uploadId,
			});
			await giveCreatorCopy(session, submissionId);
			return done;
		});
		return { ...again, itemId: null };
	}
	const listing = workshopListing(doc);
	if (listing.values === null) {
		throw new StaffItemError(
			409,
			"SUBMISSION_NOT_LISTABLE",
			`This item cannot go in the shop as it is. ${listing.problem} Make it in the Item Editor from this submission ("Save and accept"), or close it.`
		);
	}
	// Where its creator (or a moderator) said it goes, at that price (#1352).
	const plan = await planPlacement(doc, listing.values);
	const hold = await holdForFiles(submissionId, plan.values.price);
	let accepted = { result: "accepted" as const, tickets: 0 };
	const saved = await createStaffItem(
		{ ...actor, isRoot: true },
		{
			...plan.values,
			price: hold.price,
			reason: WORKSHOP_LISTING_REASON,
		},
		{
			inTransaction: async (session) => {
				accepted = await acceptSubmission(reviewer, submissionId, session);
				await placeItem(session, plan, submissionId, actor.id);
				await requestItemPublish(session, submissionId, hold);
				await giveCreatorCopy(session, submissionId);
			},
			submissionId,
		}
	);
	return {
		...accepted,
		destination: plan.resolved.destination.label,
		...(hold.heldPrice === null ? {} : { held: true }),
		itemId: saved.item.id,
	};
}
