// Turns an uploaded page background into the one picture the server keeps:
// the type read from the bytes (PNG, JPEG or still WebP), the size checked
// from the header before any pixel is decoded, then decoded and written
// again as WebP no wider or taller than the output edge, without metadata.
// Nothing of the input is ever sent back: every refusal is a fixed message.
//
// The codec is the runtime's own Bun.Image (libjpeg-turbo, libspng, libwebp,
// built into Bun 1.4.5): its `maxPixels` cap refuses a header claiming more
// pixels before a buffer is allocated, which stops decompression bombs.

import { DomainError } from "@hype/contracts/errors";
import type { PageBackgroundSaved } from "@hype/contracts/page-background";
import {
	PAGE_BACKGROUND_ERROR_CODES as CODES,
	PAGE_BACKGROUND_LIMITS as LIMITS,
} from "@hype/contracts/page-background";
import { Image } from "bun";

import { isAnimated, sniffPicture } from "./sniff";
import { stripWebp } from "./webp-strip";

/** WebP quality of the stored picture, then of the second try when too big. */
const QUALITIES = [82, 68] as const;

export class PageBackgroundError extends DomainError {
	constructor(status: 413 | 415 | 422, code: string, message: string) {
		super(status, code, message);
		this.name = "PageBackgroundError";
	}
}

const refuse = {
	animated: () =>
		new PageBackgroundError(
			422,
			CODES.animated,
			"Use a still picture, not an animation."
		),
	dimensions: () =>
		new PageBackgroundError(
			422,
			CODES.dimensions,
			`Use a picture of at most ${LIMITS.inputEdge} pixels a side and ${LIMITS.inputPixels} pixels in all.`
		),
	notAPicture: () =>
		new PageBackgroundError(
			415,
			CODES.notAPicture,
			"Use a PNG, JPG or WebP picture."
		),
	tooLarge: (what: string, bytes: number) =>
		new PageBackgroundError(
			413,
			CODES.tooLarge,
			`${what} is over ${Math.floor(bytes / 1024)} KB.`
		),
	unreadable: () =>
		new PageBackgroundError(
			422,
			CODES.unreadable,
			"The picture is damaged and could not be read."
		),
};

/** Maps a Bun.Image rejection to a fixed refusal; anything else is rethrown. */
function codecRefusal(error: unknown): PageBackgroundError {
	const code = (error as { code?: unknown } | null)?.code;
	switch (code) {
		case "ERR_IMAGE_TOO_MANY_PIXELS":
			return refuse.dimensions();
		case "ERR_IMAGE_UNKNOWN_FORMAT":
		case "ERR_IMAGE_FORMAT_UNSUPPORTED":
			return refuse.notAPicture();
		case "ERR_IMAGE_DECODE_FAILED":
			return refuse.unreadable();
		default:
			throw error;
	}
}

export interface PreparedPicture extends PageBackgroundSaved {
	/** The WebP to store. */
	webp: Uint8Array;
}

/** The input as a WebP within the output edge, metadata stripped. */
async function encode(input: Uint8Array, quality: number): Promise<Uint8Array> {
	const encoded = await new Image(input, { maxPixels: LIMITS.inputPixels })
		.resize(LIMITS.outputEdge, LIMITS.outputEdge, {
			fit: "inside",
			withoutEnlargement: true,
		})
		.webp({ quality })
		.bytes();
	return stripWebp(encoded);
}

/** Checks, decodes and re-encodes an upload; throws a PageBackgroundError when refused. */
export async function preparePicture(
	input: Uint8Array
): Promise<PreparedPicture> {
	if (input.length > LIMITS.uploadBytes) {
		throw refuse.tooLarge("The picture", LIMITS.uploadBytes);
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
			maxPixels: LIMITS.inputPixels,
		}).metadata();
		if (Math.max(header.width, header.height) > LIMITS.inputEdge) {
			throw refuse.dimensions();
		}
		for (const quality of QUALITIES) {
			// biome-ignore lint/performance/noAwaitInLoops: the second try only runs when the first is too big
			const webp = await encode(input, quality);
			if (webp.length <= LIMITS.storedBytes) {
				// Read back from the stored bytes: the rebuilt file must open.
				const { height, width } = await new Image(webp).metadata();
				return { bytes: webp.length, height, webp, width };
			}
		}
	} catch (error) {
		throw error instanceof PageBackgroundError ? error : codecRefusal(error);
	}
	throw refuse.tooLarge("The picture made from it", LIMITS.storedBytes);
}
