// The image cards: each kind renders a real PNG of the expected size from
// fixture data, avatars come only from Steam and Titan, and cards are cached
// briefly.
//
// CARD_SAMPLES_DIR=<dir> bun test test/cards.test.ts also writes every sample
// card there as a PNG, to look at.
import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Image } from "bun";
import satori from "satori";

import { loadFonts } from "../src/cards/fonts";
import { CARD_WIDTH, type CardSpec, SCALE } from "../src/cards/frame";
import type { Figure } from "../src/cards/parts";
import { RANK_CARD_HEIGHT } from "../src/cards/rank-card";
import { cardKind } from "../src/cards/registry";
import {
	createCardRenderer,
	isSteamAvatar,
	pictureUrl,
} from "../src/cards/render";
import { createCommands } from "../src/commands";
import { type Interaction, interactionSchema } from "../src/interaction";
import { num } from "../src/text";
import { SAMPLE_SPECS, SITE_HOST, TINY_PNG } from "./card-fixtures";
import { command, fakeBackend, ID } from "./fixtures";
import { AVATAR_URL, fixturePlayer } from "./player-fixtures";

const SVG_TEXT_RE = /<text x="([\d.]+)"[^>]*>([^<]*)<\/text>/g;
const PNG_NAME_RE = /^[a-z-]+\.png$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from the PNG's IHDR chunk. */
function pngSize(png: Uint8Array) {
	expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
	expect(Buffer.from(png.subarray(12, 16)).toString("ascii")).toBe("IHDR");
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	return { height: view.getUint32(20), width: view.getUint32(16) };
}

function avatarFetch() {
	const urls: string[] = [];
	const fetchImpl = ((url: string) => {
		urls.push(String(url));
		return Promise.resolve(
			new Response(TINY_PNG, { headers: { "Content-Type": "image/png" } })
		);
	}) as unknown as typeof fetch;
	return { fetchImpl, urls };
}

const expectedHeight = (spec: CardSpec) => SCALE * cardKind(spec).height(spec);

describe("rendering", () => {
	const { fetchImpl } = avatarFetch();
	const renderer = createCardRenderer({ fetch: fetchImpl });
	const samples = process.env.CARD_SAMPLES_DIR;
	if (samples) {
		mkdirSync(samples, { recursive: true });
	}

	for (const [name, spec] of Object.entries(SAMPLE_SPECS)) {
		test(`${name}: a PNG of ${CARD_WIDTH * SCALE} x ${expectedHeight(spec)}`, async () => {
			const card = await renderer.render(spec);
			expect(pngSize(card.png)).toEqual({
				height: expectedHeight(spec),
				width: CARD_WIDTH * SCALE,
			});
			expect(card.width).toBe(CARD_WIDTH * SCALE);
			expect(card.height).toBe(expectedHeight(spec));
			expect(card.filename).toMatch(PNG_NAME_RE);
			expect(card.description.length).toBeGreaterThan(10);
			// A card is a few tens of KB: well under Discord's upload limit.
			expect(card.png.length).toBeLessThan(1024 * 1024);
			if (samples) {
				writeFileSync(join(samples, `${name}.png`), card.png);
			}
		}, 20_000);
	}

	test("the same card asked again within a minute is not drawn again", async () => {
		let now = 0;
		const r = createCardRenderer({
			fetch: avatarFetch().fetchImpl,
			now: () => now,
		});
		const spec = SAMPLE_SPECS["leaderboard-short"] as CardSpec;
		const [a, b] = await Promise.all([r.render(spec), r.render(spec)]);
		expect(b).toBe(a);
		expect(await r.render(structuredClone(spec))).toBe(a);
		now = 61_000;
		expect(await r.render(spec)).not.toBe(a);
	}, 20_000);
});

/** The words a card really shows, each with its place from the left. */
async function drawnText(spec: CardSpec) {
	const kind = cardKind(spec);
	const node = kind.build(spec, { flag: () => null, image: () => null });
	const svg = await satori(node as Parameters<typeof satori>[0], {
		embedFont: false,
		fonts: await loadFonts([]),
		height: kind.height(spec),
		width: CARD_WIDTH,
	});
	return [...svg.matchAll(SVG_TEXT_RE)].map((m) => ({
		text: m[2] ?? "",
		x: Number(m[1]),
	}));
}

/** The card with `value` as every amount in its boxes or its XP column. */
function withAmount(spec: CardSpec, value: number): CardSpec {
	if (spec.kind === "rank") {
		return { ...spec, player: { ...spec.player, score: value } };
	}
	if (spec.kind === "leaderboard") {
		return { ...spec, rows: spec.rows.map((r) => ({ ...r, score: value })) };
	}
	const long = (t: Figure) => (t.currency ? { ...t, value: num(value) } : t);
	return {
		...spec,
		blocks: spec.blocks.map((b) =>
			b.type === "tiles" ? { ...b, items: b.items.map(long) } : b
		),
	};
}

