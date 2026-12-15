// Draws the birthday gift picture (hat-avatar.ts): the year's hat sitting on
// the player's Steam avatar, as one PNG. resvg (WebAssembly, as the Discord
// bot uses it) paints an SVG that holds the two pictures; no native image
// library, so the Alpine image needs nothing extra.
//
// The art is the site's own: public/email/hat-<year>.png (the hat alone,
// apps/web/scripts/email-art) and, for a player without a Steam picture or
// when Steam does not answer, the site's default avatar (the class
// silhouette public/avatars/class/sniper.svg on Team Spirit red, what the
// site draws for an empty name). The server image copies both
// (apps/server/Dockerfile).
//
// Pictures are kept in memory: a day for a real avatar, ten minutes for a
// fallback drawn because Steam failed (the next open tries Steam again).
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { BIRTHDAY_HAT_YEARS } from "@hype/contracts/flair-birthday";
import { initWasm, Resvg } from "@resvg/resvg-wasm";

import { DEFAULT_AVATAR_KEY, HAT_AVATAR_SIZE } from "./hat-avatar";

/** File pixels per shown pixel. */
const SCALE = 2;
const WIDTH = HAT_AVATAR_SIZE.width * SCALE;
const HEIGHT = HAT_AVATAR_SIZE.height * SCALE;
/** The avatar fills the width and sits on the bottom edge. */
const AVATAR = WIDTH;
const AVATAR_TOP = HEIGHT - AVATAR;
/** Same corner as the other pictures in the mail (16 at 72). */
const AVATAR_RADIUS = Math.round((AVATAR * 16) / 72);
/**
 * The hat (a 4:3 picture, brim on its bottom edge) is 70% of the avatar wide.
 * The middle of its brim sits a quarter of the way down the head, a little
 * right of centre, and the hat leans 12 degrees to the right around that
 * point, the way hats sit on TF2 heads. The tip stays inside the picture, so
 * the shown size stays HAT_AVATAR_SIZE.
 */
const HAT_WIDTH = Math.round(AVATAR * 0.7);
const HAT_HEIGHT = Math.round((HAT_WIDTH * 3) / 4);
/** The middle of the brim: the point the hat leans around. */
const BRIM_X = Math.round(AVATAR * 0.58);
const BRIM_Y = AVATAR_TOP + Math.round(AVATAR * 0.24);
const HAT_TILT_DEG = 12;
const HAT_LEFT = BRIM_X - HAT_WIDTH / 2;
const HAT_TOP = BRIM_Y - HAT_HEIGHT;

/** Where everything sits in the picture, in file pixels (tests read it). */
export const HAT_ON_AVATAR = {
	avatar: AVATAR,
	avatarTop: AVATAR_TOP,
	brimX: BRIM_X,
	brimY: BRIM_Y,
	hatHeight: HAT_HEIGHT,
	hatLeft: HAT_LEFT,
	hatTilt: HAT_TILT_DEG,
	hatTop: HAT_TOP,
	hatWidth: HAT_WIDTH,
	height: HEIGHT,
	width: WIDTH,
} as const;

/** The site's default avatar: sniper on Team Spirit red (class-avatar.ts, empty seed). */
const DEFAULT_LOOK = {
	base: "#b8383b",
	edge: "#8c2d2e",
	glow: "#cd706a",
	ink: "#3a1916",
	lit: "#5f2221",
	tfClass: "sniper",
} as const;

const STEAM_HOST = "https://avatars.steamstatic.com";
const FETCH_TIMEOUT_MS = 3000;
const MAX_AVATAR_BYTES = 512 * 1024;
const DAY_MS = 24 * 60 * 60_000;
const FALLBACK_TTL_MS = 10 * 60_000;
const CACHE_MAX = 256;

export interface HatAvatarPicture {
	/** False when the player's picture could not be had and the default was drawn. */
	readonly avatar: boolean;
	readonly png: Uint8Array;
}

export interface HatAvatarDeps {
	fetch?: typeof fetch;
	now?: () => number;
	/** Reads a file of apps/web/public (default: the copy next to the server). */
	readPublic?: (path: string) => Promise<Uint8Array>;
}

