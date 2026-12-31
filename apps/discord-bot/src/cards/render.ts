// Turns a CardSpec into a PNG: satori lays the card out as SVG (text as
// paths), resvg draws it at twice the size for sharp text on high density
// screens. Cards are kept for a minute, so the same /leaderboard asked again
// is not drawn again.
//
// resvg runs as WebAssembly with every object freed right after use: the
// native build (resvg-js) kept each frame's pixels alive under Bun and grew
// by about 10 MB a card. One card is drawn at a time (about 50 ms), which
// keeps the peak memory flat.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { Image } from "bun";
import satori from "satori";

import { countryCode } from "../text";
import { type CardFont, loadFonts } from "./fonts";
import { CARD_WIDTH, type CardSpec, SCALE } from "./frame";
import { cardKind } from "./registry";

export interface RenderedCard {
	/** Alt text for the attachment. */
	description: string;
	filename: string;
	/** PNG size in pixels. */
	height: number;
	png: Uint8Array;
	width: number;
}

export interface CardRenderer {
	render: (spec: CardSpec) => Promise<RenderedCard>;
}

export interface RendererDeps {
	/** Fallback font files; default: the system ones in the image. */
	fallbackFonts?: readonly string[];
	/** For player avatars. Default: global fetch. */
	fetch?: typeof fetch;
	/** Where the country flags are (apps/web/public/flags). */
	flagsDir?: URL;
	now?: () => number;
	/** Website origin, for item pictures ("/assets/..."). Default: none are drawn. */
	siteUrl?: string;
}

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 32;
const PICTURE_TTL_MS = 10 * 60_000;
const PICTURE_MAX = 64;
/** A picture that did not arrive is asked for again after this. */
const PICTURE_RETRY_MS = 60_000;
const PICTURE_TIMEOUT_MS = 1500;
const PICTURE_MAX_BYTES = 1024 * 1024;
/** Longest side a WebP is drawn at, in pixels: twice the largest avatar on a card. */
const PICTURE_SIZE = 256;
/** Steam's avatar hosts. Other pictures come only from the website. */
const AVATAR_HOST =
	/^(?:avatars\.(?:(?:akamai|cloudflare|fastly)\.)?steamstatic\.com|steamcdn-a\.akamaihd\.net)$/;
const WEBP = "image/webp";
const PICTURE_TYPES = new Set(["image/gif", "image/jpeg", "image/png", WEBP]);

const DEFAULT_FLAGS = new URL("../../../web/public/flags/", import.meta.url);

let wasm: Promise<void> | undefined;
/** Loads resvg's WebAssembly once per process. */
function resvgReady(): Promise<void> {
	wasm ??= readFile(
		createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")
	).then((bytes) => initWasm(bytes));
	return wasm;
}

/** Draws an SVG to PNG bytes, freeing resvg's memory at once. */
function toPng(svg: string, width: number) {
	const resvg = new Resvg(svg, {
		fitTo: { mode: "width", value: width },
		font: { loadSystemFonts: false },
	});
	try {
		const image = resvg.render();
		try {
			return { height: image.height, png: image.asPng(), width: image.width };
		} finally {
			image.free();
		}
	} finally {
		resvg.free();
	}
}

/** An answer that says nothing about the picture: its host is busy or broken. */
const isHostTrouble = (status: number) => status === 429 || status >= 500;

/** A small map that forgets the oldest entry when full. */
function boundedCache<T>(max: number, ttlMs: number, now: () => number) {
	const entries = new Map<string, { at: number; value: T }>();
	return {
		get(key: string): T | undefined {
			const hit = entries.get(key);
			if (!hit) {
				return;
			}
			if (now() - hit.at > ttlMs) {
				entries.delete(key);
				return;
			}
			return hit.value;
		},
		set(key: string, value: T) {
			entries.delete(key);
			entries.set(key, { at: now(), value });
			while (entries.size > max) {
				const oldest = entries.keys().next().value;
				if (oldest === undefined) {
					break;
				}
				entries.delete(oldest);
			}
		},
	};
}

/** True for an https URL on one of Steam's avatar hosts. */
export function isSteamAvatar(raw: string | null): raw is string {
	if (!raw) {
		return false;
	}
	try {
		const url = new URL(raw);
		return (
			url.protocol === "https:" &&
			url.port === "" &&
			url.username === "" &&
			AVATAR_HOST.test(url.hostname)
		);
	} catch {
		return false;
	}
}

/** Item and site pictures, as the website's own API names them. */
const SITE_PICTURE =
	/^\/(?:assets\/(?:[\w-]+\/)*[\w.%-]+\.(?:gif|jpe?g|png)|(?:art|wardrobe)\/(?:[\w-]+\/)*[\w-]+\.(?:gif|jpe?g|png|webp)(?:\?v=\d+)?)$/i;

/** A painted class portrait, for a player who wears one as their avatar. */
const CLASS_PORTRAIT = /^\/api\/core\/avatar\/class\/[a-z]+\/[a-z0-9-]+\.png$/;

/**
 * A Titan 3D avatar on the backdrop its player wears (#1833), as the server
 * keeps it (@hype/contracts/avatar-look). The see-through cut is not taken.
 */
const TITAN_AVATAR =
	/^https:\/\/media\.titan\.tf\/looks\/[0-9a-f]{32}\/[a-z0-9-]+(?:\.[0-9a-f]{32}-\d+-\d+)?\.webp$/;

