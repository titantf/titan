// Uploaded workshop sounds (the Item Designer's cut WAV files): upload,
// attach to a submission, and the sweep of uploads nobody attached. Bytes
// live behind `uploadStorage()`; the `WorkshopUpload` record says who
// uploaded what and where it is used. Playback access and staff removal are
// in ./upload-access.
import { createHash } from "node:crypto";

import { DomainError } from "@hype/contracts/errors";
import type { DesignerKindId } from "@hype/contracts/workshop-designer";
import {
	designerKind,
	isSoundKind,
	UNATTACHED_UPLOAD_CAP,
	UNATTACHED_UPLOAD_TTL_HOURS,
} from "@hype/contracts/workshop-designer";
import type { WorkshopUploadResult } from "@hype/contracts/workshop-designs";
import type { WorkshopUpload } from "@hype/db";
import { mongoose, WorkshopUploadModel } from "@hype/db";
import type { Actor, ClientSession, ObjectId } from "./common";
import { toObjectId } from "./common";
import { uploadKey, uploadStorage } from "./upload-storage";
import { parseDesignerWav, WavError } from "./wav";

export type UploadDoc = WorkshopUpload & { _id: ObjectId };

/** Errors of the upload routes (`{ error: { code } }`, see the route file). */
export class UploadError extends DomainError {
	constructor(
		status: 404 | 409 | 413 | 422,
		code: string,
		message: string,
		options?: { cause?: unknown }
	) {
		super(status, code, message, undefined, options);
		this.name = "UploadError";
	}
}

/** The upload error of a sound file the WAV check refused (it keeps the cause). */
function wavRefusal(error: WavError): UploadError {
	return new UploadError(
		error.code === "AUDIO_TOO_LARGE" ? 413 : 422,
		error.code,
		error.message,
		{ cause: error }
	);
}

export const uploadNotFound = () =>
	new UploadError(404, "NOT_FOUND", "Sound not found");

const TTL_MS = UNATTACHED_UPLOAD_TTL_HOURS * 3_600_000;
/** A removal older than this that never finished is picked up by the sweep. */
const STUCK_REMOVAL_MS = 60_000;
const SWEEP_BATCH = 200;

const toResult = (doc: UploadDoc): WorkshopUploadResult => ({
	bytes: doc.bytes,
	durationMs: doc.durationMs,
	id: String(doc._id),
	kind: doc.kind as DesignerKindId,
	sampleRate: doc.sampleRate,
	sha256: doc.sha256,
});

/** A stored upload that nothing has claimed for removal. */
export const LIVE = {
	deletedAt: null,
	removedAt: null,
	storedAt: { $ne: null },
};

/* --------------------------------- removal -------------------------------- */

/**
 * Second half of a removal (the record already carries `deletedAt`): delete
 * the bytes, then the record. A staff removal keeps the record, without
 * bytes, for the audit. Safe to repeat: the sweep calls it for removals a
 * crash interrupted.
 */
export async function finishRemoval(doc: UploadDoc): Promise<void> {
	await uploadStorage().delete(uploadKey(String(doc._id)));
	if (doc.removedAt) {
		await WorkshopUploadModel.updateOne(
			{ _id: doc._id },
			{ $set: { deletedAt: null, storedAt: null } }
		);
		return;
	}
	await WorkshopUploadModel.deleteOne({ _id: doc._id });
}

