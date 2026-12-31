// `POST /api/game/v1/outpost/ad` for the trade ads of the game servers (#1372).
//   bun test apps/server/src/services/game/outpost/ad.test.ts
import { describe, expect, test } from "bun:test";
import { byteLength } from "@hype/contracts/name-tags";
import {
	BlockModel,
	InventoryItemModel,
	ProfileModel,
	TradeBanModel,
	UserModel,
} from "@hype/db";
import { OutpostAdResponse } from "@hype/game-contract";

import { markNetworkGag, networkGagChange } from "../../chat/network-gags";
import { clearCache } from "../../stats/cache";
import { createSimServer, type SimServer } from "../testing/sim";
import { ADVERTISERS_KEY } from "./ad";
import {
	AWAY,
	BUYER,
	MINUTE_MS,
	outpostSite,
	profileOf,
	SELLER,
	serverWithPlayers,
	tf2Listing,
	titanPost,
} from "./testing/posts";

const site = outpostSite();

const givePlus = (steamId: string) =>
	ProfileModel.updateOne(
		{ steamId },
		{ $set: { plusUntil: new Date(Date.now() + 60 * MINUTE_MS) } }
	);

/** The next ad, with the traders as they were looked up last. */
async function adFromKept(sim: SimServer, body: Record<string, unknown> = {}) {
	const res = await sim.request("POST", "/outpost/ad", { room: 165, ...body });
	expect(res.status).toBe(200);
	return OutpostAdResponse.parse(await res.json()).ad;
}

/** The next ad, with the traders looked up now. */
function nextAd(sim: SimServer, body: Record<string, unknown> = {}) {
	clearCache(ADVERTISERS_KEY);
	return adFromKept(sim, body);
}

