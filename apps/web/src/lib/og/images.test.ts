/// <reference types="bun" />

import { afterEach, describe, expect, mock, test } from "bun:test";
import sharp from "sharp";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { picture, pictureAddress } = await import("./images");

describe("pictureAddress", () => {
	test("gives a stored item path its address", () => {
		expect(pictureAddress("images/items/dust.png")).toBe(
			"/assets/images/items/dust.png"
		);
		expect(pictureAddress("art/items/crumpkin-patch.webp")).toBe(
			"/art/items/crumpkin-patch.webp"
		);
	});

	test("gives a site look the picture it is drawn with", () => {
		expect(pictureAddress("/site-look/theme-badlands")).toBe(
			"/themes/badlands/day.webp"
		);
	});

	test("leaves an address as it is", () => {
		for (const src of [
			"/assets/images/items/dust.png",
			"/art/items/crumpkin-patch.webp",
			"https://media.titan.tf/uploads/a.webp",
			"//elsewhere.example/a.png",
		]) {
			expect(pictureAddress(src)).toBe(src);
		}
	});
});

describe("the cover of an update", () => {
	const realFetch = globalThis.fetch;
	afterEach(() => {
		globalThis.fetch = realFetch;
	});
	const COVER = `/api/updates/media/${"a".repeat(64)}.png`;
	/** Answers every read with a white picture, and keeps the addresses. */
	const answer = async (width: number, height: number): Promise<string[]> => {
		const bytes = await sharp({
			create: { background: "#ffffff", channels: 3, height, width },
		})
			.png()
			.toBuffer();
		const asked: string[] = [];
		globalThis.fetch = ((url: string) => {
			asked.push(url);
			return Promise.resolve(
				new Response(new Uint8Array(bytes), {
					headers: { "content-type": "image/png" },
				})
			);
		}) as unknown as typeof fetch;
		return asked;
	};
	/** How solid the pixel at `x`, `y` is: 0 is see-through, 255 is not. */
	const solidAt = async (uri: string, x: number, y: number) => {
		const { data, info } = await sharp(
			Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64")
		)
			.ensureAlpha()
			.raw()
			.toBuffer({ resolveWithObject: true });
		return data[(y * info.width + x) * info.channels + 3];
	};

	test("is read from the API and drawn whole, with round corners", async () => {
		const asked = await answer(400, 200);
		const uri = await picture(COVER, {
			fit: "contain",
			format: "png",
			height: 200,
			round: 20,
			width: 200,
		});
		expect(asked).toEqual([`http://localhost${COVER}`]);
		// 200 x 100 in the middle: empty above it, its corner cut, its side kept.
		expect(await solidAt(uri ?? "", 100, 20)).toBe(0);
		expect(await solidAt(uri ?? "", 1, 51)).toBe(0);
		expect(await solidAt(uri ?? "", 1, 100)).toBe(255);
		expect(await solidAt(uri ?? "", 100, 100)).toBe(255);
	});

	test("no other address of the API is read", async () => {
		const asked = await answer(10, 10);
		const box = { fit: "cover", format: "png", height: 10, width: 10 } as const;
		const drawn = await Promise.all(
			[
				"/api/admin/users",
				"/api/updates/media/../../admin/a.png",
				`//elsewhere.example${COVER}`,
			].map((src) => picture(src, box))
		);
		expect(drawn).toEqual([null, null, null]);
		expect(asked).toEqual([]);
	});
});
