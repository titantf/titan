/**
 * The browser's side of picture uploads (`@hype/contracts/media-uploads`):
 * which files of a paste or a drop are pictures, a check before anything is
 * sent, the upload itself (a picture that is too large is made smaller first,
 * picture-fit.ts), and what to say when it fails. The server reads the type
 * from the bytes and has the last word on both.
 */
import {
	fetchWithTimeout,
	isUnauthorized,
	RequestTimeoutError,
} from "@hype/contracts/http-client";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import {
	MEDIA_UPLOAD_ATTEMPT_FIELD,
	MEDIA_UPLOAD_FIELD,
	MEDIA_UPLOAD_LIMITS,
	MEDIA_UPLOADS_PATH,
	type MediaUpload,
	type MediaUploadRemoved,
	type MediaUploadStatus,
} from "@hype/contracts/media-uploads";

import {
	ApiError,
	api,
	attemptFinished,
	newIdempotencyKey,
	parseApiResponse,
} from "./api-client";
import { PictureError } from "./picture-error";
import { platform, siteFetch } from "./platform";

export { PictureError } from "./picture-error";

/** 8 MB on a slow phone connection needs longer than a normal request. */
const UPLOAD_TIMEOUT_MS = 180_000;
const MB = 1024 * 1024;

/** The limits in words, for the note under a picture field. */
export const PICTURE_UPLOAD_NOTE = `PNG, JPG, WebP or GIF. Large photos are made smaller for you; a moving picture can be up to ${MEDIA_UPLOAD_LIMITS.animatedBytes / MB} MB.`;

/** Whether the server takes uploads; the same answer for everybody. */
export const mediaUploadStatusQuery = {
	queryFn: () => api.get<MediaUploadStatus>(`${MEDIA_UPLOADS_PATH}/status`),
	queryKey: ["media", "uploads", "status"],
	staleTime: 300_000,
} as const;

const WRONG_TYPE = "Use a PNG, JPG, WebP or GIF picture.";
const PICTURE_NAME_RE = /\.(?:avif|gif|hei[cf]|jpe?g|png|webp)$/i;

/** Windows gives the browser no type for a HEIC photo: its name tells. */
const isPicture = ({ name, type }: Pick<File, "name" | "type">): boolean =>
	type ? type.startsWith("image/") : PICTURE_NAME_RE.test(name);

/** What is read of a paste or a drop. */
interface Transfer {
	files: ArrayLike<File>;
	getData: (type: string) => string;
}

/**
 * The picture files of a paste or a drop, or none when it is something else.
 * A cell copied from a spreadsheet or a word processor comes as text with a
 * picture of it: that is a paste of text. A picture copied from a web page
 * comes with its HTML only, so it counts as a picture.
 */
export function picturesOf(data: Transfer | null): File[] {
	if (!data || data.getData("text/plain").trim()) {
		return [];
	}
	return Array.from(data.files).filter(isPicture);
}

/**
 * What to say about a paste or a drop with a file that is no picture, or null.
 * Without it such a file is left out in silence, or the browser opens it in
 * place of the page.
 */
export function otherFileProblem(data: Transfer | null): string | null {
	if (!data || data.getData("text/plain").trim()) {
		return null;
	}
	return Array.from(data.files).every(isPicture) ? null : WRONG_TYPE;
}

/**
 * Why a file cannot be sent, or null. A large one is made to fit, and another
 * kind of photo (HEIC) is tried: picture-fit.ts says when that does not work.
 */
export function pictureProblem(
	file: Pick<File, "size" | "type">
): string | null {
	if (
		file.type === "image/svg+xml" ||
		(file.type && !file.type.startsWith("image/"))
	) {
		return WRONG_TYPE;
	}
	if (file.size === 0) {
		return "This file is empty.";
	}
	return null;
}

/** Why an upload failed, in words: the server's own reason when it gave one. */
export function uploadErrorText(error: unknown): string {
	if (isUnauthorized(error)) {
		return "Sign in to upload a picture.";
	}
	if (error instanceof ApiError && !error.code.startsWith("HTTP_")) {
		return error.message;
	}
	if (error instanceof RequestTimeoutError) {
		return "The upload took too long. Check your connection and try again.";
	}
	if (error instanceof PictureError) {
		return error.message;
	}
	return "The picture could not be uploaded. Try again.";
}

/** The picture itself is at fault: another one can still go through. */
export const isPictureAtFault = (error: unknown): boolean =>
	error instanceof PictureError ||
	(error instanceof ApiError && [413, 415, 422].includes(error.status));

export interface UploadOptions {
	/** How much of the picture has been sent, from 0 to 1. */
	onProgress?: (fraction: number) => void;
	signal?: AbortSignal;
}

/**
 * Tries that ended without an answer, by file: the picture may be stored all
 * the same. The next try with that file takes the name over, and the server
 * gives back the picture it has (#1721).
 */
const unanswered = new Map<string, string>();

const sameFile = ({ lastModified, name, size, type }: File) =>
	JSON.stringify([name, size, type, lastModified]);

/** Send one picture and get back where it is served from. */
export async function uploadPicture(
	file: File,
	options: UploadOptions = {}
): Promise<MediaUpload> {
	const problem = pictureProblem(file);
	if (problem) {
		throw new PictureError(problem);
	}
	const which = sameFile(file);
	const attempt = unanswered.get(which) ?? newIdempotencyKey();
	// Taken, not shared: the same file sent twice at once is two pictures.
	unanswered.delete(which);
	try {
		return await sendPicture(file, attempt, options);
	} catch (error) {
		if (!(attemptFinished(error) || error instanceof PictureError)) {
			unanswered.set(which, attempt);
		}
		throw error;
	}
}

async function sendPicture(
	file: File,
	attempt: string,
	{ onProgress, signal }: UploadOptions
): Promise<MediaUpload> {
	const { fitPicture } = await import("./picture-fit");
	const body = new FormData();
	body.set(MEDIA_UPLOAD_ATTEMPT_FIELD, attempt);
	body.set(MEDIA_UPLOAD_FIELD, await fitPicture(file));
	// Without progress (the launcher) the whole picture leaves in one step and
	// is stored whatever happens here. Its answer is awaited then, also after a
	// stop: it names the file that has to be deleted again.
	const canStop = platform().uploadProgress !== false;
	const send =
		onProgress && canStop
			? (await import("./upload-request")).sendWithProgress(onProgress)
			: siteFetch;
	signal?.throwIfAborted();
	const res = await fetchWithTimeout(
		send,
		MEDIA_UPLOADS_PATH,
		{
			body,
			credentials: "include",
			headers: {
				Accept: "application/json",
				[IDEMPOTENCY_HEADER]: newIdempotencyKey(),
			},
			method: "POST",
			signal: canStop ? signal : undefined,
		},
		UPLOAD_TIMEOUT_MS
	);
	return parseApiResponse<MediaUpload>(res);
}

/**
 * Takes back a picture that was never posted: its file goes from storage.
 * `leaving` lets the request outlive the page.
 */
export function removeUpload(id: string, leaving = false): Promise<void> {
	return api
		.delete<MediaUploadRemoved>(`${MEDIA_UPLOADS_PATH}/${id}`, undefined, {
			keepalive: leaving,
		})
		.then(() => undefined);
}
