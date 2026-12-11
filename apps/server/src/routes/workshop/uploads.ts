// /api/workshop/uploads: the Item Designer's sounds.
//
//   POST   /audio        upload one cut WAV (multipart: file, kind), signed in
//   GET    /:id/audio    play it (uploader, staff, players once it is attached
//                        to an open submission); ?download=1 for uploader/staff
//   DELETE /:id          staff: remove the sound, with a reason (audit log)
//
// The upload accepts only the WAV the designer writes (services/workshop/wav.ts)
// and has its own body limit (BODY_LIMITS in app.ts).
import {
	AUDIO_UPLOAD_MAX_BYTES,
	AUDIO_UPLOADS_PER_HOUR,
} from "@hype/contracts/workshop-designer";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	HttpError,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	downloadName,
	readUploadAudio,
	removeUploadByStaff,
} from "../../services/workshop/upload-access";
import { createUpload, UploadError } from "../../services/workshop/uploads";
import { ifNoneMatchHits } from "../game/etag";
import {
	audioQuery,
	audioUploadForm,
	removeUploadBody,
	uploadResult,
} from "./designer-schemas";
import { actorOf, idParam } from "./schemas";

const RANGE = /^bytes=(?<start>\d*)-(?<suffix>\d*)$/u;

/** One `Range: bytes=a-b` request against `size` bytes; null = not satisfiable. */
export function byteRange(
	header: string,
	size: number
): { end: number; start: number } | null {
	const match = RANGE.exec(header.trim());
	if (!match || (match[1] === "" && match[2] === "")) {
		return null;
	}
	if (match[1] === "") {
		// "-N": the last N bytes.
		const suffix = Number(match[2]);
		return suffix > 0
			? { end: size - 1, start: Math.max(0, size - suffix) }
			: null;
	}
	const start = Number(match[1]);
	const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
	return start <= end && start < size ? { end, start } : null;
}

export const uploadRoutes = new Hono<AppEnv>()
	.post(
		"/audio",
		describe({
			errors: [
				{ code: "AUDIO_TOO_LARGE", status: 413 },
				{ code: "NOT_WAV", status: 422 },
				{ code: "WAV_LAYOUT", status: 422 },
				{ code: "WAV_NOT_PCM", status: 422 },
				{ code: "WAV_NOT_MONO", status: 422 },
				{ code: "WAV_NOT_16_BIT", status: 422 },
				{ code: "WAV_SAMPLE_RATE", status: 422 },
				{ code: "WAV_HEADER_MISMATCH", status: 422 },
				{ code: "WAV_LENGTH_MISMATCH", status: 422 },
				{ code: "WAV_TOO_SHORT", status: 422 },
				{ code: "WAV_TOO_LONG", status: 422 },
				{ code: "WAV_RATE_FOR_LENGTH", status: 422 },
				{ code: "NOT_A_SOUND_KIND", status: 422 },
			],
			response: uploadResult,
			status: 201,
			summary:
				"Upload a sound cut in the Item Designer (mono 16 bit PCM WAV, 44.1 or 22.05 kHz)",
		}),
		requireUser,
		rateLimit({
			key: "workshop.upload",
			max: AUDIO_UPLOADS_PER_HOUR,
			windowMs: 3_600_000,
		}),
		idempotent(),
		validate("form", audioUploadForm),
		async (c) => {
			const { file, kind } = c.req.valid("form");
			if (file.size > AUDIO_UPLOAD_MAX_BYTES) {
				throw new UploadError(
					413,
					"AUDIO_TOO_LARGE",
					`The sound is larger than ${AUDIO_UPLOAD_MAX_BYTES} bytes`
				);
			}
			const bytes = new Uint8Array(await file.arrayBuffer());
			const { created, upload } = await createUpload(actorOf(c), kind, bytes);
			return c.json(upload, created ? 201 : 200);
		}
	)
	.get(
		"/:id/audio",
		describe({
			contentType: "audio/wav",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			summary:
				"Play an uploaded workshop sound (signed in; see who may listen)",
		}),
		requireUser,
		rateLimit({ key: "workshop.audio", max: 240, windowMs: 60_000 }),
		validate("param", idParam),
		validate("query", audioQuery),
		async (c) => {
			const { bytes, canDownload, upload } = await readUploadAudio(
				actorOf(c),
				c.req.valid("param").id
			);
			const download = c.req.valid("query").download === "1";
			if (download && !canDownload) {
				throw new HttpError(
					403,
					"FORBIDDEN",
					"Only the author and staff can download this sound"
				);
			}
			const name = await downloadName(upload);
			c.header("Content-Type", "audio/wav");
			c.header("X-Content-Type-Options", "nosniff");
			c.header(
				"Content-Disposition",
				`${download ? "attachment" : "inline"}; filename="${name}"`
			);
			// Kept by the browser only, and checked again on every use: access
			// ends when a submission is closed or staff remove the sound.
			c.header("Cache-Control", "private, max-age=0, must-revalidate");
			const etag = `"${upload.sha256}"`;
			c.header("ETag", etag);
			c.header("Accept-Ranges", "bytes");
			// Revalidation after the access check above (the app's generic ETag
			// middleware only answers public responses).
			if (ifNoneMatchHits(c.req.header("if-none-match"), etag)) {
				return c.body(null, 304);
			}
			const rangeHeader = c.req.header("range");
			if (!rangeHeader) {
				return c.body(bytes, 200);
			}
			const range = byteRange(rangeHeader, bytes.length);
			if (!range) {
				c.header("Content-Range", `bytes */${bytes.length}`);
				return c.body(null, 416);
			}
			c.header(
				"Content-Range",
				`bytes ${range.start}-${range.end}/${bytes.length}`
			);
			return c.body(bytes.slice(range.start, range.end + 1), 206);
		}
	)
	.delete(
		"/:id",
		describe({
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "SOUND_ALREADY_REMOVED", status: 409 },
			],
			response: z.object({ removed: z.literal(true) }),
			summary:
				"Staff: remove the sound of a submission (the submission stays; logged with the reason)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", removeUploadBody),
		async (c) =>
			c.json(
				await removeUploadByStaff(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	);
