// Screenshot submissions, the player's side: send one in, list your own,
// load a picture you may see. Staff decisions are in ./submissions-decide.ts,
// files in ./submissions-storage.ts, the picture checks in
// ./submissions-picture.ts.
//
// A submission row is written before its file (so the daily limit holds
// under parallel uploads) and marked `storedAt` once the file is in the
// pending bucket; rows without `storedAt` are never listed or decided.
//
// A video (#1141) is a submission too, sent in through ./videos-upload.ts and
// ./videos-finish.ts and watched through ./videos-watch.ts.
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_MINE_LIMIT,
	GALLERY_REJECT_REASONS,
	GALLERY_SUBMISSIONS_PATH,
	type GalleryPlace,
	type GalleryRejectReason,
	type GallerySubmissionStatus,
	galleryRejectLabel,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import type {
	GalleryMySubmissions,
	GallerySubmission,
	GallerySubmissionsOpen,
} from "@hype/contracts/gallery-submissions-schemas";
import { nextUtcDay, utcDay } from "@hype/contracts/utc-day";
import {
	GalleryImageModel,
	GallerySubmissionModel,
	GallerySubmitBanModel,
	mongoose,
	RateLimitModel,
} from "@hype/db";

import { galleryObjectKeys } from "./images";
import { alertNewSubmission } from "./submissions-alert";
import {
	GallerySubmissionError,
	prepareScreenshot,
	steamShotTime,
} from "./submissions-picture";
import { mapForPlace, placeOf, setOfPlace } from "./submissions-place";
import { pendingKey, submissionStores } from "./submissions-storage";
import { yearOfRow } from "./submissions-year";
import { videoStore } from "./videos-storage";

type ObjectId = mongoose.Types.ObjectId;

/** The fields of a stored row the services read. */
export interface SubmissionRow {
	_id: ObjectId;
	bytes: number;
	caption?: string | null;
	createdAt: Date;
	decidedAt?: Date | null;
	decidedById?: ObjectId | null;
	fileName?: string | null;
	galleryImageId?: ObjectId | null;
	galleryKey: string;
	height: number;
	map?: string | null;
	place?: GalleryPlace | null;
	rejectNote?: string | null;
	rejectReason?: string | null;
	showName?: boolean | null;
	status: "pending" | "accepting" | "accepted" | "rejected";
	steamId?: string | null;
	storedAt?: Date | null;
	takenAt: Date;
	takenDownAt?: Date | null;
	userId: ObjectId;
	/** Set on a video: the picture is its still. */
	video?: { bytes: number; seconds?: number | null } | null;
	width: number;
	year?: number | null;
}

export const closed = () =>
	new GallerySubmissionError(
		503,
		CODES.closed,
		"Screenshot submissions are closed right now. Try again later."
	);

export const submissionNotFound = () =>
	new GallerySubmissionError(404, CODES.notFound, "No such submission.");

/** An upload not stored after this long never will be (the server stopped). */
const STORE_WAIT_MS = 10 * 60_000;

const startOfUtcDay = (now: Date) =>
	new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** "accepting" is still pending to the player. */
export const publicStatus = (
	status: SubmissionRow["status"]
): GallerySubmissionStatus => (status === "accepting" ? "pending" : status);

/** The reason a player reads: the preset's words, then the staff note. */
export function rejectText(row: SubmissionRow): string | null {
	if (row.status !== "rejected") {
		return null;
	}
	const reason = row.rejectReason as GalleryRejectReason;
	const label = GALLERY_REJECT_REASONS[reason]
		? galleryRejectLabel(reason, Boolean(row.video))
		: null;
	const note = row.rejectNote?.trim();
	if (row.rejectReason === "other" || !label) {
		return note || label;
	}
	return note ? `${label}. ${note}` : label;
}

export const submissionImagePath = (id: string) =>
	`${GALLERY_SUBMISSIONS_PATH}/${id}/image`;

const submissionVideoPath = (id: string) =>
	`${GALLERY_SUBMISSIONS_PATH}/${id}/video`;