/** How many amounts `withAmount` puts on the card. */
function amounts(spec: CardSpec): number {
	if (spec.kind === "rank") {
		return 1;
	}
	if (spec.kind === "leaderboard") {
		return spec.board === "dodgeball" ? 0 : spec.rows.length;
	}
	return spec.blocks
		.flatMap((b) => (b.type === "tiles" ? b.items : []))
		.filter((t) => t.currency).length;
}

describe("long numbers (#2040)", () => {
	for (const [name, sample] of Object.entries(SAMPLE_SPECS)) {
		const count = amounts(sample);
		if (count === 0) {
			continue;
		}
		test(`${name}: nine digits show whole`, async () => {
			// The second is about the widest number of nine digits.
			for (const value of [999_999_999, 900_000_000]) {
				// biome-ignore lint/performance/noAwaitInLoops: one after the other on purpose
				const words = await drawnText(withAmount(sample, value));
				const text = words.map((w) => w.text).join("");
				expect(text.split(num(value)).length - 1).toBe(count);
			}
		}, 20_000);
	}

	test("/rank: the other four boxes keep one width", async () => {
		const words = await drawnText(SAMPLE_SPECS["rank-long-xp"] as CardSpec);
		const left = (label: string) =>
			words.find((w) => w.text.toLowerCase() === label)?.x ?? Number.NaN;
		const level = left("xp") - left("level");
		const kills = left("deaths") - left("kills");
		const deaths = left("kdr") - left("deaths");
		// Places are whole pixels.
		expect(Math.abs(level - kills)).toBeLessThanOrEqual(1);
		expect(Math.abs(deaths - kills)).toBeLessThanOrEqual(1);
		expect(left("kills") - left("xp")).toBeGreaterThan(kills);
	}, 20_000);
});

describe("avatars", () => {
	test("only https Steam avatar URLs are fetched", () => {
		expect(isSteamAvatar(AVATAR_URL)).toBe(true);
		expect(
			isSteamAvatar("https://avatars.akamai.steamstatic.com/a_full.jpg")
		).toBe(true);
		for (const url of [
			null,
			"",
			"http://avatars.steamstatic.com/a.jpg",
			"https://avatars.steamstatic.com.evil.example/a.jpg",
			"https://evil.example/?u=avatars.steamstatic.com",
			"https://user@avatars.steamstatic.com/a.jpg",
			"https://avatars.steamstatic.com:8443/a.jpg",
			"https://169.254.169.254/latest",
		]) {
			expect(isSteamAvatar(url)).toBe(false);
		}
	});

	test("item pictures come from the website only, by their own path", () => {
		const site = "https://titan.example";
		const path = "/assets/images/items/fixture_box.png";
		expect(pictureUrl(path, site)).toBe(`${site}${path}`);
		expect(pictureUrl(path)).toBeNull();
		for (const webp of [
			"/art/items/juggernaut-disc.webp",
			"/wardrobe/a.webp?v=2",
		]) {
			expect(pictureUrl(webp, site)).toBe(`${site}${webp}`);
		}
		const portrait = `${site}/api/core/avatar/class/scout/red.png`;
		expect(pictureUrl(portrait, site)).toBe(portrait);
		expect(pictureUrl(portrait)).toBeNull();
		expect(pictureUrl(AVATAR_URL)).toBe(AVATAR_URL);
		for (const url of [
			"//evil.example/a.png",
			"/assets/../api/me.png",
			"/api/me",
			"/art/../api/me.webp",
			"/art/items/a.webp?next=1",
			`${site}/api/me`,
			`${site}.evil.example/api/core/avatar/class/scout/red.png`,
			"https://evil.example/assets/a.png",
			"/assets/a.svg",
			"/assets/a.png?next=//evil.example",
		]) {
			expect(pictureUrl(url, site)).toBeNull();
		}
	});

	test("a Titan 3D avatar is drawn with its backdrop, never the bare cut", async () => {
		const media = "https://media.titan.tf";
		const upload = "0123456789abcdef0123456789abcdef";
		const avatar = `${media}/looks/${upload}/red-theme-midnight.webp`;
		for (const url of [
			`${media}/uploads/${upload}.webp`,
			`${media}/looks/${upload}/../a.webp`,
			`${media}/looks/${upload}/red-wall.${upload}.webp`,
			`${media}.evil.example/looks/${upload}/red-wall.webp`,
			`http://media.titan.tf/looks/${upload}/red-wall.webp`,
		]) {
			expect(pictureUrl(url)).toBeNull();
		}
		// One that moves on the site names its film too; the card has the still.
		const moving = `${media}/looks/${upload}/red-wall.${upload}-48-41.webp`;
		expect(pictureUrl(moving)).toBe(moving);
		const webp = Buffer.from(await new Image(TINY_PNG).webp().bytes());
		const urls: string[] = [];
		const answer = (body: Buffer | string, type: string) =>
			createCardRenderer({
				fetch: ((url: string) => {
					urls.push(url);
					return Promise.resolve(
						new Response(body, { headers: { "Content-Type": type } })
					);
				}) as unknown as typeof fetch,
			}).render({
				kind: "rank",
				player: fixturePlayer({ avatar }),
				site: SITE_HOST,
			});
		const drawn = await answer(webp, "image/webp");
		const initial = await answer("not a picture", "text/html");
		expect(urls).toEqual([avatar, avatar]);
		expect(Buffer.from(drawn.png).equals(Buffer.from(initial.png))).toBe(false);
	}, 20_000);

	test("another host is never fetched; the card shows the initial instead", async () => {
		const { fetchImpl, urls } = avatarFetch();
		const r = createCardRenderer({ fetch: fetchImpl });
		const card = await r.render({
			kind: "rank",
			player: fixturePlayer({ avatar: "https://evil.example/a.png" }),
			site: SITE_HOST,
		});
		expect(urls).toEqual([]);
		expect(pngSize(card.png).width).toBe(CARD_WIDTH * SCALE);
	}, 20_000);

	test("an avatar that fails or is not an image still gives a card", async () => {
		const answers = [
			new Response("<html>", { headers: { "Content-Type": "text/html" } }),
			new Response("no", { status: 404 }),
		];
		const urls: string[] = [];
		const r = createCardRenderer({
			fetch: ((url: string) => {
				urls.push(url);
				const next = answers.shift();
				return next ? Promise.resolve(next) : Promise.reject(new Error("down"));
			}) as unknown as typeof fetch,
		});
		for (const n of [1, 2, 3]) {
			const avatar = `https://avatars.steamstatic.com/${n}_full.jpg`;
			// biome-ignore lint/performance/noAwaitInLoops: one after the other on purpose
			const card = await r.render({
				kind: "rank",
				player: fixturePlayer({ avatar }),
				site: SITE_HOST,
			});
			expect(pngSize(card.png).height).toBe(SCALE * RANK_CARD_HEIGHT);
		}
		expect(urls).toHaveLength(3);
	}, 30_000);

	test("an avatar that did not arrive is asked for again a minute later", async () => {
		const answers = [
			() => Promise.reject(new Error("timed out")),
			() => Promise.resolve(new Response("busy", { status: 503 })),
		];
		let asked = 0;
		let time = 0;
		const r = createCardRenderer({
			fetch: (() => {
				asked += 1;
				return (
					answers.shift()?.() ??
					Promise.resolve(
						new Response(TINY_PNG, { headers: { "Content-Type": "image/png" } })
					)
				);
			}) as unknown as typeof fetch,
			now: () => time,
		});
		const seen: number[] = [];
		// The last one is drawn with the picture kept from the one before.
		for (const at of [0, 30_000, 61_000, 122_000, 183_000]) {
			time = at;
			// biome-ignore lint/performance/noAwaitInLoops: one after the other on purpose
			await r.render({
				kind: "rank",
				player: fixturePlayer({ avatar: AVATAR_URL, score: at }),
				site: SITE_HOST,
			});
			seen.push(asked);
		}
		expect(seen).toEqual([1, 1, 2, 3, 3]);
	}, 30_000);
});

