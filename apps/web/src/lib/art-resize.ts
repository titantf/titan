import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { MAIL_ART_SIZE } from "@hype/contracts/mail-art";
import sharp from "sharp";

import { ENV } from "@/env";
import {
	type ArtRequest,
	type ArtWidth,
	encodePath,
	isServedHere,
	isSiteArt,
	MEDIA_ORIGIN,
	originalUrl,
} from "@/lib/art-src";
import { resolveAssetPath } from "./asset-path";

// The /img resizer (app/img/[...path]/route.ts): legacy art from the asset
// folder (ASSETS_DIR) or the asset origin, the site's own pictures from
// apps/web/public and those of the Updates from the API, resized with sharp to
// WebP and kept in a small in-memory cache. Cloudflare caches the answers by
// their .webp extension, so each picture and width is made about once per edge.

/** Source types: legacy art is PNG, GIF and a few JPEG, the site's own also WebP. */
const TYPES: Readonly<Record<string, string>> = {
	".gif": "image/gif",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
};
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
/** Animated GIFs count every frame (sharp stacks them). */
const MAX_INPUT_PIXELS = 60_000_000;
const FETCH_TIMEOUT_MS = 8000;
const CACHE_BYTES = 16 * 1024 * 1024;
const FAIL_TTL_MS = 60_000;
const FAIL_MAX = 2000;
/** Resizes at once: the web container has 768 MB and the box no spare RAM. */
const MAX_JOBS = 1;
const TRAILING_SLASH = /\/$/;

sharp.cache(false);

const cache = new Map<string, Buffer>();
let cacheBytes = 0;
const inflight = new Map<string, Promise<Buffer | null>>();
const failed = new Map<string, number>();
let jobs = 0;
const queue: (() => void)[] = [];

function remember(key: string, out: Buffer) {
	if (out.byteLength > CACHE_BYTES / 8) {
		return;
	}
	cache.set(key, out);
	cacheBytes += out.byteLength;
	for (const [k, v] of cache) {
		if (cacheBytes <= CACHE_BYTES) {
			break;
		}
		cache.delete(k);
		cacheBytes -= v.byteLength;
	}
}

function fail(key: string) {
	if (failed.size >= FAIL_MAX) {
		failed.clear();
	}
	failed.set(key, Date.now() + FAIL_TTL_MS);
}

/** Runs `run` when one of the MAX_JOBS slots is free (a finished job hands its slot on). */
async function slot<T>(run: () => Promise<T>): Promise<T> {
	if (jobs < MAX_JOBS) {
		jobs += 1;
	} else {
		await new Promise<void>((go) => queue.push(go));
	}
	try {
		return await run();
	} finally {
		const next = queue.shift();
		if (next) {
			next();
		} else {
			jobs -= 1;
		}
	}
}

/** At most once a minute per picture (the failure cache), so logs stay short. */
function warn(message: string) {
	console.warn(`[img] ${message}. Sending the original.`);
}

const publicDir = () => join(process.cwd(), "public");

