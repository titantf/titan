// Picture uploads: check the account's caps, prepare the file (./prepare),
// record who sent it, take its space (./space) and put it in the media bucket
// under a random name. A try sent again after its answer got lost is the picture
// that is already there, not a second one (#1721).
//
// The uploader or staff can remove a picture: the object
// goes and its space is free again, the row stays (marked removed) so it still
// counts against the account's caps. A picture shown in a Workshop look stays
// with it (./workshop-use): only staff can remove that one. The same goes for
// one in an art contest (../contests/picture-use) while its entry stands.
//
// Reusable: anything that keeps a player's picture (screenshot submissions,
// paste upload) calls `uploadMedia` and stores the answer's `url`.

import { randomBytes } from "node:crypto";

import { DomainError } from "@hype/contracts/errors";
import {
	MEDIA_UPLOAD_ERROR_CODES as CODES,
	MEDIA_UPLOAD_LIMITS as LIMITS,
	type MediaUpload,
} from "@hype/contracts/media-uploads";
import { MediaUploadModel, mongoose } from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { shownInContest } from "../contests/picture-use";
import { prepareMedia } from "./prepare";
import { releaseSpace, reserveSpace, uploadsCap } from "./space";
import { type MediaBucket, mediaBucket, UPLOADS_PREFIX } from "./storage";
import { shownInWorkshop, takeOutOfGame } from "./workshop-use";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const notSetUp = () =>
	new DomainError(
		503,
		CODES.notSetUp,
		"Picture uploads are not set up on this server. Paste a link instead."
	);

/** True when players can upload: a bucket and a limit for all pictures. */
export const uploadsEnabled = (): boolean =>
	mediaBucket() !== null && uploadsCap() !== null;

/** The bucket, or a 503 MEDIA_NOT_SET_UP. */
export function requireMediaBucket(): MediaBucket {
	const bucket = mediaBucket();
	if (!bucket) {
		throw notSetUp();
	}
	return bucket;
}

/** A picture's public id, also its file name: 128 random bits, as hex. */
const newPictureId = () => randomBytes(16).toString("hex");

/** The object names picture `id` can have. */
const keysOf = (id: string) =>
	["webp", "gif"].map((ext) => `${UPLOADS_PREFIX}${id}.${ext}`);

/**
 * Throws 429 when one more picture is over the account's hourly or daily
 * share. `recorded`: that picture is already among the rows.
 */
async function assertUnderCaps(
	userId: string,
	{ recorded }: { recorded: boolean }
): Promise<void> {
	const now = Date.now();
	const own = recorded ? 1 : 0;
	const owner = new mongoose.Types.ObjectId(userId);
	const [lastHour, lastDay] = await Promise.all([
		MediaUploadModel.countDocuments({
			createdAt: { $gt: new Date(now - HOUR_MS) },
			userId: owner,
		}),
		MediaUploadModel.countDocuments({
			createdAt: { $gt: new Date(now - DAY_MS) },
			userId: owner,
		}),
	]);
	if (lastHour - own >= LIMITS.perHour) {
		throw new DomainError(
			429,
			CODES.hourlyCap,
			`You can upload ${LIMITS.perHour} pictures an hour. Try again later.`
		);
	}
	if (lastDay - own >= LIMITS.perDay) {
		throw new DomainError(
			429,
			CODES.dailyCap,
			`You can upload ${LIMITS.perDay} pictures a day. Try again tomorrow.`
		);
	}
}

/** The picture this very try stored, if its answer got lost. */
async function storedBefore(
	userId: string,
	attempt: string,
	bucket: MediaBucket
): Promise<MediaUpload | null> {
	const row = await MediaUploadModel.findOne({
		attempt,
		createdAt: { $gt: new Date(Date.now() - DAY_MS) },
		removedAt: { $exists: false },
		userId: new mongoose.Types.ObjectId(userId),
	}).lean<Omit<MediaUpload, "id" | "url"> & { key: string }>();
	if (!row) {
		return null;
	}
	const [name = ""] = row.key.slice(UPLOADS_PREFIX.length).split(".");
	return {
		animated: row.animated,
		bytes: row.bytes,
		height: row.height,
		id: name,
		type: row.type,
		url: bucket.publicUrl(row.key),
		width: row.width,
	};
}

/**
 * Checks, converts and stores one picture for `userId`. `attempt` names the
 * try: the same one again gives the picture it stored.
 */
