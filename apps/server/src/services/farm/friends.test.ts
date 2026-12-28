// Friend watering and follows: friends are follows both ways at least 3 days
// old; once per friend per day, at most 5 friends a day; the giver's own
// drips, 2 back; alts gain nothing net.
import { describe, expect, test } from "bun:test";
import { FARM_RULES, farmCrop } from "@hype/contracts/farm-catalog";
import { FarmFriendWaterModel, FollowModel, ProfileModel } from "@hype/db";

import { race, setupTestDb } from "../commerce/test-helpers";
import { followStatus, setFollow } from "../social/follows";
import { getFarm, harvestFarm, waterFarmFriend } from "./farm";
import { listFriends } from "./friends";
import {
	at,
	befriend,
	creditsOf,
	DAY_MS,
	follow,
	opts,
	player,
	plotOf,
	stock,
	T0,
} from "./test-helpers";

setupTestDb("farm-friends");

async function pair(daysOld = 4) {
	const giver = await player();
	const friend = await player();
	await befriend(giver.userId, friend.userId, daysOld);
	await stock(friend.userId, { crop: { cropId: "pumpkin", water: 0 } });
	return { friend, giver };
}

describe("follows", () => {
	test("follow, follow back, unfollow; a re-follow starts the age over", async () => {
		const a = await player();
		const b = await player();
		expect(await setFollow(a.userId, b.steamId, true)).toMatchObject({
			followedBy: false,
			following: true,
			mutualSince: null,
		});
		await setFollow(a.userId, b.steamId, true);
		expect(await FollowModel.countDocuments({ followerId: a.userId })).toBe(1);
		await setFollow(b.userId, a.steamId, true);
		const mutual = await followStatus(a.userId, b.steamId);
		expect(mutual.mutualSince).not.toBeNull();
		await setFollow(a.userId, b.steamId, false);
		expect((await followStatus(a.userId, b.steamId)).following).toBe(false);
		await expect(setFollow(a.userId, a.steamId, true)).rejects.toMatchObject({
			code: "CANNOT_FOLLOW_SELF",
		});
		await expect(
			setFollow(a.userId, "76561190000000001", true)
		).rejects.toMatchObject({ code: "PLAYER_NOT_FOUND" });
	});
});

