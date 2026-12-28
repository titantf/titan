// A permanent ban takes the player's TF2 listings off the Outpost (#3962), a
// timed one does not, and the job closes the ones left from earlier bans.
//   bun test apps/server/src/services/market/ban-tf2-posts.test.ts
import { describe, expect, test } from "bun:test";
import {
	BanModel,
	mongoose,
	ServerLogModel,
	Tf2ListingModel,
	UserModel,
} from "@hype/db";

import { banFromWebsite } from "../admin/bans";
import { closePostsOfBanned } from "../tf2/trading/moderation/ban-posts";
import { scattergun } from "../tf2/trading/testing/board";
import type { Actor } from "./common";
import { makeTrader, setupMarketDatabase } from "./market.fixtures";

setupMarketDatabase();

const HOUR = 3_600_000;
const staff = {
	id: new mongoose.Types.ObjectId(),
	name: "Staff",
	steamId: "76561198000000999",
};

const ban = (who: Actor, days?: number) =>
	banFromWebsite(staff, {
		expiresInDays: days,
		reason: "Scamming",
		target: { id: who.userId, label: who.name, steamId: who.steamId },
	});

/** A trader who signed in: the job reads the ban on the account too. */
async function makeMember(name: string): Promise<Actor> {
	const trader = await makeTrader(name);
	await UserModel.create({
		_id: trader.userId,
		email: `${trader.steamId}@steam.invalid`,
		name,
		steamId: trader.steamId,
	});
	return trader;
}

/** A TF2 listing as the board stores it. */
async function listingOf(owner: Actor): Promise<string> {
	const doc = await Tf2ListingModel.create({
		bumpedAt: new Date(),
		haves: [scattergun("1")],
		ownerId: owner.userId,
		ownerSteamId: owner.steamId ?? "",
		tradeOfferUrl: "https://steamcommunity.com/tradeoffer/new/",
		wants: [{ kind: "offers", text: "offers" }],
	});
	return String(doc._id);
}

const statusOf = async (id: string) =>
	(await Tf2ListingModel.findById(id).lean())?.status;

describe("TF2 listings of a banned player", () => {
	test("a permanent ban closes them and nobody else's", async () => {
		const alice = await makeTrader("alice");
		const bob = await makeTrader("bob");
		const [first, second, other] = [
			await listingOf(alice),
			await listingOf(alice),
			await listingOf(bob),
		];
		await ban(alice);
		expect(await statusOf(first)).toBe("closed");
		expect(await statusOf(second)).toBe("closed");
		expect(await statusOf(other)).toBe("open");
		const closed = await Tf2ListingModel.findById(first).lean();
		expect(closed?.closedAt).toBeInstanceOf(Date);
		expect(closed?.closedReason).toBeUndefined();
		const [log] = await ServerLogModel.find({}).lean();
		expect(log?.message).toContain("[closed: 2 trade posts]");
	});

	test("a timed ban leaves them up", async () => {
		const alice = await makeMember("alice");
		const listing = await listingOf(alice);
		await ban(alice, 3);
		expect(await closePostsOfBanned(new Date())).toBe(0);
		expect(await statusOf(listing)).toBe("open");
	});

	test("the job closes what earlier permanent bans left up, once", async () => {
		const alice = await makeMember("alice");
		const bob = await makeMember("bob");
		const carol = await makeMember("carol");
		const [ofAlice, ofBob, ofCarol] = [
			await listingOf(alice),
			await listingOf(bob),
			await listingOf(carol),
		];
		await BanModel.create({
			lengthSeconds: 0,
			permanent: true,
			reason: "Cheating",
			steamId: alice.steamId ?? "",
		});
		await BanModel.create({
			expiresAt: new Date(Date.now() + HOUR),
			lengthSeconds: 3600,
			permanent: false,
			reason: "Spam",
			steamId: bob.steamId ?? "",
		});
		expect(await closePostsOfBanned(new Date())).toBe(1);
		expect(await statusOf(ofAlice)).toBe("closed");
		expect(await statusOf(ofBob)).toBe("open");
		expect(await statusOf(ofCarol)).toBe("open");
		expect(await closePostsOfBanned(new Date())).toBe(0);
	});
});