/* Art --------------------------------------------------------------------- */

/** apps/web/public, from the source tree (src/services/email) or the build (dist). */
function webPublicDir(): string {
	const here = dirname(fileURLToPath(import.meta.url));
	const candidates = [
		join(here, "..", "..", "..", "..", "web", "public"),
		join(here, "..", "..", "web", "public"),
	];
	return (
		candidates.find((dir) => existsSync(join(dir, "email"))) ??
		(candidates[0] as string)
	);
}

const readPublicFile = async (path: string) =>
	new Uint8Array(await readFile(join(webPublicDir(), path)));

/* resvg ------------------------------------------------------------------- */

let wasm: Promise<void> | undefined;
function resvgReady(): Promise<void> {
	wasm ??= readFile(
		createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")
	).then((bytes) => initWasm(bytes));
	return wasm;
}

function toPng(svg: string): Uint8Array {
	const resvg = new Resvg(svg, {
		fitTo: { mode: "original" },
		font: { loadSystemFonts: false },
	});
	try {
		const image = resvg.render();
		try {
			return image.asPng();
		} finally {
			image.free();
		}
	} finally {
		resvg.free();
	}
}

/* Pictures ---------------------------------------------------------------- */

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

/** "image/png" or "image/jpeg" from the first bytes, or null. */
export function pictureType(bytes: Uint8Array): string | null {
	const starts = (magic: number[]) => magic.every((b, i) => bytes[i] === b);
	if (starts(PNG_MAGIC)) {
		return "image/png";
	}
	return starts(JPEG_MAGIC) ? "image/jpeg" : null;
}

const dataUrl = (type: string, bytes: Uint8Array) =>
	`data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

const SYMBOL = /<symbol[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/;

/** The default avatar as SVG: the class silhouette on its paint, filling the box. */
function defaultAvatarSvg(silhouette: string): string {
	const match = SYMBOL.exec(silhouette);
	const paths = (match?.[2] ?? "")
		.replaceAll("var(--lit,currentColor)", DEFAULT_LOOK.lit)
		.replaceAll("currentColor", DEFAULT_LOOK.ink);
	return `<defs><radialGradient id="paint" cx="50%" cy="36%" r="72%"><stop offset="0" stop-color="${DEFAULT_LOOK.glow}"/><stop offset="0.55" stop-color="${DEFAULT_LOOK.base}"/><stop offset="1" stop-color="${DEFAULT_LOOK.edge}"/></radialGradient></defs><rect x="0" y="${AVATAR_TOP}" width="${AVATAR}" height="${AVATAR}" fill="url(#paint)"/><svg x="0" y="${AVATAR_TOP}" width="${AVATAR}" height="${AVATAR}" viewBox="${match?.[1] ?? "0 0 300 300"}">${paths}</svg>`;
}

/** The whole picture: avatar (rounded) under the hat. */
export function hatAvatarSvg(avatar: string, hatPng: Uint8Array): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><clipPath id="round"><rect x="0" y="${AVATAR_TOP}" width="${AVATAR}" height="${AVATAR}" rx="${AVATAR_RADIUS}" ry="${AVATAR_RADIUS}"/></clipPath><g clip-path="url(#round)">${avatar}</g><image x="${HAT_LEFT}" y="${HAT_TOP}" width="${HAT_WIDTH}" height="${HAT_HEIGHT}" preserveAspectRatio="xMidYMax meet" transform="rotate(${HAT_TILT_DEG} ${BRIM_X} ${BRIM_Y})" xlink:href="${dataUrl("image/png", hatPng)}"/></svg>`;
}

const photoSvg = (type: string, bytes: Uint8Array) =>
	`<image x="0" y="${AVATAR_TOP}" width="${AVATAR}" height="${AVATAR}" preserveAspectRatio="xMidYMid slice" xlink:href="${dataUrl(type, bytes)}"/>`;

