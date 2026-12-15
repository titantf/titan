// Turns an uploaded screenshot into the one file the server keeps, and an
// accepted one into the wall's files.
//
// On upload: the type is read from the bytes (PNG, JPEG or still WebP; the
// file name and Content-Type are never trusted), the size checked from the
// header before any pixel is decoded (Bun.Image `maxPixels` refuses a
// decompression bomb before allocating), then the picture is decoded and
// written again as WebP and its ICC/EXIF/XMP chunks dropped: nothing of the
// original file (camera data, GPS, editor tags) is kept.
//
// On accept: the stored WebP becomes the wall's widths (GALLERY_WIDTHS) and
// its average colour. Same codec as the page background
// (../page-background/picture.ts).
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

import { DomainError } from "@hype/contracts/errors";
import {
	GALLERY_SUBMISSION_ERROR_CODES as CODES,
	GALLERY_SUBMISSION_LIMITS as LIMITS,
} from "@hype/contracts/gallery-submissions";
import { Image } from "bun";

import { isAnimated, sniffPicture } from "../page-background/sniff";
import { stripWebp } from "../page-background/webp-strip";
import { GALLERY_WIDTHS, galleryKeyOf } from "./images";

/** WebP quality of the kept file (the wall's original) and of each width. */
const STORED_QUALITY = 90;
const WIDTH_QUALITY = 80;

export class GallerySubmissionError extends DomainError {
	constructor(
		status: 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 503,
		code: string,
		message: string
	) {
		super(status, code, message);
		this.name = "GallerySubmissionError";
	}
}

const MB = 1024 * 1024;

export const refuse = {
	animated: () =>
		new GallerySubmissionError(
			422,
			CODES.animated,
			"Send a still screenshot, not an animation."
		),
	notAPicture: () =>
		new GallerySubmissionError(
			415,
			CODES.notAPicture,
			"Send a JPG, PNG or WebP screenshot."
		),
	tooBig: () =>
		new GallerySubmissionError(
			422,
			CODES.dimensions,
			`The screenshot is too big: at most ${LIMITS.maxEdge} pixels a side.`
		),
	tooLarge: () =>
		new GallerySubmissionError(
			413,
			CODES.tooLarge,
			`The file is over ${LIMITS.uploadBytes / MB} MB.`
		),
	tooSmall: () =>
		new GallerySubmissionError(
			422,
			CODES.tooSmall,
			`The screenshot is too small: at least ${LIMITS.minWidth} × ${LIMITS.minHeight} pixels.`
		),
	unreadable: () =>
		new GallerySubmissionError(
			422,
			CODES.unreadable,
			"The file is damaged and could not be read."
		),
};

/** Maps a Bun.Image rejection to a fixed refusal; anything else is rethrown. */
function codecRefusal(error: unknown): GallerySubmissionError {
	switch ((error as { code?: unknown } | null)?.code) {
		case "ERR_IMAGE_TOO_MANY_PIXELS":
			return refuse.tooBig();
		case "ERR_IMAGE_UNKNOWN_FORMAT":
		case "ERR_IMAGE_FORMAT_UNSUPPORTED":
			return refuse.notAPicture();
		case "ERR_IMAGE_DECODE_FAILED":
			return refuse.unreadable();
		default:
			throw error;
	}
}

export interface PreparedScreenshot {
	/** Key on the wall: start of the MD5 of `webp` (./images-keys.ts). */
	galleryKey: string;
	height: number;
	/** sha256 of the upload as sent. */
	sha256: string;
	/** The cleaned file to keep. */
	webp: Uint8Array;
	width: number;
}

/** Checks and cleans an upload; throws a GallerySubmissionError when refused. */
export async function prepareScreenshot(
	input: Uint8Array
): Promise<PreparedScreenshot> {
	if (input.length > LIMITS.uploadBytes) {
		throw refuse.tooLarge();
	}
	const type = sniffPicture(input);
	if (!type) {
		throw refuse.notAPicture();
	}
	if (isAnimated(input, type)) {
		throw refuse.animated();
	}
	try {
		const header = await new Image(input, {
			maxPixels: LIMITS.maxPixels,
		}).metadata();
		checkSize(header.width, header.height);
		const encoded = await new Image(input, { maxPixels: LIMITS.maxPixels })
			.webp({ quality: STORED_QUALITY })
			.bytes();
		const webp = stripWebp(encoded);
		// Read back from the kept bytes: the rebuilt file must open, and an
		// EXIF rotation may have swapped the sides.
		const { height, width } = await new Image(webp).metadata();
		checkSize(width, height);
		return {
			galleryKey: galleryKeyOf(webp),
			height,
			sha256: createHash("sha256").update(input).digest("hex"),
			webp,
			width,
		};
	} catch (error) {
		throw error instanceof GallerySubmissionError
			? error
			: codecRefusal(error);
	}
}