describe("what the commands put on a card", () => {
	const handle = createCommands({
		backend: fakeBackend().backend,
		color: 0x4b_de_ff,
		siteName: "Hype",
		siteUrl: `https://${SITE_HOST}`,
	});
	const run = (payload: unknown) =>
		handle(interactionSchema.parse(payload) as Interaction);

	test("/rank: the player as the backend sent it, and the site host", async () => {
		const res = await run(command("rank", ID.alpha));
		expect(res.card).toMatchObject({ kind: "rank", site: SITE_HOST });
		expect(res.card?.kind === "rank" && res.card.player.name).toBe("Alpha");
		// The embed stays as the fallback.
		expect(res.data?.embeds).toHaveLength(1);
	});

	test("/leaderboard: the board's rows", async () => {
		const res = await run(
			command("leaderboard", ID.nobody, [
				{ name: "board", type: 3, value: "countries" },
			])
		);
		expect(res.card).toMatchObject({ board: "countries", kind: "leaderboard" });
		expect(res.card?.kind === "leaderboard" && res.card.rows).toHaveLength(1);
	});

	test("an empty board, a notice or a text reply has no card", async () => {
		const empty = createCommands({
			backend: {
				...fakeBackend().backend,
				leaderboard: () => Promise.resolve([]),
			},
			color: 0,
			siteName: "Hype",
			siteUrl: `https://${SITE_HOST}`,
		});
		const board = await empty(
			interactionSchema.parse(command("leaderboard", ID.nobody))
		);
		expect(board.card).toBeUndefined();
		expect(board.data?.embeds).toEqual([
			expect.objectContaining({ description: "No players yet." }),
		]);
		for (const name of ["link", "sharing", "unlink"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential by design
			expect((await run(command(name, ID.alpha))).card).toBeUndefined();
		}
		expect((await run(command("rank", ID.nobody))).card).toBeUndefined();
	});
});