/** The player's Steam picture (`<hash>_full.jpg`), or null on any failure. */
async function steamPicture(
	hash: string,
	doFetch: typeof fetch
): Promise<{ bytes: Uint8Array; type: string } | null> {
	try {
		const res = await doFetch(`${STEAM_HOST}/${hash}_full.jpg`, {
			redirect: "error",
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!res.ok) {
			return null;
		}
		const length = Number(res.headers.get("content-length") ?? 0);
		if (length > MAX_AVATAR_BYTES) {
			return null;
		}
		const bytes = new Uint8Array(await res.arrayBuffer());
		const type = pictureType(bytes);
		return type && bytes.length <= MAX_AVATAR_BYTES ? { bytes, type } : null;
	} catch {
		return null;
	}
}

/* The service ------------------------------------------------------------- */

const HASH = /^[0-9a-f]{40}$/;

/** True for a year that has a birthday hat. */
export const hatYear = (year: number): boolean =>
	BIRTHDAY_HAT_YEARS.includes(year);

/** True for a picture name the route accepts: a Steam hash or "default". */
export const avatarKey = (key: string): boolean =>
	key === DEFAULT_AVATAR_KEY || HASH.test(key);

export function createHatAvatars(deps: HatAvatarDeps = {}) {
	const doFetch = deps.fetch ?? fetch;
	const now = deps.now ?? Date.now;
	const readPublic = deps.readPublic ?? readPublicFile;
	const cache = new Map<
		string,
		{ at: number; picture: HatAvatarPicture; ttl: number }
	>();
	const pending = new Map<string, Promise<HatAvatarPicture>>();
	let silhouette: Promise<string> | undefined;
	const hats = new Map<number, Promise<Uint8Array>>();

	const hatPng = (year: number) => {
		let hat = hats.get(year);
		if (!hat) {
			hat = readPublic(`email/hat-${year}.png`);
			hat.catch(() => hats.delete(year));
			hats.set(year, hat);
		}
		return hat;
	};
	const defaultAvatar = () => {
		silhouette ??= readPublic(`avatars/class/${DEFAULT_LOOK.tfClass}.svg`).then(
			(bytes) => new TextDecoder().decode(bytes)
		);
		silhouette.catch(() => {
			silhouette = undefined;
		});
		return silhouette;
	};

	async function draw(year: number, key: string): Promise<HatAvatarPicture> {
		const [hat, photo] = await Promise.all([
			hatPng(year),
			key === DEFAULT_AVATAR_KEY ? null : steamPicture(key, doFetch),
		]);
		await resvgReady();
		const avatar = photo
			? photoSvg(photo.type, photo.bytes)
			: defaultAvatarSvg(await defaultAvatar());
		return { avatar: photo !== null, png: toPng(hatAvatarSvg(avatar, hat)) };
	}

	return {
		/**
		 * The hat of `year` on the Steam picture `key` (or the default avatar).
		 * Rejects for a year without a hat or a bad key: the route checks both.
		 */
		picture(year: number, key: string): Promise<HatAvatarPicture> {
			if (!(hatYear(year) && avatarKey(key))) {
				return Promise.reject(new Error(`No hat picture for ${year}/${key}`));
			}
			const id = `${year}:${key}`;
			const hit = cache.get(id);
			if (hit && now() - hit.at < hit.ttl) {
				cache.delete(id);
				cache.set(id, hit);
				return Promise.resolve(hit.picture);
			}
			const running = pending.get(id);
			if (running) {
				return running;
			}
			const job = draw(year, key)
				.then((picture) => {
					const fallback = key !== DEFAULT_AVATAR_KEY && !picture.avatar;
					cache.delete(id);
					cache.set(id, {
						at: now(),
						picture,
						ttl: fallback ? FALLBACK_TTL_MS : DAY_MS,
					});
					while (cache.size > CACHE_MAX) {
						const oldest = cache.keys().next().value;
						if (oldest === undefined) {
							break;
						}
						cache.delete(oldest);
					}
					return picture;
				})
				.finally(() => pending.delete(id));
			pending.set(id, job);
			return job;
		},
	};
}

/** The process-wide service the route uses. */
export const hatAvatars = createHatAvatars();
