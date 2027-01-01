"use client";

import { newIdempotencyKey } from "@hype/contracts/idempotency";
import { useCallback, useEffect, useRef, useState } from "react";

import {
	fileProblem,
	pixelProblem,
	type ScreenshotLimits,
	yearFromName,
} from "./submissions";
import { isVideoFile, videoProblem } from "./videos";

export interface PickedPicture {
	file: File;
	/** Width and height in pixels, once the browser has read the file. */
	size: [number, number] | null;
	/** Only on a video: the picture of it for the wall, null until it is made. */
	still?: File | null;
	/** The second of the video the still was taken at. */
	stillAt?: number;
	url: string;
}

/** A video was picked, not a picture. */
export const isVideo = (picture: PickedPicture | null): boolean =>
	picture?.still !== undefined;

/** Two times closer than this (in seconds) show the same picture. */
const SAME_MOMENT = 0.001;

/**
 * The form with the picture the video stands at. The dialog takes it again
 * each time it opens: at the same moment the form stays as it is, and with
 * another picture it is another request (#6431).
 */
export function withStill(
	draft: ScreenshotDraft,
	still: File,
	stillAt: number
): ScreenshotDraft {
	const { picture } = draft;
	if (!(picture && isVideo(picture))) {
		return draft;
	}
	return picture.still &&
		picture.stillAt !== undefined &&
		Math.abs(picture.stillAt - stillAt) < SAME_MOMENT
		? draft
		: {
				...draft,
				key: newIdempotencyKey(),
				picture: { ...picture, still, stillAt },
			};
}

/** Why the picked file cannot be sent, or null. */
function pickProblem(
	file: File,
	limits: ScreenshotLimits,
	videos: boolean
): string | null {
	if (!videos) {
		return fileProblem(file, limits);
	}
	if (isVideoFile(file)) {
		return videoProblem(file);
	}
	return file.type && !file.type.startsWith("image/")
		? "Use a JPG, PNG or WebP picture, or an mp4 video."
		: fileProblem(file, limits);
}

export interface ScreenshotDraft {
	caption: string;
	/** The same until something in the form changes (see `sendScreenshot`). */
	key: string;
	map: string | null;
	picture: PickedPicture | null;
	/** What is wrong with the picture that was picked last. */
	problem: string | null;
	showName: boolean;
	/** Null until the player picks one, or the file's name says it. */
	year: number | null;
	/** `year` was read from the file's name: another file changes it. */
	yearFromFile: boolean;
}

const empty = (showName = true): ScreenshotDraft => ({
	caption: "",
	key: newIdempotencyKey(),
	map: null,
	picture: null,
	problem: null,
	showName,
	year: null,
	yearFromFile: false,
});

/**
 * The form's content. It lives above the dialog, so a drawer pulled shut by
 * accident (or closed with Back) still has the picture when it opens again.
 * `limits` are the server's (`GET /status`); `videos` takes an mp4 too.
 */
export function useScreenshotDraft(limits: ScreenshotLimits, videos = false) {
	const [draft, setDraft] = useState<ScreenshotDraft>(empty);
	const url = useRef<string | null>(null);

	const keepUrl = useCallback((next: string | null) => {
		if (url.current) {
			URL.revokeObjectURL(url.current);
		}
		url.current = next;
	}, []);
	useEffect(() => () => keepUrl(null), [keepUrl]);

	const edit = useCallback(
		(
			patch: Partial<
				Pick<ScreenshotDraft, "caption" | "map" | "showName" | "year">
			>
		) =>
			setDraft((was) => ({
				...was,
				...patch,
				key: newIdempotencyKey(),
				yearFromFile: was.yearFromFile && patch.year === undefined,
			})),
		[]
	);

	const pick = useCallback(
		(file: File) => {
			const problem = pickProblem(file, limits, videos);
			const picture = problem
				? null
				: {
						file,
						size: null,
						...(videos && isVideoFile(file) ? { still: null } : {}),
						url: URL.createObjectURL(file),
					};
			keepUrl(picture?.url ?? null);
			const named = yearFromName(file.name);
			setDraft((was) => ({
				...was,
				key: newIdempotencyKey(),
				picture,
				problem,
				year: named ?? (was.yearFromFile ? null : was.year),
				yearFromFile: named !== null,
			}));
		},
		[keepUrl, limits, videos]
	);

	/** The preview has loaded: now the size in pixels is known. */
	const measured = useCallback(
		(width: number, height: number) =>
			setDraft((was) =>
				was.picture
					? {
							...was,
							picture: { ...was.picture, size: [width, height] },
							problem: pixelProblem(
								width,
								height,
								limits,
								isVideo(was.picture) ? "video" : "picture"
							),
						}
					: was
			),
		[limits]
	);

	/** The picture the video stands at now. */
	const still = useCallback(
		(file: File, at: number) => setDraft((was) => withStill(was, file, at)),
		[]
	);

	/** The browser could not draw the file. */
	const unreadable = useCallback(() => {
		keepUrl(null);
		setDraft((was) => ({
			...was,
			picture: null,
			problem: isVideo(was.picture)
				? "This browser can't play this video. Save it as an mp4 with H.264 and choose it again."
				: "This file could not be read as a picture.",
		}));
	}, [keepUrl]);

	const clear = useCallback(() => {
		keepUrl(null);
		setDraft((was) => empty(was.showName));
	}, [keepUrl]);

	return { clear, draft, edit, measured, pick, still, unreadable };
}
