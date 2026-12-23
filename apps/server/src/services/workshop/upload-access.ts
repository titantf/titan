// Who may hear, download and remove an uploaded workshop sound.
//
// Playback is conservative: signed-out visitors never; the uploader and
// staff always; other signed-in players only while the sound is attached to
// a submission that is neither deleted nor closed. A sound staff removed is
// gone for everyone (the bytes are deleted, the record stays for the audit).
import type { DesignAudioView } from "@hype/contracts/workshop-designs";
import {
	mongoose,
	WorkshopDesignModel,
	WorkshopSubmissionModel,
	WorkshopUploadModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { shownRole } from "../../lib/staff-buttons";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { type Actor, isModerator, notifyUser, toObjectId } from "./common";
import { requestRemoval } from "./publish/request";
import { uploadKey, uploadStorage } from "./upload-storage";
import {
	finishRemoval,
	LIVE,
	uploadNotFound as notFound,
	type UploadDoc,
	UploadError,
} from "./uploads";

/* -------------------------------- playback -------------------------------- */

interface SubmissionState {
	deleted?: boolean | null;
	result?: string | null;
	userId: unknown;
}

const isOpen = (submission: SubmissionState | null): boolean =>
	Boolean(
		submission &&
			!submission.deleted &&
			(submission.result ?? "pending") !== "closed" &&
			submission.result !== "closed_mod"
	);

/**
 * Who may hear an upload: the uploader and staff always; any other
 * signed-in player once it is attached to a submission that is neither
 * deleted nor closed; signed-out visitors never.
 */
export function mayListen(
	actor: Actor | null,
	upload: Pick<UploadDoc, "ownerId">,
	submission: SubmissionState | null
): boolean {
	if (!actor) {
		return false;
	}
	if (String(upload.ownerId) === actor.id || isModerator(actor.role)) {
		return true;
	}
	return isOpen(submission);
}

/** Staff and the uploader may save the file. */
export const mayDownload = (
	actor: Actor | null,
	upload: Pick<UploadDoc, "ownerId">
): boolean =>
	Boolean(
		actor && (String(upload.ownerId) === actor.id || isModerator(actor.role))
	);

/** The sound block of a submission for this viewer. */
export function audioView(
	upload: UploadDoc,
	actor: Actor | null,
	submission: SubmissionState
): DesignAudioView {
	const removed = Boolean(upload.removedAt);
	const live = Boolean(upload.storedAt) && !upload.deletedAt && !removed;
	return {
		bytes: upload.bytes,
		canDownload: live && mayDownload(actor, upload),
		canListen: live && mayListen(actor, upload, submission),
		canRemove: live && isModerator(shownRole(actor?.role)),
		durationMs: upload.durationMs,
		id: String(upload._id),
		removed,
		sampleRate: upload.sampleRate,
	};
}

/**
 * `GET /uploads/:id/audio`: the bytes for a viewer who may listen. Everything
 * the viewer may not hear is the same 404 as a sound that does not exist.
 */
export async function readUploadAudio(actor: Actor, uploadId: string) {
	if (!mongoose.Types.ObjectId.isValid(uploadId)) {
		throw notFound();
	}
	const upload = await WorkshopUploadModel.findOne({
		...LIVE,
		_id: toObjectId(uploadId),
	}).lean<UploadDoc>();
	if (!upload) {
		throw notFound();
	}
	const submission = upload.submissionId
		? await WorkshopSubmissionModel.findById(upload.submissionId, {
				deleted: 1,
				result: 1,
				userId: 1,
			}).lean()
		: null;
	if (!mayListen(actor, upload, submission)) {
		throw notFound();
	}
	const bytes = await uploadStorage().get(uploadKey(String(upload._id)));
	if (!bytes) {
		throw notFound();
	}
	return { bytes, canDownload: mayDownload(actor, upload), upload };
}

const SAFE_NAME = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * File name for `Content-Disposition`: the sound's game name when it has one
 * (`<function>.wav`, what staff convert to `<function>.mp3`), else the kind
 * and the end of the id. Only letters, digits, `_` and `-` ever reach the header.
 */
export async function downloadName(upload: UploadDoc): Promise<string> {
	const design = upload.submissionId
		? await WorkshopDesignModel.findOne(
				{ workshopId: upload.submissionId },
				{ soundName: 1 }
			).lean()
		: null;
	const name = design?.soundName ?? "";
	const fallback = `${upload.kind}-${String(upload._id).slice(-6)}`;
	return `${SAFE_NAME.test(name) ? name : fallback}.wav`;
}

/* ------------------------------ staff removal ----------------------------- */

/**
 * `DELETE /uploads/:id` (mod): remove a sound for good. The submission and
 * the upload's record stay (who uploaded which file, who removed it and
 * why); the bytes are deleted. Logged in the staff audit log, and the
 * uploader is told.
 */
export async function removeUploadByStaff(
	staff: StaffActor,
	uploadId: string,
	reason: string
) {
	if (!mongoose.Types.ObjectId.isValid(uploadId)) {
		throw notFound();
	}
	const _id = toObjectId(uploadId);
	const existing = await WorkshopUploadModel.findById(_id).lean<UploadDoc>();
	if (!existing) {
		throw notFound();
	}
	if (existing.removedAt) {
		throw new UploadError(
			409,
			"SOUND_ALREADY_REMOVED",
			"This sound was already removed"
		);
	}
	const submission = existing.submissionId
		? await WorkshopSubmissionModel.findById(existing.submissionId, {
				title: 1,
				userId: 1,
			}).lean()
		: null;
	const claimed = await withTransaction(async (session) => {
		const now = new Date();
		const doc = await WorkshopUploadModel.findOneAndUpdate(
			{ _id, deletedAt: null, removedAt: null },
			{
				$set: {
					deletedAt: now,
					removedAt: now,
					removedById: toObjectId(String(staff.id)),
					removedReason: reason,
				},
			},
			{ returnDocument: "after", session }
		).lean<UploadDoc>();
		if (!doc) {
			throw new UploadError(
				409,
				"SOUND_ALREADY_REMOVED",
				"This sound was already removed"
			);
		}
		const where = submission
			? `workshop submission "${submission.title}" (${String(existing.submissionId)})`
			: "an unattached workshop upload";
		await logStaffAction(
			staff,
			`removed the sound of ${where}: upload ${uploadId}, sha256 ${doc.sha256}, uploader ${doc.steamId ?? String(doc.ownerId)}. Reason: ${reason}`,
			{ session }
		);
		if (existing.submissionId) {
			// Out of the game too, when it was published (#679).
			await requestRemoval(session, existing.submissionId);
		}
		if (submission) {
			await notifyUser(
				doc.ownerId,
				{
					message: `The sound of your workshop submission "${submission.title}" was removed by a moderator. (Reason: ${reason})`,
					payload: {
						href: `/workshop/${String(existing.submissionId)}`,
						workshopId: String(existing.submissionId),
					},
					title: "Workshop Sound Removed",
					type: "workshop.sound_removed",
				},
				session
			);
		}
		return doc;
	});
	await finishRemoval(claimed);
	return { removed: true as const };
}
