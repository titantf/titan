// Screenshot submissions, the staff side: accept onto the weare wall or into
// the gallery of a map (./submissions-place.ts), reject with a reason. Every
// decision is final, written to the staff log and sent to the player as a
// notification in the same transaction. After it commits, the decision pays the staff member admin XP once (#1164).
//
// Accept: claim the row (pending → accepting, with a lease), write the
// wall's files to the public bucket in the gallery layout
// (galleryObjectKeys: every width as WebP plus the original), add the
// GalleryImage (idempotent per key), then mark it accepted. A failure on
// the way puts the row back to pending; one whose server stopped goes back
// once its lease is stale (./submissions-take-back.ts). Reject: pending →
// rejected, then the pending file is deleted.
//
// A video (#1141) is accepted with its still: the bucket copies the mp4 beside
// it before the wall shows it, and a failed accept takes that copy back.
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	type GalleryRejectReason,
	galleryRejectLabel,
} from "@hype/contracts/gallery-submissions";
import { GalleryImageModel, GallerySubmissionModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { adminXpForGallery } from "../admin-xp/hooks-site";
import { notify } from "../core/notifications";
import { loadProfileCards } from "../core/user-cards";
import { shareThings } from "../social/moment-events-site";
import { addGalleryImage, galleryObjectKeys, galleryVideoKey } from "./images";
import { closed, type SubmissionRow, submissionNotFound } from "./submissions";
import {
	averageColor,
	GallerySubmissionError,
	wallWidths,
} from "./submissions-picture";
import {
	mapForPlace,
	nounOf,
	placeOf,
	setOfPlace,
	wordsFor,
} from "./submissions-place";
import { pendingKey, submissionStores } from "./submissions-storage";
import { undoAccept } from "./submissions-take-back";
import { wallDate, wallFileName, yearOfRow } from "./submissions-year";
import { pendingVideoKey, videoStore } from "./videos-storage";

export const NOTIFY_TYPES = {
	accepted: "gallery.submission_accepted",
	rejected: "gallery.submission_rejected",
} as const;

/** Why a row could not be claimed: gone (404) or decided already (409). */
async function notClaimable(id: string): Promise<GallerySubmissionError> {
	const row = await GallerySubmissionModel.findById(id, {
		status: 1,
		storedAt: 1,
		video: 1,
	}).lean<Pick<SubmissionRow, "status" | "storedAt" | "video">>();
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
		`This ${nounOf(row)} ${what}.`
	);
}

/** A decision pays the staff member admin XP once (never throws, #1164). */
const decisionXp = (
	staff: StaffActor,
	row: SubmissionRow,
	decision: "accepted" | "rejected"
) =>
	adminXpForGallery({
		decision,
		player: { steamId: row.steamId, userId: row.userId },
		staffId: staff.id,
		submissionId: String(row._id),
	});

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
	/** undefined keeps the player's choice. */
	showName?: boolean;
	/** undefined keeps the player's year. */
	year?: number;
}

const pick = (edit: string | null | undefined, kept?: string | null) =>
	(edit === undefined ? kept : edit) || undefined;

const fileGone = () =>
	new GallerySubmissionError(
		410,
		CODES.fileGone,
		"The file is gone (pending files are deleted after 7 days). Reject it instead."
	);

/**
 * The same picture was there before this accept (two players sent it in): it
 * must be shown, and for a map in the gallery of that map. Else the player
 * would read that it is up while nobody can see it.
 */
async function assertShown(
	imageId: string,
	row: SubmissionRow,
	map: string | undefined
): Promise<void> {
	const image = await GalleryImageModel.findById(imageId, {
		hidden: 1,
		map: 1,
	}).lean();
	const elsewhere = placeOf(row) === "map" && image?.map !== map;
	if (image && !image.hidden && !elsewhere) {
		return;
	}
	throw new GallerySubmissionError(
		409,
		CODES.alreadyDecided,
		image && !image.hidden
			? `The same ${nounOf(row)} is in the gallery of ${image.map ?? "another map"} already. Reject this one.`
			: `The same ${nounOf(row)} was taken down before. Reject this one.`
	);
}

/** Copies a waiting video to its public place. Takes a while for a big one. */
async function publishVideo(id: string, galleryKey: string): Promise<void> {
	const videos = videoStore();
	if (!videos) {
		throw closed();
	}
	const kept = pendingVideoKey(id);
	if ((await videos.size(kept)) === null) {
		throw fileGone();
	}
	await videos.publish(kept, galleryVideoKey(galleryKey));
}

/** The waiting files of a decided post. The bucket's 7-day rule gets the rest. */
async function removeWaiting(row: SubmissionRow): Promise<void> {
	const id = String(row._id);
	await submissionStores()
		?.pending.delete(pendingKey(id))
		.catch(() => undefined);
	if (row.video) {
		await videoStore()
			?.remove(pendingVideoKey(id))
			.catch(() => undefined);
	}
}