async function fromDisk(
	path: readonly string[],
	root = isSiteArt(path) ? publicDir() : path[0] === "images" && ENV.ASSETS_DIR
): Promise<Buffer | null> {
	const hit = root ? resolveAssetPath(root, path, TYPES) : null;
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

/** Where the original is fetched from when it is not on disk. */
function sourceUrl(path: readonly string[]): string {
	if (path[0] === "media") {
		return `${MEDIA_ORIGIN}/${encodePath(path.slice(1))}`;
	}
	if (isServedHere(path)) {
		return `${ENV.NEXT_PUBLIC_APP_URL}${originalUrl(path)}`;
	}
	// An image built without ASSET_ORIGIN has it as "", not undefined.
	const origin = (
		ENV.ASSET_ORIGIN || `${ENV.NEXT_PUBLIC_APP_URL}/assets`
	).replace(TRAILING_SLASH, "");
	return `${origin}/${encodePath(path)}`;
}

async function fromOrigin(path: readonly string[]): Promise<Buffer | null> {
	const url = sourceUrl(path);
	try {
		const res = await fetch(url, {
			cache: "no-store",
			redirect: "error",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		const length = Number(res.headers.get("content-length") ?? 0);
		const type = res.headers.get("content-type") ?? "";
		if (!(res.ok && type.startsWith("image/")) || length > MAX_SOURCE_BYTES) {
			await res.body?.cancel();
			warn(`${url} answered ${res.status} ${type}`);
			return null;
		}
		const bytes = Buffer.from(await res.arrayBuffer());
		return bytes.byteLength <= MAX_SOURCE_BYTES ? bytes : null;
	} catch (error) {
		warn(`${url}: ${String(error)}`);
		return null;
	}
}

async function encode(source: Buffer, width: ArtWidth, gif: boolean) {
	const picture = sharp(source, {
		animated: gif,
		limitInputPixels: MAX_INPUT_PIXELS,
	});
	if (!gif) {
		// One frame of a moving WebP would stand still: its original is sent.
		if (((await picture.metadata()).pages ?? 1) > 1) {
			throw new Error("it moves");
		}
		// A phone's photo can say "turn me" beside its pixels; the copy cannot.
		picture.rotate();
	}
	return await picture
		.resize({ width, withoutEnlargement: true })
		.webp({ effort: 4, quality: 80 })
		.toBuffer();
}

async function make({ path, width }: ArtRequest): Promise<Buffer | null> {
	const source = (await fromDisk(path)) ?? (await fromOrigin(path));
	if (!source) {
		return null;
	}
	const gif = path.at(-1)?.toLowerCase().endsWith(".gif") ?? false;
	try {
		return await slot(() => encode(source, width, gif));
	} catch (error) {
		warn(`${path.join("/")} does not resize: ${String(error)}`);
		return null;
	}
}

/** The picture kept under `key`, or made now; same requests share one job. */
function once(
	key: string,
	run: () => Promise<Buffer | null>
): Promise<Buffer | null> {
	const hit = cache.get(key);
	if (hit) {
		cache.delete(key);
		cache.set(key, hit);
		return Promise.resolve(hit);
	}
	if ((failed.get(key) ?? 0) > Date.now()) {
		return Promise.resolve(null);
	}
	const running = inflight.get(key);
	if (running) {
		return running;
	}
	const job = run()
		.then((out) => {
			if (out) {
				remember(key, out);
			} else {
				fail(key);
			}
			return out;
		})
		.finally(() => inflight.delete(key));
	inflight.set(key, job);
	return job;
}

/**
 * The WebP for `art`, or null when the source is missing or does not decode
 * (the caller then sends the original).
 */
export const resizedArt = (art: ArtRequest): Promise<Buffer | null> =>
	once(`${art.width}/${art.path.join("/")}`, () => make(art));

/** A moving picture stands still: an email shows its first frame. */
async function makeMailPicture(
	path: readonly string[]
): Promise<Buffer | null> {
	const source = await (path[0] === "media"
		? fromOrigin(path)
		: fromDisk(path, publicDir()));
	if (!source) {
		return null;
	}
	try {
		return await slot(() =>
			sharp(source, { limitInputPixels: MAX_INPUT_PIXELS })
				.resize({
					background: "#0000",
					fit: "contain",
					height: MAIL_ART_SIZE,
					width: MAIL_ART_SIZE,
				})
				.png({ compressionLevel: 9 })
				.toBuffer()
		);
	} catch (error) {
		console.warn(`[img] no email copy of ${path.join("/")}: ${String(error)}`);
		return null;
	}
}

/**
 * A picture as a square PNG for emails, or null: one of the site's own or an
 * upload (mailArtSource in packages/contracts/src/mail-art.ts says which).
 */
export const mailPicture = (path: readonly string[]): Promise<Buffer | null> =>
	once(`mail/${path.join("/")}`, () => makeMailPicture(path));
