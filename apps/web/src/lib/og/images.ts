/**
 * Pictures for the share cards (avatars, item art, map pictures) as PNG or
 * JPEG data URIs at the size they are drawn. satori draws no WebP and would
 * fetch any URL itself; here every picture is read once, from the site's own
 * files or an allowed host, with a timeout and a size cap, and shrunk with
 * sharp. Any failure gives null and the card draws without the picture.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { itemImageUrl } from "@hype/contracts/items";
import sharp from "sharp";

import { ENV } from "@/env";
import { resolveAssetPath } from "@/lib/asset-path";

import { insideBox, tooSmall } from "./layout";
import { siteLookStill } from "./site-look-still";

const FETCH_TIMEOUT_MS = 4000;
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_INPUT_PIXELS = 4096 * 4096;
const TRAILING_SLASH = /\/+$/;
const ASSETS = "/assets/";
const QUERY_OR_HASH = /[?#]/;
/** A site path ("/art/...") or a full address, not a stored item path. */
const ADDRESS = /^(?:\/|https?:)/i;

/**
 * A picture our API keeps (the cover of an update or a news post). It is read
 * from the API: the public folder of the site has no such file.
 */
const API_PICTURE =
	/^\/api\/(?:social\/news|updates)\/media\/[\w-]+\.(?:gif|jpe?g|png|webp)$/;

/** Hosts a card may fetch from besides the site and its asset origin. */
const REMOTE_HOSTS = new Set([
	"avatars.steamstatic.com",
	"avatars.akamai.steamstatic.com",
	"avatars.cloudflare.steamstatic.com",
	"avatars.fastly.steamstatic.com",
	"cdn.discordapp.com",
	"media.titan.tf",
	// Where older blog, event and update banners live (lib/og/cover.ts).
	"i.imgur.com",
	"i.redd.it",
	"i.ytimg.com",
	"img.youtube.com",
	"images.steamusercontent.com",
	"steamuserimages-a.akamaihd.net",
	// Covers of songs on YouTube Music.
	"yt3.googleusercontent.com",
]);

const IMAGE_TYPES: Readonly<Record<string, string>> = {
	".gif": "image/gif",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".svg": "image/svg+xml",
	".webp": "image/webp",
};

export interface PictureBox {
	/**
	 * A panel backdrop: cover-fit, blurred about 42px, a little more
	 * saturated and darkened to 62%, so the panel takes the picture's colours.
	 */
	backdrop?: boolean;
	/** The edges fade out in an oval, for an effect cut off by its frame. */
	fade?: boolean;
	/** cover: fill the box and crop; contain: fit inside it, transparent. */
	fit: "contain" | "cover";
	/** jpeg for photos with no transparency (smaller), png otherwise. */
	format: "jpeg" | "png";
	height: number;
	/** Null when the picture would be enlarged more than this many times. */
	maxUpscale?: number;
	/** Round the corners of a picture that is fitted whole (contain) by this much. */
	round?: number;
	/** Cut the empty edge off first, so a small drawing fills its box. */
	trim?: boolean;
	width: number;
}

/** CSS blur(42px) of the mockups, run at a quarter of the size (same look, a fraction of the work). */
const BACKDROP_BLUR = 42;
const BACKDROP_SCALE = 4;
/** The blur runs on a box this much larger on every side, so its edges do not fade. */
const BACKDROP_BLEED = 60;

/** Blurred, saturated and darkened `bytes` at `box` (a panel backdrop). */
async function backdrop(bytes: Buffer, box: PictureBox): Promise<Buffer> {
	const bigW = box.width + 2 * BACKDROP_BLEED;
	const bigH = box.height + 2 * BACKDROP_BLEED;
	const small = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
		.resize({
			fit: "cover",
			height: Math.round(bigH / BACKDROP_SCALE),
			width: Math.round(bigW / BACKDROP_SCALE),
		})
		.flatten({ background: "#000000" })
		.blur(BACKDROP_BLUR / BACKDROP_SCALE)
		.modulate({ saturation: 1.25 })
		.linear(0.62, 0)
		.toBuffer();
	return sharp(small)
		.resize({ fit: "fill", height: bigH, kernel: "cubic", width: bigW })
		.extract({
			height: box.height,
			left: BACKDROP_BLEED,
			top: BACKDROP_BLEED,
			width: box.width,
		})
		.jpeg({ mozjpeg: true, quality: 80 })
		.toBuffer();
}

const hostOf = (url: string): string | null => {
	try {
		return new URL(url).host;
	} catch {
		return null;
	}
};

function assetOrigin(): string {
	// An image built without ASSET_ORIGIN has it as "", not undefined.
	return (ENV.ASSET_ORIGIN || `${ENV.NEXT_PUBLIC_APP_URL}/assets`).replace(
		TRAILING_SLASH,
		""
	);
}

/** True when a card may fetch `url`. */
export function allowedRemote(url: string): boolean {
	if (!url.startsWith("https://")) {
		return false;
	}
	const host = hostOf(url);
	return (
		host !== null &&
		(REMOTE_HOSTS.has(host) ||
			host === hostOf(ENV.NEXT_PUBLIC_APP_URL) ||
			host === hostOf(assetOrigin()))
	);
}

