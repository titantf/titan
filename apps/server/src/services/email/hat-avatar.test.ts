/// <reference types="bun" />
// The birthday gift picture: the link the email uses (hat-avatar.ts) and the
// server-drawn PNG behind it (hat-avatar-render.ts): one picture, the right
// size, the default avatar when Steam fails, and the memory cache.
import { describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
	HAT_AVATAR_SIZE,
	hatAvatarPath,
	STEAM_DEFAULT_AVATAR_HASH,
	steamAvatarHash,
} from "./hat-avatar";
import { createHatAvatars, pictureType } from "./hat-avatar-render";

const HASH = "7d23c6bcb049740a882cdf4fe0968f1557030166";
const PUBLIC = join(import.meta.dir, "..", "..", "..", "..", "web", "public");
const readPublic = async (path: string) =>
	new Uint8Array(await readFile(join(PUBLIC, path)));

/** Width and height from a PNG's IHDR chunk. */
function pngSize(png: Uint8Array): { height: number; width: number } {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	return { height: view.getUint32(20), width: view.getUint32(16) };
}

/** A fetch double that counts calls and answers with `reply`. */
function fakeFetch(reply: () => Response) {
	const calls: { init?: RequestInit; url: string }[] = [];
	const fn = ((input: string | URL | Request, init?: RequestInit) => {
		calls.push({ init, url: String(input) });
		try {
			return Promise.resolve(reply());
		} catch (error) {
			return Promise.reject(error);
		}
	}) as typeof fetch;
	return { calls, fn };
}

describe("hat picture link", () => {
	test("takes the hash of any Steam avatar link", () => {
		for (const url of [
			`https://avatars.steamstatic.com/${HASH}_full.jpg`,
			`https://avatars.steamstatic.com/${HASH}_medium.jpg`,
			`https://avatars.fastly.steamstatic.com/${HASH}.jpg`,
			`https://avatars.akamai.steamstatic.com/${HASH.toUpperCase()}_full.jpg`,
			`https://steamcdn-a.akamaihd.net/steamcommunity/public/images/avatars/7d/${HASH}_full.jpg`,
		]) {
			expect(steamAvatarHash(url)).toBe(HASH);
		}
	});

	test("anything else, and Steam's own default, is the default avatar", () => {
		for (const url of [
			null,
			"",
			`http://avatars.steamstatic.com/${HASH}_full.jpg`,
			`https://evil.example/${HASH}_full.jpg`,
			`https://avatars.steamstatic.com.evil.example/${HASH}_full.jpg`,
			`https://avatars.steamstatic.com/${HASH}_full.jpg?x=1`,
			`https://avatars.steamstatic.com/${STEAM_DEFAULT_AVATAR_HASH}_full.jpg`,
		]) {
			expect(steamAvatarHash(url)).toBeNull();
		}
		expect(hatAvatarPath(2027, null)).toBe(
			"/api/core/email/hat/2027/default.png"
		);
		expect(
			hatAvatarPath(2027, `https://avatars.steamstatic.com/${HASH}_full.jpg`)
		).toBe(`/api/core/email/hat/2027/${HASH}.png`);
	});
});

describe("hat picture drawing", () => {
	const size = {
		height: HAT_AVATAR_SIZE.height * 2,
		width: HAT_AVATAR_SIZE.width * 2,
	};

	test("the default avatar with the hat is one PNG, never asks Steam", async () => {
		const steam = fakeFetch(() => new Response(null, { status: 500 }));
		const hats = createHatAvatars({ fetch: steam.fn, readPublic });
		const picture = await hats.picture(2027, "default");
		expect(pictureType(picture.png)).toBe("image/png");
		expect(pngSize(picture.png)).toEqual(size);
		expect(picture.avatar).toBe(false);
		expect(steam.calls).toHaveLength(0);
	});

	test("draws the Steam picture once, then serves it from memory", async () => {
		const photo = await readPublic("email/hat-2026.png");
		const steam = fakeFetch(
			() => new Response(photo, { headers: { "content-type": "image/png" } })
		);
		let clock = 1_000_000;
		const hats = createHatAvatars({
			fetch: steam.fn,
			now: () => clock,
			readPublic,
		});
		const [a, b] = await Promise.all([
			hats.picture(2027, HASH),
			hats.picture(2027, HASH),
		]);
		expect(a.avatar).toBe(true);
		expect(b).toBe(a);
		expect(pngSize(a.png)).toEqual(size);
		expect(steam.calls).toHaveLength(1);
		expect(steam.calls[0]?.url).toBe(
			`https://avatars.steamstatic.com/${HASH}_full.jpg`
		);
		expect(steam.calls[0]?.init?.redirect).toBe("error");
		clock += 23 * 60 * 60_000;
		await hats.picture(2027, HASH);
		expect(steam.calls).toHaveLength(1);
		clock += 2 * 60 * 60_000;
		await hats.picture(2027, HASH);
		expect(steam.calls).toHaveLength(2);
	});

	test("Steam failing or sending a non-picture gives the default, retried after 10 min", async () => {
		for (const reply of [
			() => new Response(null, { status: 404 }),
			() => new Response("<html>nope</html>"),
			() => new Response("x", { headers: { "content-length": "9999999" } }),
			() => {
				throw new Error("offline");
			},
		]) {
			const steam = fakeFetch(reply);
			let clock = 0;
			const hats = createHatAvatars({
				fetch: steam.fn,
				now: () => clock,
				readPublic,
			});
			// biome-ignore lint/performance/noAwaitInLoops: each case runs on its own clock, one after another
			const picture = await hats.picture(2028, HASH);
			expect(picture.avatar).toBe(false);
			expect(pictureType(picture.png)).toBe("image/png");
			clock += 9 * 60_000;
			await hats.picture(2028, HASH);
			expect(steam.calls).toHaveLength(1);
			clock += 2 * 60_000;
			await hats.picture(2028, HASH);
			expect(steam.calls).toHaveLength(2);
		}
	});

	test("refuses a year without a hat and a picture name that is not a hash", async () => {
		const hats = createHatAvatars({ readPublic });
		await expect(hats.picture(2025, "default")).rejects.toThrow();
		await expect(hats.picture(2027, "../../etc/passwd")).rejects.toThrow();
		await expect(hats.picture(2027, HASH.slice(1))).rejects.toThrow();
	});
});