export function toSubmissionDto(row: SubmissionRow): GallerySubmission {
	const id = row._id.toString();
	return {
		caption: row.caption || null,
		createdAt: row.createdAt.toISOString(),
		decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
		galleryKey:
			row.status === "accepted" && !row.takenDownAt ? row.galleryKey : null,
		height: row.height,
		id,
		imageUrl: submissionImagePath(id),
		map: row.map || null,
		place: placeOf(row),
		rejectReason: rejectText(row),
		showName: row.showName !== false,
		status: publicStatus(row.status),
		...(row.video
			? {
					video: {
						bytes: row.video.bytes,
						...(row.video.seconds ? { seconds: row.video.seconds } : {}),
						url: submissionVideoPath(id),
					},
				}
			: {}),
		takenDown: Boolean(row.takenDownAt),
		width: row.width,
		year: yearOfRow(row),
	};
}

export const isSubmitBanned = async (userId: string) =>
	(await GallerySubmitBanModel.exists({ userId })) !== null;

/** How many submissions of the day of `now` (UTC) the player deleted. */
const deletedKey = (userId: string, now: Date) =>
	`gallery.submissions.deleted:${userId}:${utcDay(now)}`;

/**
 * Keeps a deleted submission in the count of the day it was sent in. Only a
 * number stays, and it goes by itself when that day is over.
 */
export async function countDeleted(
	userId: string,
	createdAt: Date,
	now: Date,
	session: mongoose.ClientSession
): Promise<void> {
	if (createdAt < startOfUtcDay(now)) {
		return;
	}
	await RateLimitModel.updateOne(
		{ key: deletedKey(userId, createdAt) },
		{ $inc: { count: 1 }, $set: { resetAt: nextUtcDay(createdAt) } },
		{ session, upsert: true }
	);
}

/** Sent in today (UTC), every status, and the ones deleted since. */
export async function countToday(
	userId: string,
	now = new Date()
): Promise<number> {
	// The rows first: one deleted between the two reads counts twice, never
	// not at all.
	const kept = await GallerySubmissionModel.countDocuments({
		createdAt: { $gte: startOfUtcDay(now) },
		userId,
	});
	const deleted = await RateLimitModel.findOne(
		{ key: deletedKey(userId, now) },
		{ count: 1 }
	).lean<{ count: number }>();
	return kept + (deleted?.count ?? 0);
}

export function dailyLimit() {
	return new GallerySubmissionError(
		429,
		CODES.dailyLimit,
		`You can send in ${LIMITS.perDay} posts a day, screenshots and videos together. Try again tomorrow (UTC).`
	);
}

/** Throws when staff stopped the player, or the day is full. */
export async function assertMaySend(userId: string, now: Date): Promise<void> {
	if (await isSubmitBanned(userId)) {
		throw new GallerySubmissionError(
			403,
			CODES.banned,
			"Staff stopped you from sending in screenshots and videos."
		);
	}
	if ((await countToday(userId, now)) >= LIMITS.perDay) {
		throw dailyLimit();
	}
}

const duplicate = (place: GalleryPlace) =>
	new GallerySubmissionError(
		409,
		CODES.duplicate,
		place === "map"
			? "You already sent in this screenshot, or it is in a map's gallery already."
			: "You already sent in this screenshot, or it is on the wall already."
	);

export interface SubmitInput {
	bytes: Uint8Array;
	caption?: string;
	fileName: string;
	map?: string;
	/** "map": for the gallery of `map`. Left out: the wall. */
	place?: GalleryPlace;
	/** False leaves the player's name off the wall. */
	showName?: boolean;
	/** The year the player tagged it with. */
	year: number;
}

export interface Submitter {
	id: string;
	steamId?: string | null;
}

/**
 * Sends a screenshot in: checks, cleans and keeps it in the pending bucket.
 * Throws a GallerySubmissionError when refused.
 */
