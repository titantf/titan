// The creator's own copy of an accepted Workshop item (#473): one copy per
// submission, given in the transaction that accepts it or makes its store
// item. `creatorCopyAt` on the submission is the once-only guard: it is set
// in that transaction, so a second accept or a racing one gives nothing.
//
// Only creators: a submission marked as a reupload gets no copy. Items
// accepted before this existed are counted by `checkCreatorCopies`. A copy
// staff gave by hand counts as given. A copy from before the item history
// (bought or given, nobody can tell) is `unclear`: listed for staff, never
// topped up.
import {
	cleanItemName,
	InventoryItemModel,
	ItemHistoryModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../../lib/request-log";
import { notifyUser } from "../../workshop/common";
import { grantItems } from "../items";
import { itemOf } from "./workshop-place";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** `ref.type` of the history entry of a creator's copy. */
export const CREATOR_COPY_REF = "WorkshopSubmission";

/** Origins of a copy the site or staff gave, not one the player bought or won. */
const GIVEN_ORIGINS = ["reward", "staff"];
/** Origins of a copy older than the item history. */
const OLD_ORIGINS = ["import", "unknown"];

export type CreatorCopyState =
	/** The creator has had their copy. */
	| "given"
	/** Accepted, item made, no copy yet. */
	| "missing"
	/** The creator has no profile to give it to. */
	| "noAccount"
	/** No store item was made from the submission. */
	| "noItem"
	/** Submitted as a reupload, not by its creator. */
	| "notCreator"
	/** They have a copy older than the item history. */
	| "unclear";

interface CreatorDoc {
	_id: ObjectId;
	author?: boolean | null;
	creatorCopyAt?: Date | null;
	userId: ObjectId;
}

interface CreatorCopy {
	itemId: ObjectId | null;
	state: CreatorCopyState;
	steamId: string;
}

const CREATOR_FIELDS = { author: 1, creatorCopyAt: 1, userId: 1 };

async function stateOf(
	doc: CreatorDoc,
	session: Session
): Promise<CreatorCopy> {
	const answer = (
		state: CreatorCopyState,
		itemRef: ObjectId | null = null,
		steamId = ""
	): CreatorCopy => ({ itemId: itemRef, state, steamId });
	if (doc.creatorCopyAt) {
		return answer("given");
	}
	if (!doc.author) {
		return answer("notCreator");
	}
	const itemId = await itemOf(String(doc._id), session);
	if (!itemId) {
		return answer("noItem");
	}
	const { userId } = doc;
	const profile = await ProfileModel.findOne(
		{ userId },
		{ steamId: 1 },
		{ session }
	).lean<{ steamId?: string | null }>();
	if (!profile) {
		return answer("noAccount", itemId);
	}
	const made = await ItemHistoryModel.find(
		{ event: "created", holderId: userId, itemId, userIds: userId },
		{ origin: 1 },
		{ session }
	).lean<{ origin?: string }[]>();
	const origins = made.map((row) => row.origin ?? "unknown");
	if (origins.some((origin) => GIVEN_ORIGINS.includes(origin))) {
		return answer("given", itemId);
	}
	// A row without a serial has no history entry yet.
	const old =
		origins.some((origin) => OLD_ORIGINS.includes(origin)) ||
		(await InventoryItemModel.exists({
			itemId,
			serial: null,
			userId,
		}).session(session));
	return old
		? answer("unclear", itemId)
		: answer("missing", itemId, profile.steamId ?? "");
}

/**
 * Give the creator of an accepted item submission their copy, in `session`'s
 * transaction. True when a copy was made now.
 */
export async function giveCreatorCopy(
	session: Session,
	submissionId: ObjectId | string
): Promise<boolean> {
	const doc = await WorkshopSubmissionModel.findOne(
		{
			_id: submissionId,
			deleted: { $ne: true },
			result: "accepted",
			type: "Item",
		},
		CREATOR_FIELDS,
		{ session }
	).lean<CreatorDoc>();
	if (!doc) {
		return false;
	}
	const { itemId, state, steamId } = await stateOf(doc, session);
	if (state !== "missing" || !itemId) {
		return false;
	}
	const claimed = await WorkshopSubmissionModel.updateOne(
		{ _id: doc._id, creatorCopyAt: null },
		{ $set: { creatorCopyAt: new Date() } },
		{ session, timestamps: false }
	);
	if (claimed.modifiedCount === 0) {
		return false;
	}
	await grantItems({ steamId, userId: doc.userId }, itemId, 1, session, {
		cause: {
			activity: "workshop",
			feed: false,
			origin: "reward",
			ref: { id: doc._id, type: CREATOR_COPY_REF },
		},
	});
	const item = await StoreItemModel.findById(
		itemId,
		{ name: 1 },
		{ session }
	).lean<{ name: string }>();
	await notifyUser(
		doc.userId,
		{
			message: `Your own copy of ${cleanItemName(item?.name ?? "your item")} is in your inventory. Thank you for making it!`,
			payload: {
				href: "/inventory",
				itemId: String(itemId),
				workshopId: String(doc._id),
			},
			title: "Your Workshop Item",
			type: "workshop.creator_copy",
		},
		session
	);
	return true;
}

export interface CreatorCopyCounts {
	/** Accepted item submissions (not deleted). */
	accepted: number;
	/** Submissions whose copy this run could not give (apply only). */
	failed: string[];
	given: number;
	/** Given by this run (apply only). */
	givenNow: number;
	/** Submissions whose creator has no copy; `givenNow` of them were given one. */
	missing: string[];
	noAccount: number;
	noItem: number;
	notCreator: number;
	/** Submissions staff have to look at. */
	unclear: string[];
}

/**
 * Check every accepted item submission. Counts only unless `apply`, which
 * gives the missing copies, one transaction each. Safe to run again.
 */
export async function checkCreatorCopies({
	apply,
	signal,
}: {
	apply: boolean;
	signal?: AbortSignal;
}): Promise<CreatorCopyCounts> {
	const docs = await WorkshopSubmissionModel.find(
		{ deleted: { $ne: true }, result: "accepted", type: "Item" },
		CREATOR_FIELDS
	)
		.sort({ createdAt: 1, _id: 1 })
		.lean<CreatorDoc[]>();
	const counts: CreatorCopyCounts = {
		accepted: docs.length,
		failed: [],
		given: 0,
		givenNow: 0,
		missing: [],
		noAccount: 0,
		noItem: 0,
		notCreator: 0,
		unclear: [],
	};
	for (const doc of docs) {
		if (signal?.aborted) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: a few small reads per item, in order
		const { state } = await withTransaction((session) => stateOf(doc, session));
		if (state === "missing" || state === "unclear") {
			counts[state].push(String(doc._id));
		} else {
			counts[state] += 1;
		}
		if (apply && state === "missing") {
			await giveMissing(String(doc._id), counts);
		}
	}
	return counts;
}

async function giveMissing(
	submissionId: string,
	counts: CreatorCopyCounts
): Promise<void> {
	try {
		if (
			await withTransaction((session) => giveCreatorCopy(session, submissionId))
		) {
			counts.givenNow += 1;
		}
	} catch (error) {
		counts.failed.push(submissionId);
		logEvent(
			"warn",
			{ action: "workshop.creator_copy_failed", submissionId },
			error
		);
	}
}