describe("POST /outpost/ad", () => {
	test("a trader who is on no server has their newest listing shown", async () => {
		const sim = await serverWithPlayers(site());
		expect(await nextAd(sim)).toBeNull();
		await tf2Listing(AWAY, 30);
		const newest = await tf2Listing(AWAY, 10);
		const ad = await nextAd(sim);
		expect(ad).toMatchObject({
			hideFrom: [],
			id: newest,
			plus: false,
			trader: { steamId: AWAY },
		});
		expect(ad?.styledName).toContain("Away");
		expect(ad?.styledName).toContain("\u0007");
	});

	test("Titan+ first; then another player; nobody due is no ad", async () => {
		const sim = await serverWithPlayers(site());
		await tf2Listing(AWAY, 1);
		await tf2Listing(BUYER, 2);
		await givePlus(BUYER);
		expect(await nextAd(sim)).toMatchObject({
			plus: true,
			trader: { steamId: BUYER },
		});
		const skip = [BUYER];
		expect(await nextAd(sim, { last: BUYER, skip })).toMatchObject({
			plus: false,
			trader: { steamId: AWAY },
		});
		expect(await nextAd(sim, { skip: [AWAY, BUYER] })).toBeNull();
	});

	test("never the same trader twice in a row while another has a listing", async () => {
		const sim = await serverWithPlayers(site());
		await tf2Listing(BUYER, 2);
		await givePlus(BUYER);
		expect(await nextAd(sim, { last: BUYER })).toMatchObject({
			trader: { steamId: BUYER },
		});
		await tf2Listing(AWAY, 1);
		expect(await nextAd(sim, { last: BUYER })).toMatchObject({
			trader: { steamId: AWAY },
		});
		// The other one still waits: the server waits too.
		expect(await nextAd(sim, { last: BUYER, skip: [AWAY] })).toBeNull();
	});

	test("not of a trader with the setting off, a gag, a ban or a trade ban", async () => {
		const sim = await serverWithPlayers(site());
		await tf2Listing(AWAY, 1);
		const { userId } = await profileOf(AWAY);
		const setting = (on: boolean) =>
			ProfileModel.updateOne(
				{ steamId: AWAY },
				{ $set: { "gameSettings.tradeAds": on } }
			);
		await setting(false);
		expect(await nextAd(sim)).toBeNull();
		await setting(true);
		expect(await nextAd(sim)).not.toBeNull();

		const gag = networkGagChange("gag");
		const ungag = networkGagChange("ungag");
		if (!(gag && ungag)) {
			throw new Error("a gag marks the player");
		}
		await markNetworkGag(AWAY, gag);
		expect(await nextAd(sim)).toBeNull();
		await markNetworkGag(AWAY, ungag);

		await UserModel.updateOne({ _id: userId }, { $set: { banned: true } });
		expect(await nextAd(sim)).toBeNull();
		await UserModel.updateOne({ _id: userId }, { $set: { banned: false } });
		expect(await nextAd(sim)).not.toBeNull();

		await TradeBanModel.create({
			createdAt: new Date(),
			issuedById: userId,
			reason: "Scam",
			steamId: AWAY,
			userId,
		});
		expect(await nextAd(sim)).toBeNull();
	});

	test("the traders are looked up now and then, the one shown every time (#5287)", async () => {
		const sim = await serverWithPlayers(site());
		await tf2Listing(AWAY, 1);
		const { userId } = await profileOf(AWAY);
		expect(await nextAd(sim)).toMatchObject({ trader: { steamId: AWAY } });
		// A listing since then waits for the next look.
		await tf2Listing(BUYER, 1);
		expect(await adFromKept(sim, { skip: [AWAY] })).toBeNull();
		expect(await nextAd(sim, { skip: [AWAY] })).toMatchObject({
			trader: { steamId: BUYER },
		});
		// A ban or the setting does not.
		const shown = () => adFromKept(sim, { skip: [BUYER] });
		expect(await shown()).not.toBeNull();
		const tradeAds = (on: boolean) =>
			ProfileModel.updateOne(
				{ steamId: AWAY },
				{ $set: { "gameSettings.tradeAds": on } }
			);
		await tradeAds(false);
		expect(await shown()).toBeNull();
		await tradeAds(true);
		expect(await shown()).not.toBeNull();
		await UserModel.updateOne({ _id: userId }, { $set: { banned: true } });
		expect(await shown()).toBeNull();
	});

	test("a sold out trader is passed over, and a block hides the ad from that player", async () => {
		const sim = await serverWithPlayers(site());
		const sold = await titanPost(SELLER, 1);
		await InventoryItemModel.deleteOne({ _id: sold.itemId });
		await givePlus(SELLER);
		await tf2Listing(AWAY, 10);
		const [away, buyer] = [await profileOf(AWAY), await profileOf(BUYER)];
		await BlockModel.create({
			blockedId: away.userId,
			blockerId: buyer.userId,
		});
		expect(await nextAd(sim)).toMatchObject({
			hideFrom: [BUYER],
			trader: { steamId: AWAY },
		});
	});

	test("the only player of a server does not get their own ad", async () => {
		const sim = await createSimServer(site());
		sim.connect(BUYER, "Buyer");
		await sim.flush();
		await tf2Listing(BUYER, 1);
		expect(await nextAd(sim)).toBeNull();
	});

	test("a long name loadout shortens the items, down to the shortest texts", async () => {
		const sim = await serverWithPlayers(site());
		await tf2Listing(AWAY, 1);
		const [wide, narrow] = [
			await nextAd(sim, { room: 252 }),
			await nextAd(sim, { room: 60 }),
		];
		const bytes = (ad: typeof wide) =>
			byteLength(`${ad?.styledName}${ad?.has}${ad?.wants}`);
		expect(bytes(wide)).toBeLessThanOrEqual(252);
		expect(bytes(narrow)).toBeLessThan(bytes(wide));
		expect(narrow?.styledName).toBe(wide?.styledName ?? "");
		expect(narrow?.has.length).toBeGreaterThan(0);
	});

	test("needs a game server token and a sensible question", async () => {
		const sim = await createSimServer(site());
		const open = await site().request("/api/game/v1/outpost/ad", {
			body: JSON.stringify({ room: 165 }),
			headers: {
				authorization: "Bearer nope",
				"content-type": "application/json",
			},
			method: "POST",
		});
		expect(open.status).toBe(401);
		const answers = await Promise.all(
			[{}, { room: 5 }, { room: 165, skip: ["1"] }].map((body) =>
				sim.request("POST", "/outpost/ad", body)
			)
		);
		expect(answers.map((res) => res.status)).toEqual([400, 400, 400]);
	});
});
