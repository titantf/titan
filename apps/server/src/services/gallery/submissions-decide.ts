// Screenshot submissions, the staff side: accept onto the weare wall,
// reject with a reason. Every decision is final, written to the staff log
// and sent to the player as a notification in the same transaction.
//
// Accept: claim the row (pending → accepting, with a lease), write the
// wall's files to the public bucket in the gallery layout
// (galleryObjectKeys: every width as WebP plus the original), add the
// GalleryImage (idempotent per key), then mark it accepted. A failure on
// the way puts the row back to pending; a crashed accept is retaken once
// its lease is stale. Reject: pending → rejected, then the pending file is
// deleted.
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_MY_SUBMISSIONS_HREF,
	GALLERY_REJECT_REASONS,
	type GalleryRejectReason,
} from "@hype/contracts/gallery-submissions";
import { GallerySubmissionModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { notify } from "../core/notifications";
import { loadProfileCards } from "../core/user-cards";
import { addGalleryImage, galleryObjectKeys } from "./images";
import {
	averageColor,
	GallerySubmissionError,
	wallWidths,
} from "./submissions-picture";
import { pendingKey, submissionStores } from "./submissions-storage";
import { closed, type SubmissionRow, submissionNotFound } from "./submissions";

/** How long an accept may run before another staff member may retake it. */
export const ACCEPT_LEASE_MS = 5 * 60_000;

export const NOTIFY_TYPES = {
	accepted: "gallery.submission_accepted",
	rejected: "gallery.submission_rejected",
} as const;

/** Why a row could not be claimed: gone (404) or decided already (409). */
async function notClaimable(id: string): Promise<GallerySubmissionError> {
	const row = await GallerySubmissionModel.findById(id, {
		status: 1,
		storedAt: 1,
	}).lean<Pick<SubmissionRow, "status" | "storedAt">>();
	if (!row?.storedAt) {
		return submissionNotFound();
	}
	const what =
		row.status === "accepting"
			? "is being accepted right now"
			: `was already ${row.status}`;
	return new GallerySubmissionError(
		409,
		CODES.alreadyDecided,
		`This screenshot ${what}.`
	);
}

const asObjectId = (id: string) => {
	if (!mongoose.Types.ObjectId.isValid(id)) {
		throw submissionNotFound();
	}
	return new mongoose.Types.ObjectId(id);
};

export interface AcceptEdits {
	/** undefined keeps the player's text, null clears it. */
	caption?: string | null;
	map?: string | null;
}

const pick = (edit: string | null | undefined, kept?: string | null) =>
	(edit === undefined ? kept : edit) || undefined;

/** Puts a pending screenshot on the weare wall. */
export async function acceptSubmission(
	staff: StaffActor,
	id: string,
	edits: AcceptEdits = {},
	now = new Date()
): Promise<SubmissionRow> {
	const stores = submissionStores();
	if (!stores) {
		throw closed();
	}
	const _id = asObjectId(id);
	const claimed = await GallerySubmissionModel.findOneAndUpdate(
		{
			$or: [
				{ status: "pending" },
				{
					claimedAt: { $lt: new Date(now.getTime() - ACCEPT_LEASE_MS) },
					status: "accepting",
				},
			],
			_id,
			storedAt: { $ne: null },
		},
		{ $set: { claimedAt: now, status: "accepting" } },
		{ returnDocument: "after" }
	).lean<SubmissionRow & { claimedAt: Date }>();
	if (!claimed) {
		throw await notClaimable(id);
	}
	const lease = { _id, claimedAt: claimed.claimedAt, status: "accepting" };
	try {
		const webp = await stores.pending.get(pendingKey(id));
		if (!webp) {
			throw new GallerySubmissionError(
				410,
				CODES.fileGone,
				"The file is gone (pending files are deleted after 7 days). Reject it instead."
			);
		}
		const keys = galleryObjectKeys("weare", claimed.galleryKey, "webp");
		const widths = await wallWidths(webp);
		await Promise.all([
			...widths.map((w) =>
				stores.media.put(keys.widths[w.width as 480], w.bytes, {
					contentType: "image/webp",
				})
			),
			stores.media.put(keys.original, webp, { contentType: "image/webp" }),
		]);
		const userId = String(claimed.userId);
		const card = (await loadProfileCards([userId])).get(userId);
		const caption = pick(edits.caption, claimed.caption);
		const map = pick(edits.map, claimed.map);
		const image = await addGalleryImage({
			caption,
			color: await averageColor(webp),
			credit: {
				name: card?.name || "Titan player",
				steamId: claimed.steamId ?? card?.steamId ?? undefined,
				userId,
			},
			ext: "webp",
			height: claimed.height,
			key: claimed.galleryKey,
			map,
			name: claimed.fileName || `${claimed.galleryKey}.webp`,
			set: "weare",
			size: webp.length,
			source: "submission",
			takenAt: claimed.takenAt,
			width: claimed.width,
		});
		const row = await withTransaction(async (session) => {
			const done = await GallerySubmissionModel.findOneAndUpdate(
				lease,
				{
					$set: {
						caption: caption ?? null,
						decidedAt: new Date(),
						decidedById: new mongoose.Types.ObjectId(staff.id),
						galleryImageId: new mongoose.Types.ObjectId(image.id),
						map: map ?? null,
						status: "accepted",
					},
					$unset: { claimedAt: 1 },
				},
				{ returnDocument: "after", session }
			).lean<SubmissionRow>();
			if (!done) {
				throw await notClaimable(id);
			}
			await logStaffAction(
				staff,
				`accepted screenshot submission ${id} by ${card?.name || userId} (${claimed.steamId ?? userId}) onto the weare wall as ${claimed.galleryKey}`,
				{ session }
			);
			await notify(
				{
					category: "system",
					href: GALLERY_MY_SUBMISSIONS_HREF,
					message: "Your screenshot is on the We Are Titan wall now.",
					payload: { submissionId: id },
					recipientId: claimed.userId,
					title: "Screenshot accepted",
					type: NOTIFY_TYPES.accepted,
				},
				session
			);
			return done;
		});
		// Public now; the pending copy has done its job.
		await stores.pending.delete(pendingKey(id)).catch(() => undefined);
		return row;
	} catch (error) {
		await GallerySubmissionModel.updateOne(lease, {
			$set: { status: "pending" },
			$unset: { claimedAt: 1 },
		});
		throw error;
	}
}

export interface RejectInput {
	note?: string;
	reason: GalleryRejectReason;
}

/** Turns a pending screenshot down and deletes its file. */
export async function rejectSubmission(
	staff: StaffActor,
	id: string,
	input: RejectInput
): Promise<SubmissionRow> {
	const stores = submissionStores();
	if (!stores) {
		throw closed();
	}
	const _id = asObjectId(id);
	const label = GALLERY_REJECT_REASONS[input.reason];
	const said = input.note ? `${label}: ${input.note}` : label;
	const row = await withTransaction(async (session) => {
		const done = await GallerySubmissionModel.findOneAndUpdate(
			{ _id, status: "pending", storedAt: { $ne: null } },
			{
				$set: {
					decidedAt: new Date(),
					decidedById: new mongoose.Types.ObjectId(staff.id),
					rejectNote: input.note ?? null,
					rejectReason: input.reason,
					status: "rejected",
				},
			},
			{ returnDocument: "after", session }
		).lean<SubmissionRow>();
		if (!done) {
			throw await notClaimable(id);
		}
		await logStaffAction(
			staff,
			`rejected screenshot submission ${id} by ${done.steamId ?? String(done.userId)}. Reason: ${said}`,
			{ session }
		);
		await notify(
			{
				category: "system",
				href: GALLERY_MY_SUBMISSIONS_HREF,
				message: `Your screenshot was not added to the wall. Reason: ${said}`,
				payload: { submissionId: id },
				recipientId: done.userId,
				title: "Screenshot not accepted",
				type: NOTIFY_TYPES.rejected,
			},
			session
		);
		return done;
	});
	// The bucket's 7-day rule deletes it anyway when this fails.
	await stores.pending.delete(pendingKey(id)).catch(() => undefined);
	return row;
}