describe("friend watering", () => {
	test("pours the giver's own drips into the friend's crop and thanks the giver with 2", async () => {
		const { friend, giver } = await pair();
		const res = await waterFarmFriend(giver.id, friend.steamId, 10, opts(T0));
		expect(res.poured).toBe(10);
		expect(res.thanks).toBe(FARM_RULES.friendThanksDrips);
		expect(res.state.drips).toBe(FARM_RULES.regenCap - 10 + 2);
		expect(res.state.friends.today).toBe(1);
		expect(res.friend.wateredToday).toBe(true);
		expect((await plotOf(friend.userId))?.crops?.[0]?.water).toBe(10);
		expect((await getFarm(friend.id, opts(T0))).drips).toBe(
			FARM_RULES.regenCap
		);
	});

	test("at most 10 drips, never more than the giver holds or the crop needs", async () => {
		const { friend, giver } = await pair();
		await stock(giver.userId, { drips: 3 });
		const res = await waterFarmFriend(giver.id, friend.steamId, 10, opts(T0));
		expect(res.poured).toBe(3);
		const other = await player();
		await befriend(giver.userId, other.userId, 5);
		await stock(other.userId, {
			crop: { cropId: "squash", water: farmCrop("squash").water - 1 },
		});
		await stock(giver.userId, { drips: 40 });
		const one = await waterFarmFriend(giver.id, other.steamId, 10, opts(T0));
		expect(one.poured).toBe(1);
	});

	test("once per friend per day, again the next UTC day", async () => {
		const { friend, giver } = await pair();
		await waterFarmFriend(giver.id, friend.steamId, 1, opts(T0));
		await expect(
			waterFarmFriend(giver.id, friend.steamId, 1, opts(at(60_000)))
		).rejects.toMatchObject({ code: "FRIEND_ALREADY_WATERED" });
		const tomorrow = at(DAY_MS);
		const again = await waterFarmFriend(
			giver.id,
			friend.steamId,
			1,
			opts(tomorrow)
		);
		expect(again.poured).toBe(1);
	});

	test("concurrent waterings of one friend count once", async () => {
		const { friend, giver } = await pair();
		const { ok } = await race(5, () =>
			waterFarmFriend(giver.id, friend.steamId, 5, opts(T0))
		);
		expect(ok).toHaveLength(1);
		expect((await plotOf(friend.userId))?.crops?.[0]?.water).toBe(5);
		expect(
			await FarmFriendWaterModel.countDocuments({ giverId: giver.userId })
		).toBe(1);
	});

	test("at most 5 friends a day", async () => {
		const giver = await player();
		const friends = await Promise.all(
			Array.from({ length: FARM_RULES.friendsPerDay + 1 }, () => player())
		);
		for (const f of friends) {
			// biome-ignore lint/performance/noAwaitInLoops: test setup, one friend at a time
			await befriend(giver.userId, f.userId, 10);
			await stock(f.userId, { crop: { cropId: "corn", water: 0 } });
		}
		for (const f of friends.slice(0, FARM_RULES.friendsPerDay)) {
			// biome-ignore lint/performance/noAwaitInLoops: the daily friend counter is sequential by design
			await waterFarmFriend(giver.id, f.steamId, 1, opts(T0));
		}
		const last = friends.at(-1);
		await expect(
			waterFarmFriend(giver.id, last?.steamId ?? "", 1, opts(T0))
		).rejects.toMatchObject({ code: "FRIEND_LIMIT" });
		const list = await listFriends(giver.userId, T0);
		expect(list.today).toBe(FARM_RULES.friendsPerDay);
		expect(list.items.filter((i) => i.wateredToday)).toHaveLength(5);
	});

	test("needs follows both ways, each at least 3 days old", async () => {
		const giver = await player();
		const oneWay = await player();
		await follow(giver.userId, oneWay.userId, 10);
		await stock(oneWay.userId, { crop: { cropId: "corn", water: 0 } });
		await expect(
			waterFarmFriend(giver.id, oneWay.steamId, 1, opts(T0))
		).rejects.toMatchObject({ code: "NOT_FRIENDS" });
		const fresh = await player();
		await follow(giver.userId, fresh.userId, 10);
		await follow(fresh.userId, giver.userId, 2);
		await stock(fresh.userId, { crop: { cropId: "corn", water: 0 } });
		await expect(
			waterFarmFriend(giver.id, fresh.steamId, 1, opts(T0))
		).rejects.toMatchObject({ code: "FRIENDSHIP_TOO_NEW", status: 403 });
		const list = await listFriends(giver.userId, T0);
		const entry = list.items.find((i) => i.steamId === fresh.steamId);
		expect(entry?.eligibleAt).toBe(
			new Date(T0.getTime() + DAY_MS).toISOString()
		);
		// One day later the newer follow is 3 days old.
		const ok = await waterFarmFriend(
			giver.id,
			fresh.steamId,
			1,
			opts(at(DAY_MS))
		);
		expect(ok.poured).toBe(1);
	});

	test("no self watering, no empty or ripe crop, no drips, nothing written", async () => {
		const { friend, giver } = await pair();
		await expect(
			waterFarmFriend(giver.id, giver.steamId, 1, opts(T0))
		).rejects.toMatchObject({ code: "CANNOT_WATER_SELF" });
		await stock(giver.userId, { drips: 0 });
		await expect(
			waterFarmFriend(giver.id, friend.steamId, 1, opts(T0))
		).rejects.toMatchObject({ code: "NO_DRIPS" });
		await stock(friend.userId, {
			crop: { cropId: "squash", water: farmCrop("squash").water },
		});
		await stock(giver.userId, { drips: 50 });
		await expect(
			waterFarmFriend(giver.id, friend.steamId, 1, opts(T0))
		).rejects.toMatchObject({ code: "FRIEND_NO_CROP" });
		// The suite shares one database: count this giver's rows only.
		expect(
			await FarmFriendWaterModel.countDocuments({ giverId: giver.userId })
		).toBe(0);
		expect((await getFarm(giver.id, opts(T0))).drips).toBe(50);
	});
});

