// The image cards: each kind renders a real PNG of the expected size from
// fixture data, avatars come only from Steam, and cards are cached briefly.
//
// CARD_SAMPLES_DIR=<dir> bun test test/cards.test.ts also writes every sample
// card there as a PNG, to look at.
import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CardSpec } from "../src/cards/frame";
import { CARD_WIDTH, SCALE } from "../src/cards/frame";
import { leaderboardHeight } from "../src/cards/leaderboard-card";
import { RANK_CARD_HEIGHT } from "../src/cards/rank-card";
import { createCardRenderer, isSteamAvatar } from "../src/cards/render";
import type { Interaction } from "../src/commands";
import { createCommands, interactionSchema } from "../src/commands";
import {
	AVATAR_URL,
	fixturePlayer,
	SAMPLE_SPECS,
	SITE_HOST,
	TINY_PNG,
} from "./card-fixtures";
import { command, fakeBackend, ID } from "./fixtures";

const PNG_NAME_RE = /^[a-z-]+\.png$/u;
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

const expectedHeight = (spec: CardSpec) =>
	SCALE *
	(spec.kind === "rank"
		? RANK_CARD_HEIGHT
		: leaderboardHeight(spec.rows.length));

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
