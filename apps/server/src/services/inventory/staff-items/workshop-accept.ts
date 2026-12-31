// Accepting a Workshop submission (#646): an item is listed in the shop, or
// where its creator meant it to go, in the accept's transaction, and its
// files are asked to be published (#679). Its creator gets a copy (#473,
// ./workshop-creator-copy). The listing itself: ./submission.
//
// Only the staff vote accepts (#1824, ../../workshop-reviews/vote.ts): what
// is here runs in the transaction of the vote that decided it.
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import type { StaffItemSaveInput } from "@hype/contracts/staff-items";
import { acceptedItemImage } from "@hype/contracts/workshop-item-image";
import { mongoose, WorkshopSubmissionModel } from "@hype/db";

import { filesOf, requestPublish } from "../../workshop/publish/request";
import { acceptSubmission } from "../../workshop/submissions";
import type { ItemActor } from "./audit";
import { checkNewStaffItem, createStaffItem } from "./mutations";
import { StaffItemError } from "./rules";
import {
	type SubmissionDoc,
	usedBy,
	WORKSHOP_LISTING_REASON,
	workshopListing,
} from "./submission";
import { giveCreatorCopy } from "./workshop-creator-copy";
import {
	holdForFiles,
	requestItemPublish,
	waitsForFiles,
} from "./workshop-hold";
import {
	fixedByPlace,
	placeItem,
	planPlacement,
	type WorkshopPlan,
} from "./workshop-place";

type Session = mongoose.ClientSession;

/** The submission when accepting it makes a store item, or null. */
export async function itemToMake(
	submissionId: string,
	session?: Session
): Promise<SubmissionDoc | null> {
	const doc = await WorkshopSubmissionModel.findById(submissionId)
		.session(session ?? null)
		.lean<SubmissionDoc>();
	if (!doc || doc.deleted || doc.type !== "Item") {
		return null;
	}
	return (await usedBy([doc._id])).has(String(doc._id)) ? null : doc;
}

export interface WorkshopListingPlan {
	/** The body the item is made with. */
	input: StaffItemSaveInput;
	plan: WorkshopPlan;
	/** The values it has as submitted, or null when they can't be sold. */
	submitted: StaffItemValues | null;
}

/**
 * The store item an accept makes, and where it goes (#1352). Without values
 * from staff it is the submission's own, and one that can't be sold as it is
 * is refused (409): an accepted item is always in the shop (#1330). Staff's
 * values never bring the Workshop thumbnail back as the picture (#1364), nor
 * put an item in the Shop that goes somewhere it is not sold.
 */
export async function planWorkshopItem(
	doc: SubmissionDoc,
	fromStaff: StaffItemSaveInput | null
): Promise<WorkshopListingPlan> {
	const listing = workshopListing(doc);
	if (fromStaff) {
		const { after } = checkNewStaffItem({ isRoot: true }, fromStaff);
		const { image, problem } = acceptedItemImage(
			after.type,
			after.image,
			doc,
			after.function
		);
		if (image === null) {
			throw new StaffItemError(
				409,
				"SUBMISSION_NOT_LISTABLE",
				`This item cannot go in the shop as it is. ${problem} Root can set its picture in the Item Editor.`
			);
		}
		const plan = await planPlacement(doc, { ...after, image });
		return {
			input: { ...fromStaff, ...fixedByPlace(plan), image },
			plan,
			submitted: listing.values,
		};
	}
	if (listing.values === null) {
		throw new StaffItemError(
			409,
			"SUBMISSION_NOT_LISTABLE",
			`This item cannot go in the shop as it is. ${listing.problem} Root can set its values in the Item Editor.`
		);
	}
	const plan = await planPlacement(doc, listing.values);
	return {
		input: { ...plan.values, reason: WORKSHOP_LISTING_REASON },
		plan,
		submitted: listing.values,
	};
}

/**
 * The staff vote accepted it, in the vote's transaction. An item that no
 * store item was made from yet is created (with the values staff voted on),
 * put where it goes, and its files are asked to be published. `actor` cast
 * the deciding vote. The caller clears the item caches after the commit.
 */
export async function acceptWorkshopSubmission(
	actor: ItemActor,
	submissionId: string,
	fromStaff: StaffItemSaveInput | null,
	session: Session
): Promise<void> {
	const reviewer = {
		id: actor.id,
		role: actor.role,
		steamId: actor.steamId ?? null,
	};
	const doc = await itemToMake(submissionId, session);
	if (!doc) {
		const { type } = await acceptSubmission(reviewer, submissionId, session);
		if (type === "Item") {
			await publishAgain(submissionId, session);
		}
		return;
	}
	const { input, plan } = await planWorkshopItem(doc, fromStaff);
	const hold = await holdForFiles(submissionId, input);
	await createStaffItem(
		{ ...actor, isRoot: true },
		{ ...input, ...hold.prices },
		{
			inTransaction: async (tx) => {
				await acceptSubmission(reviewer, submissionId, tx);
				const heldPlace = await placeItem(tx, plan, submissionId, {
					actorId: actor.id,
					waits: waitsForFiles(hold),
				});
				await requestItemPublish(tx, submissionId, { ...hold, heldPlace });
				await giveCreatorCopy(tx, submissionId);
			},
			session,
			submissionId,
		}
	);
}

/** Its item is there already: publish it, or bring it back (#679). */
async function publishAgain(
	submissionId: string,
	session: Session
): Promise<void> {
	const made = await usedBy([new mongoose.Types.ObjectId(submissionId)]);
	const itemId = made.get(submissionId);
	if (!itemId) {
		return;
	}
	await requestPublish(session, {
		heldCurrency: "credits",
		heldPrice: null,
		itemId,
		submissionId,
		...(await filesOf(submissionId)),
	});
	await giveCreatorCopy(session, submissionId);
}
