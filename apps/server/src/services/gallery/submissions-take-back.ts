// What a photo wall accept leaves behind when it does not end: its picture
// or video must not stay public without a decision. A failed accept cleans up
// itself (./submissions-decide.ts); one whose server stopped half way is put
// back in the staff queue by the job `gallery-video-sweep`.
import { GalleryImageModel, GallerySubmissionModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { log } from "evlog";

import { galleryVideoKey } from "./images";
import type { SubmissionRow } from "./submissions";
import { placeOf, setOfPlace } from "./submissions-place";
import { videoStore } from "./videos-storage";

/** An accept that says nothing for this long has stopped. */
export const ACCEPT_LEASE_MS = 10 * 60_000;

type Claimed = SubmissionRow & { claimedAt: Date };

/** The hold one accept, or its clean-up, has on a post. */
export interface AcceptLease {
	_id: SubmissionRow["_id"];
	claimedAt: Date;
	status: "accepting";
}

/**
 * Removes the public copy of a video, unless the wall shows it or an accept
 * other than the given one is about to. Throws when the bucket fails.
 */
async function takeBackVideo(
	galleryKey: string,
	{ _id, claimedAt }: AcceptLease
): Promise<void> {
	const [shown, underway] = await Promise.all([
		GalleryImageModel.exists({ key: galleryKey, set: "weare" }),
		GallerySubmissionModel.exists({
			$nor: [{ _id, claimedAt }],
			galleryKey,
			status: "accepting",
		}),
	]);
	if (!(shown || underway)) {
		await videoStore()?.removePublic(galleryVideoKey(galleryKey));
	}
}

/** Gives a held post back to staff. False when the hold was lost. */
async function release(lease: AcceptLease): Promise<boolean> {
	const { modifiedCount } = await GallerySubmissionModel.updateOne(lease, {
		$set: { status: "pending" },
		$unset: { claimedAt: 1 },
	});
	return modifiedCount === 1;
}

/**
 * Cleans up after an accept that failed: its picture and video go first, then
 * the post waits for staff again. A published video the bucket does not remove
 * keeps the post held, so the clean-up job tries it again.
 */
export async function undoAccept(
	lease: AcceptLease,
	{ galleryKey, video }: Pick<SubmissionRow, "galleryKey" | "video">,
	{ added, published }: { added: string | null; published: boolean }
): Promise<void> {
	const held: AcceptLease = { ...lease, claimedAt: new Date() };
	const { matchedCount } = await GallerySubmissionModel.updateOne(lease, {
		$set: { claimedAt: held.claimedAt },
	});
	// Still ours, so nobody else accepted it: nothing undecided may stay on a
	// public page.
	if (matchedCount === 1 && added) {
		await GalleryImageModel.deleteOne({ _id: added });
	}
	if (video) {
		try {
			await takeBackVideo(galleryKey, matchedCount === 1 ? held : lease);
		} catch (error) {
			log.error({
				action: "gallery.take_back_video",
				error: error instanceof Error ? error.message : String(error),
				message: "The public copy of an undecided video was not removed",
				submissionId: String(lease._id),
			});
			if (published) {
				return;
			}
		}
	}
	await release(held);
}

/**
 * Takes the picture and video of one stopped accept off the wall, then puts
 * the post back to pending. False when the accept ended after all. Throws when
 * the video could not be removed: the post stays held for a later run.
 */
async function reopenOne(
	_id: SubmissionRow["_id"],
	before: Date,
	now: Date
): Promise<boolean> {
	const held: AcceptLease = { _id, claimedAt: now, status: "accepting" };
	const stopped = await withTransaction(async (session) => {
		const row = await GallerySubmissionModel.findOneAndUpdate(
			{ _id, claimedAt: { $lt: before }, status: "accepting" },
			// Held by this run from here: a slow accept cannot end any more.
			{ $set: { claimedAt: now } },
			{ returnDocument: "before", session }
		).lean<Claimed>();
		if (!row) {
			return null;
		}
		const image = await GalleryImageModel.findOne(
			{
				// Added since the claim: an older one was there before this accept.
				_id: {
					$gte: mongoose.Types.ObjectId.createFromTime(
						Math.floor(row.claimedAt.getTime() / 1000)
					),
				},
				key: row.galleryKey,
				set: setOfPlace(placeOf(row)),
				source: "submission",
			},
			{ _id: 1 },
			{ session }
		).lean();
		// Another player's submission of the same picture may have used it.
		const used =
			image &&
			(await GallerySubmissionModel.exists({
				galleryImageId: image._id,
				status: "accepted",
			}).session(session));
		if (image && !used) {
			await GalleryImageModel.deleteOne({ _id: image._id }, { session });
		}
		return row;
	});
	if (!stopped) {
		return false;
	}
	if (stopped.video) {
		await takeBackVideo(stopped.galleryKey, held);
	}
	return await release(held);
}

/**
 * The clean-up (job `gallery-video-sweep`): accepts whose server stopped half
 * way wait for staff again, with nothing of them public. One that fails stays
 * held and is tried again once that hold is stale.
 */
export async function reopenStoppedAccepts(
	now = new Date()
): Promise<{ failed: number; reopened: number }> {
	const counts = { failed: 0, reopened: 0 };
	const before = new Date(now.getTime() - ACCEPT_LEASE_MS);
	const rows = await GallerySubmissionModel.find(
		{ claimedAt: { $lt: before }, status: "accepting" },
		{ _id: 1 }
	).lean<Pick<SubmissionRow, "_id">[]>();
	for (const { _id } of rows) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a clean-up is in no hurry
			if (await reopenOne(_id, before, now)) {
				counts.reopened += 1;
			}
		} catch (error) {
			counts.failed += 1;
			log.error({
				action: "gallery.reopen_accept",
				error: error instanceof Error ? error.message : String(error),
				message: "A stopped photo wall accept was not put back",
				submissionId: String(_id),
			});
		}
	}
	return counts;
}