async function fromFile(root: string, path: string): Promise<Buffer | null> {
	const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
	const hit = resolveAssetPath(root, parts, IMAGE_TYPES);
	if (!hit) {
		return null;
	}
	try {
		const bytes = await readFile(hit.file);
		return bytes.byteLength <= MAX_SOURCE_BYTES ? bytes : null;
	} catch {
		return null;
	}
}

const fromUrl = (url: string): Promise<Buffer | null> =>
	allowedRemote(url) ? download(url) : Promise.resolve(null);

async function download(url: string): Promise<Buffer | null> {
	try {
		const res = await fetch(url, {
			next: { revalidate: 3600 },
			redirect: "error",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		const length = Number(res.headers.get("content-length") ?? 0);
		const type = res.headers.get("content-type") ?? "";
		if (!(res.ok && type.startsWith("image/")) || length > MAX_SOURCE_BYTES) {
			await res.body?.cancel();
			return null;
		}
		const bytes = Buffer.from(await res.arrayBuffer());
		return bytes.byteLength <= MAX_SOURCE_BYTES ? bytes : null;
	} catch {
		return null;
	}
}

/**
 * The address of a picture. Some reads (the item catalog, the Market) answer
 * an item's stored path, "images/items/dust.png" or "art/items/pass.webp",
 * which has no address of its own yet. A site look's picture is a name, not a
 * file: it gets the picture the look is drawn with, when it has one.
 */
export const pictureAddress = (src: string): string =>
	siteLookStill(src)?.src ?? (ADDRESS.test(src) ? src : itemImageUrl(src));

/** The bytes of `src`: a site path (/assets/..., /art/...) or an https URL. */
function source(src: string): Promise<Buffer | null> {
	const path = src.split(QUERY_OR_HASH)[0] ?? "";
	if (src.startsWith(ASSETS)) {
		return ENV.ASSETS_DIR
			? fromFile(ENV.ASSETS_DIR, path.slice(ASSETS.length))
			: fromUrl(`${assetOrigin()}/${path.slice(ASSETS.length)}`);
	}
	if (API_PICTURE.test(path)) {
		return download(`${ENV.SERVER_URL.replace(TRAILING_SLASH, "")}${path}`);
	}
	if (src.startsWith("/") && !src.startsWith("//")) {
		return fromFile(join(process.cwd(), "public"), path);
	}
	return fromUrl(src);
}

/** `src` shrunk to `box` as a data URI, or null when it cannot be read. */
export async function picture(
	src: string | null | undefined,
	box: PictureBox
): Promise<string | null> {
	const [one] = await pictures(src, [box]);
	return one ?? null;
}

/** `src` read once and shrunk to each of `boxes` (an avatar and its backdrop). */
export async function pictures(
	src: string | null | undefined,
	boxes: readonly PictureBox[]
): Promise<(string | null)[]> {
	const bytes = src ? await source(pictureAddress(src)) : null;
	if (!bytes) {
		return boxes.map(() => null);
	}
	return Promise.all(boxes.map((box) => shrink(bytes, box)));
}

/** An oval as large as `box` that fades at its edge, to cut a picture with. */
const oval = ({ height, width }: PictureBox): Buffer =>
	Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><radialGradient id="f"><stop offset="0.78" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><rect width="${width}" height="${height}" fill="url(#f)"/></svg>`
	);

/** The place a whole picture takes in `box`, with round corners, to cut it with. */
function rounded(width: number, height: number, box: PictureBox): Buffer {
	const at = insideBox(width, height, box);
	return Buffer.from(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"><rect x="${at.left}" y="${at.top}" width="${at.width}" height="${at.height}" rx="${box.round ?? 0}" fill="#fff"/></svg>`
	);
}

async function shrink(bytes: Buffer, box: PictureBox): Promise<string | null> {
	try {
		const masks = box.fade ? [oval(box)] : [];
		if (box.maxUpscale !== undefined || box.round) {
			const { height, width } = await sharp(bytes, {
				limitInputPixels: MAX_INPUT_PIXELS,
			}).metadata();
			if (tooSmall(width, height, box)) {
				return null;
			}
			if (box.round) {
				masks.push(rounded(width, height, box));
			}
		}
		if (box.backdrop) {
			const out = await backdrop(bytes, box);
			return `data:image/jpeg;base64,${out.toString("base64")}`;
		}
		const whole = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS });
		const resized = (box.trim ? whole.trim() : whole)
			.resize({
				background: { alpha: 0, b: 0, g: 0, r: 0 },
				fit: box.fit,
				height: box.height,
				width: box.width,
			})
			.composite(masks.map((input) => ({ blend: "dest-in", input })))
			.flatten(box.format === "jpeg" ? { background: "#111315" } : false);
		const out =
			box.format === "jpeg"
				? await resized.jpeg({ mozjpeg: true, quality: 82 }).toBuffer()
				: await resized.png({ compressionLevel: 9 }).toBuffer();
		return `data:image/${box.format};base64,${out.toString("base64")}`;
	} catch {
		return null;
	}
}
