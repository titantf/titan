// A player sends a video for the photo wall in parts (#1141): start, the
// parts, stop, and the clean-up. The end of it is ./videos-finish.ts, the
// files are in ./videos-storage.ts.
//
// The size the start says holds for every part, so no upload can grow past
// the limit; the finish counts the stored bytes once more. One upload per
// player is open at a time. Whoever ends one (finish, stop, clean-up) claims
// it first (`finishingAt`, a lease), so its files are never thrown away under
// a finish that runs.
import { createHash } from "node:crypto";

import {
	GALLERY_VIDEO_ERROR_CODES as CODES,
	GALLERY_VIDEO_LIMITS as LIMITS,
	videoPartSize,
} from "@hype/contracts/gallery-videos";
import type {
	GalleryVideoStart,
	GalleryVideoUpload,
} from "@hype/contracts/gallery-videos-schemas";
import {
	GallerySubmissionModel,
	GalleryVideoUploadModel,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { log } from "evlog";

import type { BucketBytes } from "../../lib/bucket-request";
import { assertMaySend } from "./submissions";
import { GallerySubmissionError } from "./submissions-picture";
import {
	pendingKey,
	type SubmissionStores,
	submissionStores,
} from "./submissions-storage";
import { startsLikeMp4 } from "./videos-mp4";
import { pendingVideoKey, type VideoStore, videoStore } from "./videos-storage";

type ObjectId = mongoose.Types.ObjectId;

export interface VideoUploadRow {
	_id: ObjectId;
	assembledAt?: Date | null;
	fileName: string;
	finishingAt?: Date | null;
	modified: number;
	parts: { etag: string; number: number; sha256: string }[];
	size: number;
	uploadId: string;
	userId: ObjectId;
}

/** How long a finish may run before another try may take over. */
const FINISH_LEASE_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;
const GIB = 1024 ** 3;

export const videoRefusal = {
	busy: () =>
		new GallerySubmissionError(
			409,
			CODES.busy,
			"This upload is being worked on right now. Try again in a moment."
		),
	closed: () =>
		new GallerySubmissionError(
			503,
			CODES.closed,
			"Videos can't be sent in right now. Try again later."
		),
	incomplete: () =>
		new GallerySubmissionError(
			409,
			CODES.incomplete,
			"Parts of the video are missing. Send it again."
		),
	notAVideo: () =>
		new GallerySubmissionError(
			415,
			CODES.notAVideo,
			"Send an mp4 with a picture in it. This file is not one."
		),
	partSize: () =>
		new GallerySubmissionError(
			400,
			CODES.partSize,
			"This part of the video has the wrong size. Send the video again."
		),
	tooLarge: () =>
		new GallerySubmissionError(
			413,
			CODES.tooLarge,
			`The video is over ${LIMITS.uploadBytes / GIB} GB.`
		),
	uploadGone: () =>
		new GallerySubmissionError(
			404,
			CODES.uploadGone,
			"This upload is gone. Send the video again."
		),
};

/** Both kinds of storage; throws when the wall takes no videos. */
export function openVideoStores(): {
	stores: SubmissionStores;
	videos: VideoStore;
} {
	const stores = submissionStores();
	const videos = videoStore();
	if (!(stores && videos)) {
		throw videoRefusal.closed();
	}
	return { stores, videos };
}

/** Nobody is finishing it, or their lease ran out. */
const free = (now: Date) => ({
	$or: [
		{ finishingAt: null },
		{ finishingAt: { $lt: new Date(now.getTime() - FINISH_LEASE_MS) } },
	],
});

/** Takes the upload `which` matches for its end; null when it is taken. */
export const claimVideoUpload = async (
	which: Record<string, unknown>,
	now: Date
): Promise<VideoUploadRow | null> =>
	await GalleryVideoUploadModel.findOneAndUpdate(
		{ ...which, ...free(now) },
		{ $set: { finishingAt: now } },
		{ returnDocument: "after" }
	).lean<VideoUploadRow>();

/** Gives a claimed upload back, for another try. */
export async function releaseVideoUpload(row: VideoUploadRow): Promise<void> {
	await GalleryVideoUploadModel.updateOne(
		{ _id: row._id, finishingAt: row.finishingAt ?? null },
		{ $unset: { finishingAt: 1 } }
	);
}

/**
 * Throws a claimed upload away with everything it left in the bucket. The row
 * goes last: when the bucket fails, the clean-up finds it again.
 */
export async function dropVideoUpload(row: VideoUploadRow): Promise<void> {
	const id = String(row._id);
	const waits = await GallerySubmissionModel.exists({
		_id: row._id,
		storedAt: { $ne: null },
	});
	// Sent in already (the server stopped right after): its files stay.
	if (!waits) {
		const { stores, videos } = openVideoStores();
		await videos.abort(pendingVideoKey(id), row.uploadId);
		await videos.remove(pendingVideoKey(id));
		await stores.pending.delete(pendingKey(id));
		await GallerySubmissionModel.deleteOne({ _id: row._id, storedAt: null });
	}
	await GalleryVideoUploadModel.deleteOne({ _id: row._id });
}

const toDto = (row: Pick<VideoUploadRow, "_id" | "parts">) => ({
	got: row.parts.map((part) => part.number).sort((a, b) => a - b),
	id: String(row._id),
});

/** Claims the player's upload and throws it away; 409 while it finishes. */
async function dropTheirs(which: {
	_id: ObjectId | string;
	userId: ObjectId | string;
}): Promise<void> {
	const row = await claimVideoUpload(which, new Date());
	if (row) {
		await dropVideoUpload(row);
	} else if (await GalleryVideoUploadModel.exists(which)) {
		throw videoRefusal.busy();
	}
}

/**
 * Starts an upload. The same file again takes up the open one, with the parts
 * that are here already; another file takes its place.
 */
export async function startVideoUpload(
	userId: string,
	file: GalleryVideoStart,
	now = new Date()
): Promise<GalleryVideoUpload> {
	const { videos } = openVideoStores();
	if (file.size > LIMITS.uploadBytes) {
		throw videoRefusal.tooLarge();
	}
	await assertMaySend(userId, now);
	const open = await GalleryVideoUploadModel.findOne({
		userId,
	}).lean<VideoUploadRow>();
	if (open) {
		const same =
			open.fileName === file.fileName &&
			open.modified === file.modified &&
			open.size === file.size;
		if (same) {
			return toDto(open);
		}
		await dropTheirs({ _id: open._id, userId });
	}
	const _id = new mongoose.Types.ObjectId();
	const key = pendingVideoKey(String(_id));
	const uploadId = await videos.start(key);
	try {
		await GalleryVideoUploadModel.create({
			_id,
			createdAt: now,
			fileName: file.fileName,
			modified: file.modified,
			parts: [],
			size: file.size,
			touchedAt: now,
			uploadId,
			userId,
		});
	} catch (error) {
		await videos.abort(key, uploadId).catch(() => undefined);
		// Two starts at the same time: the other one won.
		throw isDuplicateKeyError(error) ? videoRefusal.busy() : error;
	}
	return { got: [], id: String(_id) };
}

/** Keeps a part's receipt. A part sent again takes the place of the first. */
async function recordPart(
	_id: ObjectId,
	part: VideoUploadRow["parts"][number]
): Promise<VideoUploadRow | null> {
	const touchedAt = new Date();
	const replaced = await GalleryVideoUploadModel.findOneAndUpdate(
		{ _id, "parts.number": part.number },
		{ $set: { "parts.$": part, touchedAt } },
		{ returnDocument: "after" }
	).lean<VideoUploadRow>();
	return (
		replaced ??
		(await GalleryVideoUploadModel.findOneAndUpdate(
			{ _id, "parts.number": { $ne: part.number } },
			{ $push: { parts: part }, $set: { touchedAt } },
			{ returnDocument: "after" }
		).lean<VideoUploadRow>())
	);
}

/** Part `part` (from 1) of the player's own upload `id`. */
export async function addVideoPart(
	userId: string,
	{ part, upload }: { part: number; upload: string },
	bytes: BucketBytes
): Promise<GalleryVideoUpload> {
	const { videos } = openVideoStores();
	const theirs = { _id: upload, userId };
	const row = await GalleryVideoUploadModel.findOne({
		...theirs,
		...free(new Date()),
		assembledAt: null,
	}).lean<VideoUploadRow>();
	if (!row) {
		throw videoRefusal.uploadGone();
	}
	const size = videoPartSize(row.size, part);
	if (size === 0 || bytes.length !== size) {
		throw videoRefusal.partSize();
	}
	if (part === 1 && !startsLikeMp4(bytes)) {
		await dropTheirs(theirs);
		throw videoRefusal.notAVideo();
	}
	const etag = await videos.putPart(
		pendingVideoKey(upload),
		row.uploadId,
		part,
		bytes
	);
	// Null: the bucket threw the unfinished upload away, so this one is dead.
	if (etag === null) {
		await dropTheirs(theirs);
		throw videoRefusal.uploadGone();
	}
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const kept = await recordPart(row._id, { etag, number: part, sha256 });
	if (!kept) {
		throw videoRefusal.uploadGone();
	}
	return toDto(kept);
}

/** The player stops their upload. Not an error when it is gone already. */
export async function stopVideoUpload(
	userId: string,
	id: string
): Promise<void> {
	await dropTheirs({ _id: id, userId });
}

/**
 * The clean-up (job `gallery-video-sweep`): uploads nobody sent a part of for
 * a day go, with what they left in the bucket. One that fails stays for the
 * next run.
 */
export async function sweepVideoUploads(
	now = new Date()
): Promise<{ dropped: number; failed: number }> {
	const counts = { dropped: 0, failed: 0 };
	if (!(submissionStores() && videoStore())) {
		return counts;
	}
	const before = new Date(now.getTime() - LIMITS.idleHours * HOUR_MS);
	const idle = { touchedAt: { $lt: before } };
	const rows = await GalleryVideoUploadModel.find(idle, { _id: 1 }).lean<
		Pick<VideoUploadRow, "_id">[]
	>();
	for (const { _id } of rows) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a clean-up is in no hurry
			const row = await claimVideoUpload({ ...idle, _id }, now);
			if (row) {
				await dropVideoUpload(row);
				counts.dropped += 1;
			}
		} catch (error) {
			counts.failed += 1;
			log.error({
				action: "gallery.drop_video_upload",
				error: error instanceof Error ? error.message : String(error),
				message: "An unfinished video upload was not removed",
				uploadId: String(_id),
			});
		}
	}
	return counts;
}

/**
 * Account deletion: the open upload and the private files of what still waits
 * for staff. The rows themselves go with the other collections.
 */
export async function eraseWaitingFiles(userId: ObjectId): Promise<number> {
	const stores = submissionStores();
	const videos = videoStore();
	if (!stores) {
		return 0;
	}
	const open = videos
		? await GalleryVideoUploadModel.findOne({ userId }).lean<VideoUploadRow>()
		: null;
	if (open) {
		await dropVideoUpload(open);
	}
	const waiting = await GallerySubmissionModel.find(
		{ status: { $in: ["pending", "accepting"] }, userId },
		{ video: 1 }
	).lean<{ _id: ObjectId; video?: object | null }[]>();
	for (const { _id, video } of waiting) {
		const id = String(_id);
		// biome-ignore lint/performance/noAwaitInLoops: a handful at most
		await stores.pending.delete(pendingKey(id));
		if (video) {
			await videos?.remove(pendingVideoKey(id));
		}
	}
	return open ? 1 : 0;
}
