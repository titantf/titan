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
import satori from "satori";

import { BOARD_TITLES } from "../definitions";
import { countryCode } from "../text";
import type { CardFont } from "./fonts";
import { loadFonts } from "./fonts";
import type { CardAssets, CardSpec } from "./frame";
import { CARD_WIDTH, SCALE } from "./frame";
import type { CardNode } from "./h";
import { leaderboardCard, leaderboardHeight } from "./leaderboard-card";
import { RANK_CARD_HEIGHT, rankCard } from "./rank-card";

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
}

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 32;
const AVATAR_TTL_MS = 10 * 60_000;
const AVATAR_MAX = 64;
const AVATAR_TIMEOUT_MS = 1500;
const AVATAR_MAX_BYTES = 512 * 1024;
/** Steam's avatar hosts: the only pictures the bot fetches. */
const AVATAR_HOST =
	/^(?:avatars\.(?:(?:akamai|cloudflare|fastly)\.)?steamstatic\.com|steamcdn-a\.akamaihd\.net)$/u;
const AVATAR_TYPES = new Set(["image/jpeg", "image/png"]);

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

function describe(spec: CardSpec): { description: string; filename: string } {
	if (spec.kind === "rank") {
		const p = spec.player;
		return {
			description: `Rank card: #${p.rank.overall} of ${p.rank.total}, level ${p.level}`,
			filename: "rank.png",
		};
	}
	return {
		description: `Leaderboard card: ${BOARD_TITLES[spec.board]}, top ${spec.rows.length}`,
		filename: `leaderboard-${spec.board}.png`,
	};
}

export function createCardRenderer(deps: RendererDeps = {}): CardRenderer {
	const now = deps.now ?? Date.now;
	const fetchImpl = deps.fetch ?? fetch;
	const flagsDir = deps.flagsDir ?? DEFAULT_FLAGS;
	const cards = boundedCache<RenderedCard>(CACHE_MAX, CACHE_TTL_MS, now);
	const avatars = boundedCache<string | null>(AVATAR_MAX, AVATAR_TTL_MS, now);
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

	/** The avatar as a data URI, or null: no picture beats a broken one. */
	async function loadAvatar(url: string | null): Promise<string | null> {
		if (!isSteamAvatar(url)) {
			return null;
		}
		const known = avatars.get(url);
		if (known !== undefined) {
			return known;
		}
		let value: string | null = null;
		try {
			const res = await fetchImpl(url, {
				redirect: "error",
				signal: AbortSignal.timeout(AVATAR_TIMEOUT_MS),
			});
			const type = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
			const declared = Number(res.headers.get("content-length") ?? "0");
			if (res.ok && AVATAR_TYPES.has(type) && declared <= AVATAR_MAX_BYTES) {
				const body = Buffer.from(await res.arrayBuffer());
				if (body.length > 0 && body.length <= AVATAR_MAX_BYTES) {
					value = `data:${type};base64,${body.toString("base64")}`;
				}
			} else {
				await res.body?.cancel();
			}
		} catch {
			value = null;
		}
		avatars.set(url, value);
		return value;
	}

	async function draw(spec: CardSpec): Promise<RenderedCard> {
		const codes =
			spec.kind === "rank"
				? [countryCode(spec.player.country?.code)]
				: spec.rows.map((r) => countryCode(r.countryCode));
		const [avatar] = await Promise.all([
			spec.kind === "rank" ? loadAvatar(spec.player.avatar) : null,
			loadFlags(codes),
		]);
		const assets: CardAssets = {
			avatar,
			flag: (code) => flags.get(code) ?? null,
		};
		const node: CardNode =
			spec.kind === "rank"
				? rankCard(spec, assets)
				: leaderboardCard(spec, assets);
		const height =
			spec.kind === "rank"
				? RANK_CARD_HEIGHT
				: leaderboardHeight(spec.rows.length);
		fonts ??= loadFonts(deps.fallbackFonts);
		const [loaded] = await Promise.all([fonts, resvgReady()]);
		// satori takes React elements; CardNode is the same shape without React.
		const svg = await satori(node as Parameters<typeof satori>[0], {
			fonts: loaded,
			height,
			width: CARD_WIDTH,
		});
		return { ...describe(spec), ...toPng(svg, CARD_WIDTH * SCALE) };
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