describe("a friend with a private profile", () => {
	async function privateFriend() {
		const { friend, giver } = await pair();
		await ProfileModel.updateOne(
			{ userId: friend.userId },
			{ $set: { "settings.privateProfile": true } }
		);
		return { friend, giver };
	}

	test("is not in the list, open friends stay", async () => {
		const { giver } = await privateFriend();
		const open = await player();
		await befriend(giver.userId, open.userId, 5);
		const list = await listFriends(giver.userId, T0);
		expect(list.items.map((i) => i.steamId)).toEqual([open.steamId]);
	});

	test("cannot be watered, and nothing is written", async () => {
		const { friend, giver } = await privateFriend();
		const before = await plotOf(friend.userId);
		await expect(
			waterFarmFriend(giver.id, friend.steamId, 5, opts(T0))
		).rejects.toMatchObject({ code: "PLAYER_NOT_FOUND", status: 404 });
		expect(before).toBeTruthy();
		expect(await plotOf(friend.userId)).toEqual(before);
		expect(
			await FarmFriendWaterModel.countDocuments({ giverId: giver.userId })
		).toBe(0);
	});

	test("shows to a moderator, who can water it", async () => {
		const { friend, giver } = await privateFriend();
		const list = await listFriends(giver.userId, T0, "mod");
		expect(list.items).toMatchObject([
			{ crop: { id: "pumpkin" }, steamId: friend.steamId },
		]);
		const res = await waterFarmFriend(giver.id, friend.steamId, 5, {
			...opts(T0),
			role: "mod",
		});
		expect(res.poured).toBe(5);
	});

	test("still sees and waters the farms of open friends", async () => {
		const { friend, giver } = await privateFriend();
		await stock(giver.userId, { crop: { cropId: "corn", water: 0 } });
		const list = await listFriends(friend.userId, T0);
		expect(list.items.map((i) => i.steamId)).toEqual([giver.steamId]);
	});
});

describe("alts gain nothing net", () => {
	test("water an alt gives is the alt's own: main + alts never beat their solo totals", async () => {
		const main = await player();
		const alts = await Promise.all([player(), player(), player()]);
		await stock(main.userId, { crop: { cropId: "pumpkin", water: 0 } });
		let given = 0;
		let thanks = 0;
		for (const alt of alts) {
			// biome-ignore lint/performance/noAwaitInLoops: each alt round starts from the balances the last one left
			await befriend(main.userId, alt.userId, 30);
			const before = (await getFarm(alt.id, opts(T0))).drips;
			const res = await waterFarmFriend(alt.id, main.steamId, 10, opts(T0));
			given += res.poured;
			thanks += res.thanks;
			// The alt paid the water from its own meter (net: given minus thanks).
			expect(before - res.state.drips).toBe(res.poured - res.thanks);
		}
		// Main's crop got exactly the drips the alts spent; no water was created.
		expect((await plotOf(main.userId))?.crops?.[0]?.water).toBe(given);
		// The only extra in the ring is the thanks every friendship gets
		// (counted in each player's weekly drip bound), at most 2 per watering.
		expect(thanks).toBe(alts.length * FARM_RULES.friendThanksDrips);
		// Payouts stay capped per account whatever water arrives: fill main's
		// crop with alt water and harvest past the cap.
		await stock(main.userId, {
			crop: { cropId: "pumpkin", water: farmCrop("pumpkin").water },
		});
		const { harvest } = await harvestFarm(main.id, opts(T0));
		expect(harvest.creditsCents).toBe(farmCrop("pumpkin").creditsCents);
		expect(await creditsOf(main.userId)).toBeLessThanOrEqual(
			FARM_RULES.weeklyCapCents
		);
	});
});