/** Puts a pending post on the weare wall or in its map's gallery. */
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
		{ _id, status: "pending", storedAt: { $ne: null } },
		{ $set: { claimedAt: new Date(), status: "accepting" } },
		{ returnDocument: "after" }
	).lean<SubmissionRow & { claimedAt: Date }>();
	if (!claimed) {
		throw await notClaimable(id);
	}
	const lease = {
		_id,
		claimedAt: claimed.claimedAt,
		status: "accepting" as const,
	};
	const place = placeOf(claimed);
	const set = setOfPlace(place);
	const video = claimed.video ?? null;
	const noun = nounOf(claimed);
	// The gallery row this run added, taken back if the accept fails after it.
	let added: string | null = null;
	/** The public bucket has this run's copy of the video. */
	let published = false;
	try {
		const map = await mapForPlace(place, pick(edits.map, claimed.map));
		const webp = await stores.pending.get(pendingKey(id));
		if (!webp) {
			throw fileGone();
		}
		// First, so a video that is gone leaves no stills in public.
		if (video) {
			await publishVideo(id, claimed.galleryKey);
			published = true;
		}
		const keys = galleryObjectKeys(set, claimed.galleryKey, "webp");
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
		const showName = edits.showName ?? claimed.showName !== false;
		const year = edits.year ?? yearOfRow(claimed);
		const words = wordsFor({ map, place, video });
		// A big video takes its time: only an accept that still holds the post
		// may show it.
		if (!(await GallerySubmissionModel.exists(lease))) {
			throw await notClaimable(id);
		}
		const image = await addGalleryImage({
			caption,
			color: await averageColor(webp),
			credit: showName
				? {
						name: card?.name || "Titan player",
						steamId: claimed.steamId ?? card?.steamId ?? undefined,
						userId,
					}
				: undefined,
			ext: "webp",
			height: claimed.height,
			key: claimed.galleryKey,
			map,
			name: wallFileName(claimed, year),
			set,
			size: webp.length,
			source: "submission",
			...(video
				? { video: { bytes: video.bytes, seconds: video.seconds ?? undefined } }
				: {}),
			width: claimed.width,
			...wallDate(claimed, year, now),
		});
		added = image.created ? image.id : null;
		if (!image.created) {
			await assertShown(image.id, claimed, map);
		}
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
						showName,
						status: "accepted",
						year,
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
				`accepted ${noun} submission ${id} by ${card?.name || userId} (${claimed.steamId ?? userId}) ${words.onto} as ${claimed.galleryKey}`,
				{ session }
			);
			await notify(
				{
					category: "system",
					...words.accepted,
					payload: { submissionId: id },
					recipientId: claimed.userId,
					title: video ? "Video accepted" : "Screenshot accepted",
					type: NOTIFY_TYPES.accepted,
				},
				session
			);
			// Only a picture that names its player on the wall (#1739). The feed
			// has no words for a video yet.
			if (showName && place === "wall" && !video) {
				await shareThings(
					"screenshot_shared",
					claimed.userId,
					[{ id: claimed.galleryKey, name: caption || map || "Screenshot" }],
					{ session }
				);
			}
			return done;
		});
		// Public now; the pending copy has done its job.
		await removeWaiting(row);
		await decisionXp(staff, row, "accepted");
		return row;
	} catch (error) {
		await undoAccept(lease, claimed, { added, published });
		throw error;
	}
}

export interface RejectInput {
	note?: string;
	reason: GalleryRejectReason;
}

/** Turns a pending post down and deletes its files. */
export async function rejectSubmission(
	staff: StaffActor,
	id: string,
	input: RejectInput
): Promise<SubmissionRow> {
	if (!submissionStores()) {
		throw closed();
	}
	const _id = asObjectId(id);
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
		const label = galleryRejectLabel(input.reason, Boolean(done.video));
		const said = input.note ? `${label}: ${input.note}` : label;
		await logStaffAction(
			staff,
			`rejected ${nounOf(done)} submission ${id} by ${done.steamId ?? String(done.userId)}. Reason: ${said}`,
			{ session }
		);
		const { href, message } = wordsFor(done).rejected;
		await notify(
			{
				category: "system",
				href,
				message: `${message} Reason: ${said}`,
				payload: { submissionId: id },
				recipientId: done.userId,
				title: done.video ? "Video not accepted" : "Screenshot not accepted",
				type: NOTIFY_TYPES.rejected,
			},
			session
		);
		return done;
	});
	await removeWaiting(row);
	await decisionXp(staff, row, "rejected");
	return row;
}
