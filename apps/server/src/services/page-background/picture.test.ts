// The page background's picture check and re-encode, without HTTP: what is
// accepted, what is refused with which code, and that what is stored is a
// bare WebP within the output edge with none of the input's metadata.
import { describe, expect, test } from "bun:test";

import {
	PAGE_BACKGROUND_ERROR_CODES as CODES,
	PAGE_BACKGROUND_LIMITS as LIMITS,
} from "@hype/contracts/page-background";
import { Image } from "bun";

import { PageBackgroundError, preparePicture } from "./picture";
import { webpChunks } from "./sniff";
import {
	animatedWebp,
	asText,
	jpegWithExif,
	NOT_PICTURES,
	PLANTED,
	png,
	pngClaiming,
	pngSized,
	webp,
} from "./testing/pictures";
import { stripWebp } from "./webp-strip";

async function refusal(input: Uint8Array): Promise<[number, string]> {
	try {
		await preparePicture(input);
	} catch (error) {
		if (error instanceof PageBackgroundError) {
			return [error.status, error.code];
		}
		throw error;
	}
	throw new Error("expected a refusal");
}

const chunkTypes = (bytes: Uint8Array) =>
	[...webpChunks(bytes)].map((chunk) => chunk.type);

describe("preparePicture", () => {
	test("a PNG becomes a WebP of the same size", async () => {
		const out = await preparePicture(png(320, 180));
		expect({ height: out.height, width: out.width }).toEqual({
			height: 180,
			width: 320,
		});
		expect(asText(out.webp.subarray(0, 4))).toBe("RIFF");
		expect(asText(out.webp.subarray(8, 12))).toBe("WEBP");
		expect(out.bytes).toBe(out.webp.length);
		expect(await new Image(out.webp).metadata()).toEqual({
			format: "webp",
			height: 180,
			width: 320,
		});
	});

	test("a JPEG and a still WebP are taken", async () => {
		expect((await preparePicture(await jpegWithExif(64, 48))).width).toBe(64);
		expect((await preparePicture(await webp(50, 40))).height).toBe(40);
	});

	test("a picture over the output edge is scaled down inside it", async () => {
		const out = await preparePicture(png(LIMITS.outputEdge + 440, 1000));
		expect(out.width).toBe(LIMITS.outputEdge);
		expect(out.height).toBe(Math.round((1000 * LIMITS.outputEdge) / 3000));
	});

	test("metadata never survives: PNG text and ICC, JPEG EXIF", async () => {
		const inputs = [
			png(64, 64, { metadata: true }),
			await jpegWithExif(64, 64),
		];
		for (const input of inputs) {
			expect(asText(input)).toContain(PLANTED);
			// biome-ignore lint/performance/noAwaitInLoops: two inputs
			const out = await preparePicture(input);
			expect(asText(out.webp)).not.toContain(PLANTED);
			expect(chunkTypes(out.webp)).toEqual(["VP8 "]);
		}
	});

	test("not a picture: SVG, GIF, HTML, empty", async () => {
		for (const { bytes } of NOT_PICTURES) {
			// biome-ignore lint/performance/noAwaitInLoops: one input at a time
			expect(await refusal(bytes)).toEqual([415, CODES.notAPicture]);
		}
	});

	test("a PNG cut off in its image data is unreadable", async () => {
		expect(await refusal(png(64, 64).subarray(0, 60))).toEqual([
			422,
			CODES.unreadable,
		]);
	});

	test("animated PNG and WebP are refused before decoding", async () => {
		expect(await refusal(png(16, 16, { animated: true }))).toEqual([
			422,
			CODES.animated,
		]);
		expect(await refusal(animatedWebp())).toEqual([422, CODES.animated]);
	});

	test("a header over the pixel cap or the edge is refused from the header alone", async () => {
		expect(await refusal(pngClaiming(40_000, 40_000))).toEqual([
			422,
			CODES.dimensions,
		]);
		expect(await refusal(pngClaiming(4000, 2161))).toEqual([
			422,
			CODES.dimensions,
		]);
		expect(await refusal(pngClaiming(LIMITS.inputEdge + 1, 16))).toEqual([
			422,
			CODES.dimensions,
		]);
	});

	test("a file over the upload size is refused unread", async () => {
		expect(await refusal(pngSized(LIMITS.uploadBytes + 1))).toEqual([
			413,
			CODES.tooLarge,
		]);
	});

	test("refusal messages are fixed text", async () => {
		try {
			await preparePicture(NOT_PICTURES[0]?.bytes ?? new Uint8Array());
		} catch (error) {
			expect((error as Error).message).toBe("Use a PNG, JPG or WebP picture.");
		}
	});
});

describe("stripWebp", () => {
	test("keeps the alpha plane behind a VP8X that says only alpha", async () => {
		const out = await preparePicture(
			png(32, 16, { alpha: true, metadata: true })
		);
		expect(chunkTypes(out.webp)).toEqual(["VP8X", "ALPH", "VP8 "]);
		const [flags] = [...webpChunks(out.webp)];
		expect(out.webp[flags?.data ?? 0]).toBe(0x10);
		expect(asText(out.webp)).not.toContain(PLANTED);
		expect(await new Image(out.webp).metadata()).toEqual({
			format: "webp",
			height: 16,
			width: 32,
		});
	});

	test("refuses a file without image data", () => {
		expect(() => stripWebp(animatedWebp())).toThrow();
	});
});
