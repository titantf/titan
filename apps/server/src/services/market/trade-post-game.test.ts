// Game API: `GET /api/game/v1/players/:steamId64/trade-post`, the read behind
// the in-game `!wts` line. Server token only, read only, short phrases.
//   bun test apps/server/src/services/market/trade-post-game.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	TradePostModel,
} from "@hype/db";
import { TradePostBroadcastResponse } from "@hype/game-contract";

import type { App } from "../../app";
import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createSimServer } from "../game/testing/sim";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import { createPost } from "./trade-post-write";

const PLAYER = "76561198000000401";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["TradePost", "InventoryItem", "StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	invalidateStoreCatalog();
});

describe("GET /players/:steamId64/trade-post", () => {
	test("null without an open post; the phrases of the top post with one; nothing changes", async () => {
		const sim = await createSimServer(app);
		sim.connect(PLAYER, "Seller");
		await sim.flush();
		const path = `/players/${PLAYER}/trade-post`;
		const none = await sim.request("GET", path);
		expect(none.status).toBe(200);
		expect(await none.json()).toEqual({ post: null });

		const profile = await ProfileModel.findOne({ steamId: PLAYER }).lean();
		if (!profile) {
			throw new Error("the sim did not create the player's profile");
		}
		const hat = await StoreItemModel.create({
			name: "Team Captain",
			price: 1000,
			quality: "Unusual",
		});
		const row = await InventoryItemModel.create({
			itemId: hat._id,
			steamId: PLAYER,
			userId: profile.userId,
		});
		const post = await createPost(
			{ name: "Seller", steamId: PLAYER, userId: profile.userId },
			{
				allowOffers: true,
				hasCredits: 0,
				hasGems: 0,
				hasItems: [String(row._id)],
				notes: "",
				wants: [{ amount: 2, kind: "gems" }, { kind: "offers" }],
			}
		);
		const before = await TradePostModel.findById(post.id).lean();
		const res = await sim.request("GET", path);
		expect(res.status).toBe(200);
		const body = TradePostBroadcastResponse.parse(await res.json());
		expect(body.post).toMatchObject({
			code: post.code,
			id: post.id,
			selling: "Unusual Team Captain",
			wants: "2 gems, offers",
		});
		expect(body.post?.link.endsWith(`/market/posts/${post.code}`)).toBe(true);
		expect(body.post?.link.startsWith("http")).toBe(false);
		// A read: the post is exactly as it was (no bump, no counter).
		expect(await TradePostModel.findById(post.id).lean()).toEqual(before);
	});

	test("needs a game server token and a SteamID64", async () => {
		const sim = await createSimServer(app);
		const noToken = await app.request(
			`/api/game/v1/players/${PLAYER}/trade-post`
		);
		expect(noToken.status).toBe(401);
		const bad = await sim.request("GET", "/players/not-a-steamid/trade-post");
		expect(bad.status).toBe(400);
	});
});