export async function uploadMedia(
	userId: string,
	input: Uint8Array,
	attempt?: string
): Promise<MediaUpload> {
	const bucket = requireMediaBucket();
	const limit = uploadsCap();
	if (limit === null) {
		throw notSetUp();
	}
	const before = attempt && (await storedBefore(userId, attempt, bucket));
	if (before) {
		return before;
	}
	await assertUnderCaps(userId, { recorded: false });
	const prepared = await prepareMedia(input);
	const id = newPictureId();
	const key = `${UPLOADS_PREFIX}${id}.${prepared.ext}`;
	const bytes = prepared.bytes.length;
	// The row and its space first: every stored file has an owner, and uploads
	// sent at the same time see each other when they count.
	await reserveSpace(bytes, limit, (session) =>
		MediaUploadModel.create(
			[
				{
					animated: prepared.animated,
					bytes,
					height: prepared.height,
					key,
					type: prepared.type,
					userId: new mongoose.Types.ObjectId(userId),
					width: prepared.width,
				},
			],
			{ session }
		)
	);
	const forget = () =>
		releaseSpace(bytes, async (session) => {
			const dropped = await MediaUploadModel.deleteOne({ key }, { session });
			return dropped.deletedCount === 1;
		});
	try {
		await assertUnderCaps(userId, { recorded: true });
	} catch (error) {
		await forget();
		throw error;
	}
	try {
		await bucket.storage.put(key, prepared.bytes, {
			contentType: prepared.type,
		});
	} catch (cause) {
		// The bucket may have the file although its answer was lost.
		await bucket.storage.delete(key).catch((error: unknown) => {
			logEvent("warn", { action: "media.upload_leftover", key }, error);
		});
		await forget();
		// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
		throw new DomainError(
			502,
			CODES.storageFailed,
			"The picture could not be stored. Try again in a moment.",
			undefined,
			{ cause }
		);
	}
	if (attempt) {
		// Only now: until here the row may still go away again.
		await MediaUploadModel.updateOne({ key }, { $set: { attempt } }).catch(
			(error: unknown) => {
				logEvent("warn", { action: "media.upload_not_marked", key }, error);
			}
		);
	}
	return {
		animated: prepared.animated,
		bytes,
		height: prepared.height,
		id,
		type: prepared.type,
		url: bucket.publicUrl(key),
		width: prepared.width,
	};
}

export interface RemoveActor {
	id: string;
	/** Staff may remove anyone's picture. */
	staff: boolean;
}

export interface RemovedMedia {
	/** True when staff removed another player's picture (for the staff log). */
	byStaff: boolean;
	key: string;
	ownerId: string;
}

/**
 * Removes a picture: 404 when unknown or already removed, 403 for others, 409
 * for its uploader while a Workshop look or an art contest shows it.
 */
export async function removeMedia(
	actor: RemoveActor,
	id: string
): Promise<RemovedMedia> {
	const bucket = requireMediaBucket();
	const row = await MediaUploadModel.findOne({
		key: { $in: keysOf(id) },
		removedAt: { $exists: false },
	})
		.select({ bytes: 1, key: 1, userId: 1 })
		.lean<{
			_id: mongoose.Types.ObjectId;
			bytes: number;
			key: string;
			userId: mongoose.Types.ObjectId;
		}>();
	if (!row) {
		throw new DomainError(404, CODES.notFound, "That picture was not found.");
	}
	const ownerId = row.userId.toHexString();
	const own = ownerId === actor.id;
	if (!(own || actor.staff)) {
		throw new DomainError(
			403,
			CODES.forbidden,
			"Only the player who uploaded a picture, or staff, can remove it."
		);
	}
	if (!actor.staff && (await shownInWorkshop(id))) {
		throw new DomainError(
			409,
			CODES.inWorkshop,
			"This picture is part of a Workshop item, so it stays with it. Take the item back first if staff have not accepted it yet."
		);
	}
	// Staff too, for a picture of their own: the form drops one it thinks was
	// never sent in, and that must not take a standing entry out.
	if ((own || !actor.staff) && (await shownInContest(id))) {
		throw new DomainError(
			409,
			CODES.inContest,
			"This picture is in an art contest. Take your entry back first, while submissions are open."
		);
	}
	await bucket.storage.delete(row.key);
	await releaseSpace(row.bytes, async (session) => {
		const marked = await MediaUploadModel.updateOne(
			{ _id: row._id, removedAt: { $exists: false } },
			{
				$set: {
					removedAt: new Date(),
					removedBy: new mongoose.Types.ObjectId(actor.id),
				},
			},
			{ session }
		);
		if (marked.modifiedCount !== 1) {
			return false;
		}
		await takeOutOfGame(session, id);
		return true;
	});
	return { byStaff: !own, key: row.key, ownerId };
}