function checkSize(width: number, height: number) {
	// Portrait screenshots are fine: the short side against the short limit.
	const long = Math.max(width, height);
	const short = Math.min(width, height);
	if (long < LIMITS.minWidth || short < LIMITS.minHeight) {
		throw refuse.tooSmall();
	}
	if (long > LIMITS.maxEdge) {
		throw refuse.tooBig();
	}
}

/** The wall's WebP per stored width (never wider than the picture). */
export async function wallWidths(
	webp: Uint8Array
): Promise<{ bytes: Uint8Array; width: number }[]> {
	return await Promise.all(
		GALLERY_WIDTHS.map(async (width) => {
			const encoded = await new Image(webp, { maxPixels: LIMITS.maxPixels })
				.resize(width, undefined, { withoutEnlargement: true })
				.webp({ quality: WIDTH_QUALITY })
				.bytes();
			return { bytes: stripWebp(encoded), width };
		})
	);
}

const PNG_SIGNATURE_BYTES = 8;
const hex = (n: number) => n.toString(16).padStart(2, "0");

/** "#rrggbb" of a 1×1 8-bit PNG (Bun.Image's output); null when unreadable. */
export function pixelColor(png: Uint8Array): string | null {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	let colorType = -1;
	let depth = 0;
	let palette: Uint8Array | null = null;
	const data: Uint8Array[] = [];
	for (let at = PNG_SIGNATURE_BYTES; at + 8 <= png.length; ) {
		const length = view.getUint32(at);
		const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
		const body = png.subarray(at + 8, at + 8 + length);
		if (name === "IHDR") {
			depth = body[8] ?? 0;
			colorType = body[9] ?? -1;
		} else if (name === "PLTE") {
			palette = body;
		} else if (name === "IDAT") {
			data.push(body);
		}
		at += 12 + length;
	}
	if (depth !== 8 || data.length === 0) {
		return null;
	}
	// Row filter byte, then the one pixel.
	const pixel = inflateSync(Buffer.concat(data)).subarray(1);
	let rgb: number[];
	if (colorType === 2 || colorType === 6) {
		rgb = [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0];
	} else if (colorType === 0 || colorType === 4) {
		rgb = [pixel[0] ?? 0, pixel[0] ?? 0, pixel[0] ?? 0];
	} else if (colorType === 3 && palette) {
		const i = (pixel[0] ?? 0) * 3;
		rgb = [palette[i] ?? 0, palette[i + 1] ?? 0, palette[i + 2] ?? 0];
	} else {
		return null;
	}
	return `#${rgb.map(hex).join("")}`;
}

/** Average colour of a picture ("#3a4f6b"), shown while the wall loads it. */
export async function averageColor(webp: Uint8Array): Promise<string> {
	const png = await new Image(webp, { maxPixels: LIMITS.maxPixels })
		.resize(1, 1, { filter: "box", fit: "fill" })
		.png()
		.bytes();
	return pixelColor(png) ?? "#808080";
}

/** Steam's screenshot names: `20231225123456_1.jpg` (the time it was taken). */
const STEAM_NAME =
	/(?:^|_)(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_\d+\.\w+$/;
/** TF2 came out in October 2007: no screenshot is older. */
const FIRST_DAY = Date.UTC(2007, 9, 1);

/** The time in a Steam screenshot's file name, or null. */
export function steamShotTime(fileName: string, now = new Date()): Date | null {
	const m = STEAM_NAME.exec(fileName);
	if (!m) {
		return null;
	}
	const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
	const time = Date.UTC(
		year ?? 0,
		(month ?? 1) - 1,
		day ?? 1,
		hour ?? 0,
		minute ?? 0,
		second ?? 0
	);
	const date = new Date(time);
	// Reject rolled-over parts (month 13, day 32) and impossible times.
	if (
		date.getUTCMonth() !== (month ?? 1) - 1 ||
		date.getUTCDate() !== day ||
		time < FIRST_DAY ||
		time > now.getTime() + 86_400_000
	) {
		return null;
	}
	return date;
}