/** True for a painted class portrait with the site's address in front. */
const isClassPortrait = (raw: string, siteUrl: string) =>
	raw.startsWith(siteUrl) && CLASS_PORTRAIT.test(raw.slice(siteUrl.length));

/** Where to fetch a picture from, or null when the bot may not fetch it. */
export function pictureUrl(raw: string, siteUrl?: string): string | null {
	if (isSteamAvatar(raw) || TITAN_AVATAR.test(raw)) {
		return raw;
	}
	if (!siteUrl) {
		return null;
	}
	if (SITE_PICTURE.test(raw)) {
		return `${siteUrl}${raw}`;
	}
	return isClassPortrait(raw, siteUrl) ? raw : null;
}

/** The picture as a data URI. Neither satori nor resvg reads WebP. */
async function dataUri(body: Buffer, type: string): Promise<string> {
	if (type !== WEBP) {
		return `data:${type};base64,${body.toString("base64")}`;
	}
	const png = await new Image(body)
		.resize(PICTURE_SIZE, PICTURE_SIZE, { fit: "inside" })
		.png()
		.bytes();
	return `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
}

export function createCardRenderer(deps: RendererDeps = {}): CardRenderer {
	const now = deps.now ?? Date.now;
	const fetchImpl = deps.fetch ?? fetch;
	const flagsDir = deps.flagsDir ?? DEFAULT_FLAGS;
	const cards = boundedCache<RenderedCard>(CACHE_MAX, CACHE_TTL_MS, now);
	const pictures = boundedCache<string | null>(
		PICTURE_MAX,
		PICTURE_TTL_MS,
		now
	);
	/** Pictures that did not arrive just now: a slow host does not hold every card. */
	const missing = boundedCache<true>(PICTURE_MAX, PICTURE_RETRY_MS, now);
	const flags = new Map<string, string | null>();
	let fonts: Promise<CardFont[]> | undefined;
	const pending = new Map<string, Promise<RenderedCard>>();
	let queue: Promise<unknown> = Promise.resolve();

	async function loadFlags(codes: (string | null)[]) {
		await Promise.all(
			codes.map(async (code) => {
				if (!code || flags.has(code)) {
					return;
				}
				try {
					const svg = await readFile(new URL(`${code}.svg`, flagsDir));
					flags.set(
						code,
						`data:image/svg+xml;base64,${svg.toString("base64")}`
					);
				} catch {
					flags.set(code, null);
				}
			})
		);
	}

	/** A picture as a data URI, or null: no picture beats a broken one. */
	async function loadImage(url: string): Promise<string | null> {
		const known = pictures.get(url);
		if (known !== undefined) {
			return known;
		}
		if (missing.get(url)) {
			return null;
		}
		let value: string | null = null;
		try {
			const res = await fetchImpl(url, {
				redirect: "error",
				signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS),
			});
			const type = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
			const declared = Number(res.headers.get("content-length") ?? "0");
			if (res.ok && PICTURE_TYPES.has(type) && declared <= PICTURE_MAX_BYTES) {
				const body = Buffer.from(await res.arrayBuffer());
				if (body.length > 0 && body.length <= PICTURE_MAX_BYTES) {
					value = await dataUri(body, type);
				}
			} else {
				await res.body?.cancel();
				if (isHostTrouble(res.status)) {
					missing.set(url, true);
					return null;
				}
			}
		} catch {
			missing.set(url, true);
			return null;
		}
		pictures.set(url, value);
		return value;
	}

	/** The pictures of one card by the address the card knows them by. */
	async function loadImages(urls: (string | null | undefined)[]) {
		const loaded = new Map<string, string | null>();
		await Promise.all(
			[...new Set(urls)].map(async (url) => {
				const from = url ? pictureUrl(url, deps.siteUrl) : null;
				if (url && from) {
					loaded.set(url, await loadImage(from));
				}
			})
		);
		return loaded;
	}

	async function draw(spec: CardSpec): Promise<RenderedCard> {
		const kind = cardKind(spec);
		const [images] = await Promise.all([
			loadImages(kind.images(spec)),
			loadFlags(kind.flags(spec).map(countryCode)),
		]);
		const node = kind.build(spec, {
			flag: (code) => flags.get(code) ?? null,
			image: (url) => (url ? (images.get(url) ?? null) : null),
		});
		const height = kind.height(spec);
		fonts ??= loadFonts(deps.fallbackFonts);
		const [loaded] = await Promise.all([fonts, resvgReady()]);
		// satori takes React elements; CardNode is the same shape without React.
		const svg = await satori(node as Parameters<typeof satori>[0], {
			fonts: loaded,
			height,
			width: CARD_WIDTH,
		});
		return {
			description: kind.describe(spec),
			filename: kind.filename(spec),
			...toPng(svg, CARD_WIDTH * SCALE),
		};
	}

	/** One card at a time, in order; a failed card does not stop the next. */
	function enqueue(spec: CardSpec): Promise<RenderedCard> {
		const job = queue.then(() => draw(spec));
		queue = job.catch(() => undefined);
		return job;
	}

	return {
		async render(spec) {
			const key = JSON.stringify(spec);
			const hit = cards.get(key);
			if (hit) {
				return hit;
			}
			// The same card asked twice at once is drawn once.
			let job = pending.get(key);
			if (!job) {
				job = enqueue(spec).finally(() => pending.delete(key));
				pending.set(key, job);
			}
			const card = await job;
			cards.set(key, card);
			return card;
		},
	};
}
