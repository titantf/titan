// R2 layout and keys of the gallery (pure).
//   cd apps/server && bun test src/services/gallery/images-keys.test.ts
import { describe, expect, test } from "bun:test";

import {
	GALLERY_WIDTHS,
	galleryExtOf,
	galleryKeyOf,
	galleryManifestKey,
	galleryObjectKeys,
} from "./images-keys";

describe("galleryObjectKeys", () => {
	test("one WebP per width and the original, under gallery/<set>/", () => {
		const keys = galleryObjectKeys("weare", "6198ffb0edf1", "PNG");
		expect(keys.widths).toEqual({
			480: "gallery/weare/480/6198ffb0edf1.webp",
			960: "gallery/weare/960/6198ffb0edf1.webp",
			1600: "gallery/weare/1600/6198ffb0edf1.webp",
		});
		expect(keys.original).toBe("gallery/weare/orig/6198ffb0edf1.png");
		expect(keys.all).toHaveLength(GALLERY_WIDTHS.length + 1);
		expect(keys.all.every((key) => key.startsWith("gallery/weare/"))).toBe(
			true
		);
	});

	test("refuses keys and types that could leave the folder", () => {
		expect(() => galleryObjectKeys("weare", "../../x", "jpg")).toThrow();
		expect(() => galleryObjectKeys("weare", "6198FFB0EDF1", "jpg")).toThrow();
		expect(() => galleryObjectKeys("history", "6198ffb0edf1", "svg")).toThrow();
		expect(() => galleryObjectKeys("history", "6198ffb0edf1", "")).toThrow();
	});

	test("the manifest sits next to the pictures", () => {
		expect(galleryManifestKey("history")).toBe("gallery/history/manifest.json");
	});
});

describe("galleryKeyOf", () => {
	test("the first 12 hex digits of the MD5 of the bytes", () => {
		// md5("hello") = 5d41402abc4b2a76b9719d911017c592
		expect(galleryKeyOf(new TextEncoder().encode("hello"))).toBe(
			"5d41402abc4b"
		);
		expect(galleryKeyOf(new TextEncoder().encode("hello").buffer)).toBe(
			"5d41402abc4b"
		);
	});
});

describe("galleryExtOf", () => {
	test("lower case, without the dot; null for other types", () => {
		expect(galleryExtOf(".JPEG")).toBe("jpeg");
		expect(galleryExtOf("gif")).toBe("gif");
		expect(galleryExtOf("exe")).toBeNull();
	});
});