export async function submitScreenshot(
	user: Submitter,
	input: SubmitInput,
	now = new Date()
): Promise<GallerySubmission> {
	const stores = submissionStores();
	if (!stores) {
		throw closed();
	}
	await assertMaySend(user.id, now);
	const place = input.place ?? "wall";
	const map = await mapForPlace(place, input.map);
	const prepared = await prepareScreenshot(input.bytes);
	const [sent, onWall] = await Promise.all([
		GallerySubmissionModel.exists({
			$or: [{ sha256: prepared.sha256 }, { galleryKey: prepared.galleryKey }],
			$and: [
				{
					$or: [
						{ storedAt: { $ne: null } },
						{ createdAt: { $gte: new Date(now.getTime() - STORE_WAIT_MS) } },
					],
				},
			],
			// Each place takes it once. Rows from before map galleries have none.
			place: place === "map" ? "map" : { $ne: "map" },
			status: { $ne: "rejected" },
			userId: user.id,
		}),
		GalleryImageModel.exists({
			key: prepared.galleryKey,
			set: setOfPlace(place),
		}),
	]);
	if (sent || onWall) {
		throw duplicate(place);
	}
	const fileName = input.fileName.slice(0, 200);
	const doc = await GallerySubmissionModel.create({
		bytes: prepared.webp.length,
		caption: input.caption,
		fileName,
		galleryKey: prepared.galleryKey,
		height: prepared.height,
		map,
		place,
		sha256: prepared.sha256,
		showName: input.showName !== false,
		status: "pending",
		steamId: user.steamId ?? undefined,
		takenAt: steamShotTime(fileName, now) ?? now,
		userId: user.id,
		width: prepared.width,
		year: input.year,
	});
	const id = doc._id.toString();
	// Counted again with this row in: of parallel uploads past the limit,
	// none is kept.
	if ((await countToday(user.id, now)) > LIMITS.perDay) {
		await GallerySubmissionModel.deleteOne({ _id: doc._id });
		throw dailyLimit();
	}
	try {
		await stores.pending.put(pendingKey(id), prepared.webp, {
			contentType: "image/webp",
		});
	} catch (error) {
		await GallerySubmissionModel.deleteOne({ _id: doc._id });
		throw error;
	}
	const stored = await GallerySubmissionModel.findOneAndUpdate(
		{ _id: doc._id },
		{ $set: { storedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<SubmissionRow>();
	if (!stored) {
		throw submissionNotFound();
	}
	const submission = toSubmissionDto(stored);
	await alertNewSubmission(submission, user.id);
	return submission;
}

const limits = {
	minHeight: LIMITS.minHeight,
	minWidth: LIMITS.minWidth,
	perDay: LIMITS.perDay,
	uploadBytes: LIMITS.uploadBytes,
};

/** GET /status: whether screenshots and videos can be sent in, and the limits. */
export const submissionsOpen = (): GallerySubmissionsOpen => ({
	limits,
	open: submissionStores() !== null,
	videos: submissionStores() !== null && videoStore() !== null,
});

/** GET /mine: the caller's submissions, newest first, and where they stand. */
export async function mySubmissions(
	userId: string,
	now = new Date()
): Promise<GalleryMySubmissions> {
	const [rows, ban, usedToday] = await Promise.all([
		GallerySubmissionModel.find({ storedAt: { $ne: null }, userId })
			.sort({ createdAt: -1, _id: -1 })
			.limit(GALLERY_MINE_LIMIT)
			.lean<SubmissionRow[]>(),
		GallerySubmitBanModel.findOne({ userId }, { reason: 1 }).lean<{
			reason: string;
		}>(),
		countToday(userId, now),
	]);
	return {
		ban: ban ? { reason: ban.reason } : null,
		items: rows.map(toSubmissionDto),
		...submissionsOpen(),
		usedToday,
	};
}

export type SubmissionImage =
	| { bytes: Uint8Array<ArrayBuffer>; kind: "bytes" }
	| { kind: "redirect"; url: string };

/**
 * The picture of a submission for its uploader or staff (anyone else gets
 * null, the same as a missing one). Pending: the kept file. Accepted: the
 * public picture's largest width.
 */
export async function submissionImage(
	id: string,
	viewer: { id: string; staff: boolean }
): Promise<SubmissionImage | null> {
	const stores = submissionStores();
	if (!(stores && mongoose.Types.ObjectId.isValid(id))) {
		return null;
	}
	const row = await GallerySubmissionModel.findById(id).lean<SubmissionRow>();
	if (!row?.storedAt || (!viewer.staff && String(row.userId) !== viewer.id)) {
		return null;
	}
	if (row.status === "accepted") {
		const { 1600: key } = galleryObjectKeys(
			setOfPlace(placeOf(row)),
			row.galleryKey,
			"webp"
		).widths;
		const url = stores.mediaUrl(key);
		if (url) {
			return { kind: "redirect", url };
		}
		const bytes = await stores.media.get(key);
		return bytes ? { bytes, kind: "bytes" } : null;
	}
	const bytes = await stores.pending.get(pendingKey(id));
	return bytes ? { bytes, kind: "bytes" } : null;
}
