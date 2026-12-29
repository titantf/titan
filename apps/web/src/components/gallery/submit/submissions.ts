/**
 * The browser's side of "Send a screenshot"
 * (`@hype/contracts/gallery-submissions`): a check before anything is sent,
 * the upload, and what to say when it fails. The server reads the type, the
 * size and the pixels from the file itself and has the last word.
 */
import {
	GALLERY_SUBMISSION_FIELDS as FIELDS,
	GALLERY_SUBMISSION_TYPES,
	GALLERY_SUBMISSIONS_PATH,
	type GalleryPlace,
	galleryYears,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import type {
	GalleryMySubmissions,
	GallerySubmission,
	GallerySubmissionsOpen,
} from "@hype/contracts/gallery-submissions-schemas";
import {
	fetchWithTimeout,
	isUnauthorized,
	RequestTimeoutError,
} from "@hype/contracts/http-client";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";

import {
	ApiError,
	api,
	newIdempotencyKey,
	parseApiResponse,
} from "@/lib/api-client";

import { steamTakenAt } from "../wall-layout";

/** 8 MB on a slow connection needs longer than a normal request. */
const UPLOAD_TIMEOUT_MS = 180_000;
const MB = 1024 * 1024;

export const SCREENSHOT_ACCEPT = GALLERY_SUBMISSION_TYPES.join(",");

/** The limits the server gives (`GET /status` and `GET /mine`). */
export type ScreenshotLimits = GallerySubmissionsOpen["limits"];

/** The map whose page a screenshot is sent from: it goes in its gallery. */
export interface ScreenshotMap {
	/** BSP name. */
	name: string;
	title: string;
}

/** What a picture must be, as the form lists it. */
export const screenshotRules = (limits: ScreenshotLimits) => [
	`JPG, PNG or WebP, up to ${limits.uploadBytes / MB} MB and at least ${limits.minWidth} × ${limits.minHeight}`,
	"Your own TF2 screenshot",
	"No chat, scoreboard or menus over the picture",
];

/**
 * Whether the site takes screenshots now. Closed while the server has no
 * storage for them: the wall then links to Discord only.
 */
export const submissionsStatusQuery = {
	queryFn: () =>
		api.get<GallerySubmissionsOpen>(`${GALLERY_SUBMISSIONS_PATH}/status`),
	queryKey: ["gallery", "submissions", "status"],
	staleTime: 60_000,
} as const;

export const mySubmissionsQuery = {
	queryFn: () =>
		api.get<GalleryMySubmissions>(`${GALLERY_SUBMISSIONS_PATH}/mine`),
	queryKey: ["gallery", "submissions", "mine"],
	staleTime: 30_000,
} as const;

/** Delete the player's own pending or turned down submission. */
export const deleteSubmission = (id: string) =>
	api.delete<{ deleted: true }>(
		`${GALLERY_SUBMISSIONS_PATH}/${encodeURIComponent(id)}`
	);

/** Why a file cannot be sent, or null. An unknown type is the server's call. */
export function fileProblem(
	file: Pick<File, "size" | "type">,
	limits: Pick<ScreenshotLimits, "uploadBytes">
): string | null {
	if (
		file.type &&
		!(GALLERY_SUBMISSION_TYPES as readonly string[]).includes(file.type)
	) {
		return "Use a JPG, PNG or WebP picture.";
	}
	if (file.size === 0) {
		return "This file is empty.";
	}
	if (file.size > limits.uploadBytes) {
		return `This picture is too large. The limit is ${limits.uploadBytes / MB} MB.`;
	}
	return null;
}

/** Why a picture of this size in pixels cannot be sent, or null. */
export function pixelProblem(
	width: number,
	height: number,
	limits: Pick<ScreenshotLimits, "minHeight" | "minWidth">,
	what: "picture" | "video" = "picture"
): string | null {
	// Upright ones are fine, as on the server: the long side against the width.
	if (
		Math.max(width, height) < limits.minWidth ||
		Math.min(width, height) < limits.minHeight
	) {
		return `This ${what} is ${width} × ${height}. It must be at least ${limits.minWidth} × ${limits.minHeight}.`;
	}
	if (
		Math.max(width, height) > LIMITS.maxEdge ||
		width * height > LIMITS.maxPixels
	) {
		return `This ${what} is ${width} × ${height}, which is too large.`;
	}
	return null;
}

/** The year in a Steam screenshot's file name (`20210121193411_1.jpg`). */
export function yearFromName(name: string, now?: Date): number | null {
	const year = steamTakenAt(name)?.getUTCFullYear();
	return year && galleryYears(now).includes(year) ? year : null;
}

/** How many screenshots the player may still send today (UTC). */
export const leftToday = (
	mine: Pick<GalleryMySubmissions, "limits" | "usedToday">
): number => Math.max(0, mine.limits.perDay - mine.usedToday);

export interface ScreenshotToSend {
	caption: string;
	file: File;
	/** BSP name, or null when the player named no map. */
	map: string | null;
	/** Left out: the wall. "map" is the gallery of `map`. */
	place?: GalleryPlace;
	showName: boolean;
	/** The one year it is from (`galleryYears`). */
	year: number;
}

/**
 * Send one screenshot for review. `key` stays the same when the same picture
 * is sent again after a failure, so a lost answer never makes two of it.
 */
export async function sendScreenshot(
	{ caption, file, map, place, showName, year }: ScreenshotToSend,
	key: string = newIdempotencyKey()
): Promise<GallerySubmission> {
	const body = new FormData();
	body.set(FIELDS.file, file);
	body.set(FIELDS.own, "true");
	body.set(FIELDS.showName, String(showName));
	body.set(FIELDS.year, String(year));
	if (caption.trim()) {
		body.set(FIELDS.caption, caption.trim());
	}
	if (map) {
		body.set(FIELDS.map, map);
	}
	if (place) {
		body.set(FIELDS.place, place);
	}
	const res = await fetchWithTimeout(
		fetch,
		GALLERY_SUBMISSIONS_PATH,
		{
			body,
			credentials: "include",
			headers: { Accept: "application/json", [IDEMPOTENCY_HEADER]: key },
			method: "POST",
		},
		UPLOAD_TIMEOUT_MS
	);
	return parseApiResponse<GallerySubmission>(res);
}

/** Why sending failed, in words: the server's own reason when it gave one. */
export function sendErrorText(
	error: unknown,
	what: "screenshot" | "video" = "screenshot"
): string {
	if (isUnauthorized(error)) {
		return `Sign in to send a ${what}.`;
	}
	if (error instanceof ApiError && !error.code.startsWith("HTTP_")) {
		return error.message;
	}
	if (error instanceof RequestTimeoutError) {
		return "Sending took too long. Check your connection and try again.";
	}
	return `The ${what} could not be sent. Try again.`;
}
