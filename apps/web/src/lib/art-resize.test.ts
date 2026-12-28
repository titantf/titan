import { afterEach, expect, spyOn, test } from "bun:test";
import sharp from "sharp";

import { mailPicture, resizedArt } from "@/lib/art-resize";

// Uploaded pictures through /img (#1459): a photo gets smaller, a moving one
// keeps moving (null: the caller sends the original).

const spies: { mockRestore: () => void }[] = [];
afterEach(() => {
	for (const spy of spies.splice(0)) {
		spy.mockRestore();
	}
});

/** The media host answers every request with `bytes`. */
function host(bytes: Buffer) {
	const answer = () =>
		Promise.resolve(
			new Response(new Uint8Array(bytes), {
				headers: { "content-type": "image/webp" },
			})
		);
	spies.push(
		spyOn(globalThis, "fetch").mockImplementation(
			answer as unknown as typeof fetch
		),
		spyOn(console, "warn").mockImplementation(() => undefined)
	);
}

const upload = (digit: string) => ({
	path: ["media", "uploads", `${digit.repeat(32)}.webp`],
	width: 1024 as const,
});

const plain = (color: string, height = 1435) =>
	sharp({ create: { background: color, channels: 3, height, width: 2554 } });

test("a wide upload becomes 1024 pixels wide", async () => {
	host(await plain("#336699").webp().toBuffer());
	const out = await resizedArt(upload("a"));
	const { height, width } = await sharp(out ?? undefined).metadata();
	expect({ height, width }).toEqual({ height: 575, width: 1024 });
});

test("a photo that says it lies on its side stands up", async () => {
	host(
		await plain("#336699").withMetadata({ orientation: 6 }).webp().toBuffer()
	);
	const out = await resizedArt(upload("b"));
	const { height, width } = await sharp(out ?? undefined).metadata();
	expect(width).toBe(1024);
	expect(height).toBeGreaterThan(1024);
});

test("a moving WebP is left alone", async () => {
	const frames = await Promise.all(
		["#ff0000", "#0000ff"].map((color) => plain(color, 40).png().toBuffer())
	);
	host(
		await sharp(frames, { join: { animated: true } })
			.webp({ delay: [100, 100] })
			.toBuffer()
	);
	expect(await resizedArt(upload("c"))).toBeNull();
});

test("an email gets a square PNG of a wide or moving picture", async () => {
	host(await plain("#336699").webp().toBuffer());
	const wide = await mailPicture(upload("d").path);
	const still = await sharp(wide ?? undefined).metadata();
	expect([still.format, still.width, still.height]).toEqual(["png", 96, 96]);
	const frames = await Promise.all(
		["#ff0000", "#0000ff"].map((color) => plain(color, 40).png().toBuffer())
	);
	host(
		await sharp(frames, { join: { animated: true } })
			.webp({ delay: [100, 100] })
			.toBuffer()
	);
	const moving = await mailPicture(upload("e").path);
	const first = await sharp(moving ?? undefined).metadata();
	expect([first.format, first.width, first.height]).toEqual(["png", 96, 96]);
});
