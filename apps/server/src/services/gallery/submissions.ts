// Screenshot submissions, the player's side: send one in, list your own,
// load a picture you may see. Staff decisions are in ./submissions-decide.ts,
// files in ./submissions-storage.ts, the picture checks in
// ./submissions-picture.ts.
//
// A submission row is written before its file (so the daily limit holds
// under parallel uploads) and marked `storedAt` once the file is in the
// pending bucket; rows without `storedAt` are never listed or decided.
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_MINE_LIMIT,
	GALLERY_REJECT_REASONS,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
	GALLERY_SUBMISSIONS_PATH,
	type GalleryRejectReason,
	type GallerySubmissionStatus,
} from "@hype/contracts/gallery-submissions";
import type {
	GalleryMySubmissions,
	GallerySubmission,
} from "@hype/contracts/gallery-submissions-schemas";
import {
	GalleryImageModel,
	GallerySubmissionModel,
	GallerySubmitBanModel,
	mongoose,
} from "@hype/db";

import { galleryObjectKeys } from "./images";
import {
	GallerySubmissionError,
	prepareScreenshot,
	steamShotTime,
} from "./submissions-picture";
import { pendingKey, submissionStores } from "./submissions-storage";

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
	rejectNote?: string | null;
	rejectReason?: string | null;
	status: "pending" | "accepting" | "accepted" | "rejected";
	steamId?: string | null;
	storedAt?: Date | null;
	takenAt: Date;
	userId: ObjectId;
	width: number;
}

export const closed = () =>
	new GallerySubmissionError(
		503,
		CODES.closed,
		"Screenshot submissions are closed right now. Try again later."
	);

export const submissionNotFound = () =>
	new GallerySubmissionError(404, CODES.notFound, "No such submission.");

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
	const label =
		GALLERY_REJECT_REASONS[row.rejectReason as GalleryRejectReason] ?? null;
	const note = row.rejectNote?.trim();
	if (row.rejectReason === "other" || !label) {
		return note || label;
	}
	return note ? `${label}. ${note}` : label;
}

export const submissionImagePath = (id: string) =>
	`${GALLERY_SUBMISSIONS_PATH}/${id}/image`;

export function toSubmissionDto(row: SubmissionRow): GallerySubmission {
	const id = row._id.toString();
	return {
		caption: row.caption || null,
		createdAt: row.createdAt.toISOString(),
		decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
		galleryKey: row.status === "accepted" ? row.galleryKey : null,
		height: row.height,
		id,
		imageUrl: submissionImagePath(id),
		map: row.map || null,
		rejectReason: rejectText(row),
		status: publicStatus(row.status),
		width: row.width,
	};
}

export const isSubmitBanned = async (userId: string) =>
	(await GallerySubmitBanModel.exists({ userId })) !== null;

/** Sent in today (UTC), every status. */
export const countToday = (userId: string, now = new Date()) =>
	GallerySubmissionModel.countDocuments({
		createdAt: { $gte: startOfUtcDay(now) },
		userId,
	});

function dailyLimit() {
	return new GallerySubmissionError(
		429,
		CODES.dailyLimit,
		`You can send in ${LIMITS.perDay} screenshots a day. Try again tomorrow (UTC).`
	);
}

const duplicate = () =>
	new GallerySubmissionError(
		409,
		CODES.duplicate,
		"You already sent in this screenshot, or it is on the wall already."
	);

export interface SubmitInput {
	bytes: Uint8Array;
	caption?: string;
	fileName: string;
	map?: string;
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
	if (await isSubmitBanned(user.id)) {
		throw new GallerySubmissionError(
			403,
			CODES.banned,
			"Staff stopped you from sending in screenshots."
		);
	}
	if ((await countToday(user.id, now)) >= LIMITS.perDay) {
		throw dailyLimit();
	}
	const prepared = await prepareScreenshot(input.bytes);
	const [sent, onWall] = await Promise.all([
		GallerySubmissionModel.exists({
			$or: [{ sha256: prepared.sha256 }, { galleryKey: prepared.galleryKey }],
			status: { $ne: "rejected" },
			userId: user.id,
		}),
		GalleryImageModel.exists({ key: prepared.galleryKey, set: "weare" }),
	]);
	if (sent || onWall) {
		throw duplicate();
	}
	const fileName = input.fileName.slice(0, 200);
	const doc = await GallerySubmissionModel.create({
		bytes: prepared.webp.length,
		caption: input.caption,
		fileName,
		galleryKey: prepared.galleryKey,
		height: prepared.height,
		map: input.map,
		sha256: prepared.sha256,
		status: "pending",
		steamId: user.steamId ?? undefined,
		takenAt: steamShotTime(fileName, now) ?? now,
		userId: user.id,
		width: prepared.width,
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
	return toSubmissionDto(stored);
}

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
		limits: {
			minHeight: LIMITS.minHeight,
			minWidth: LIMITS.minWidth,
			perDay: LIMITS.perDay,
			uploadBytes: LIMITS.uploadBytes,
		},
		open: submissionStores() !== null,
		usedToday,
	};
}

export type SubmissionImage =
	| { bytes: Uint8Array<ArrayBuffer>; kind: "bytes" }
	| { kind: "redirect"; url: string };

/**
 * The picture of a submission for its uploader or staff (anyone else gets
 * null, the same as a missing one). Pending: the kept file. Accepted: the
 * wall's largest width.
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
		const key = galleryObjectKeys("weare", row.galleryKey, "webp").widths[1600];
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