/** Delete an upload no submission uses. False when it was attached or claimed meanwhile. */
async function purgeUnattached(id: ObjectId): Promise<boolean> {
	const claimed = await WorkshopUploadModel.findOneAndUpdate(
		{ _id: id, deletedAt: null, submissionId: null },
		{ $set: { deletedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<UploadDoc>();
	if (!claimed) {
		return false;
	}
	await finishRemoval(claimed);
	return true;
}

/**
 * Delete uploads nobody attached to a submission within 24 hours, and finish
 * removals that were interrupted. Run hourly by the `workshop-upload-sweep` job.
 */
export async function sweepUploads(now = new Date()) {
	const expired = await WorkshopUploadModel.find(
		{
			createdAt: { $lt: new Date(now.getTime() - TTL_MS) },
			deletedAt: null,
			submissionId: null,
		},
		{ _id: 1 }
	)
		.limit(SWEEP_BATCH)
		.lean();
	let deleted = 0;
	for (const row of expired) {
		// biome-ignore lint/performance/noAwaitInLoops: a small batch, one storage delete at a time
		if (await purgeUnattached(row._id)) {
			deleted += 1;
		}
	}
	const stuck = await WorkshopUploadModel.find({
		deletedAt: { $lt: new Date(now.getTime() - STUCK_REMOVAL_MS) },
	})
		.limit(SWEEP_BATCH)
		.lean<UploadDoc[]>();
	for (const doc of stuck) {
		// biome-ignore lint/performance/noAwaitInLoops: a small batch, one storage delete at a time
		await finishRemoval(doc);
	}
	return { deleted, finished: stuck.length };
}

/* --------------------------------- upload --------------------------------- */

/** Keep a player at `UNATTACHED_UPLOAD_CAP` unattached uploads: the oldest go. */
async function enforceCap(ownerId: ObjectId, keep: ObjectId): Promise<void> {
	const mine = await WorkshopUploadModel.find(
		{ deletedAt: null, ownerId, submissionId: null },
		{ _id: 1 }
	)
		.sort({ createdAt: 1, _id: 1 })
		.lean();
	const surplus = mine
		.filter((row) => !row._id.equals(keep))
		.slice(0, Math.max(0, mine.length - UNATTACHED_UPLOAD_CAP));
	for (const row of surplus) {
		// biome-ignore lint/performance/noAwaitInLoops: at most a handful
		await purgeUnattached(row._id);
	}
}

/**
 * `POST /uploads/audio`: validate the WAV, store it and record it.
 * Uploading the same file again while the first copy is still unattached
 * returns that copy (`created: false`), so a retry never stores it twice.
 */
export async function createUpload(
	actor: Actor,
	kindId: DesignerKindId,
	bytes: Uint8Array
): Promise<{ created: boolean; upload: WorkshopUploadResult }> {
	const kind = designerKind(kindId);
	if (!isSoundKind(kind)) {
		throw new UploadError(
			422,
			"NOT_A_SOUND_KIND",
			`A ${kind.label} has no sound`
		);
	}
	let info: ReturnType<typeof parseDesignerWav>;
	try {
		info = parseDesignerWav(bytes, kind);
	} catch (error) {
		if (error instanceof WavError) {
			throw wavRefusal(error);
		}
		throw error;
	}
	const ownerId = toObjectId(actor.id);
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const same = await WorkshopUploadModel.findOne({
		...LIVE,
		kind: kindId,
		ownerId,
		sha256,
		submissionId: null,
	}).lean<UploadDoc>();
	if (same) {
		return { created: false, upload: toResult(same) };
	}
	// The record first (not yet servable), then the bytes, then `storedAt`:
	// a crash in between leaves a record the sweep deletes, never stray bytes.
	const _id = new mongoose.Types.ObjectId();
	await WorkshopUploadModel.create({
		_id,
		bytes: info.bytes,
		durationMs: info.durationMs,
		kind: kindId,
		ownerId,
		sampleRate: info.sampleRate,
		sha256,
		steamId: actor.steamId ?? undefined,
	});
	try {
		await uploadStorage().put(uploadKey(String(_id)), bytes, {
			contentType: "audio/wav",
		});
	} catch (error) {
		await WorkshopUploadModel.deleteOne({ _id }).catch(() => undefined);
		throw error;
	}
	const stored = await WorkshopUploadModel.findOneAndUpdate(
		{ _id },
		{ $set: { storedAt: new Date() } },
		{ returnDocument: "after" }
	).lean<UploadDoc>();
	if (!stored) {
		throw uploadNotFound();
	}
	await enforceCap(ownerId, _id);
	return { created: true, upload: toResult(stored) };
}

/* --------------------------------- attach --------------------------------- */

const notAvailable = () =>
	new UploadError(
		422,
		"UPLOAD_NOT_AVAILABLE",
		"That sound is not available. Cut it again and submit."
	);

/** The actor's own stored, unattached upload of `kind` (throws otherwise). */
export async function findAttachableUpload(
	actor: Actor,
	uploadId: string,
	kind: DesignerKindId
): Promise<UploadDoc> {
	if (!mongoose.Types.ObjectId.isValid(uploadId)) {
		throw notAvailable();
	}
	const doc = await WorkshopUploadModel.findOne({
		...LIVE,
		_id: toObjectId(uploadId),
		kind,
		ownerId: toObjectId(actor.id),
		submissionId: null,
	}).lean<UploadDoc>();
	if (!doc) {
		throw notAvailable();
	}
	return doc;
}

/**
 * Attach an upload to a new submission, inside its transaction. One atomic
 * update: only the uploader's own upload, only while it is unattached, so
 * it can never be attached twice or to someone else's submission.
 */
export async function attachUpload(
	session: ClientSession,
	args: {
		actor: Actor;
		kind: DesignerKindId;
		submissionId: ObjectId;
		uploadId: string;
	}
): Promise<UploadDoc> {
	const doc = await WorkshopUploadModel.findOneAndUpdate(
		{
			...LIVE,
			_id: toObjectId(args.uploadId),
			kind: args.kind,
			ownerId: toObjectId(args.actor.id),
			submissionId: null,
		},
		{ $set: { attachedAt: new Date(), submissionId: args.submissionId } },
		{ returnDocument: "after", session }
	).lean<UploadDoc>();
	if (!doc) {
		throw notAvailable();
	}
	return doc;
}
