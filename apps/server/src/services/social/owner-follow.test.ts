// Every player follows the owner: once, without a notification, never again
// after an unfollow, and new players are picked up by the next run.
import { beforeEach, describe, expect, test } from "bun:test";
import { FOLLOW_MAX } from "@hype/contracts/follows";
import {
	FollowModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { followStatus, setFollow } from "./follows";
import { followOwnerOfNewPlayers } from "./owner-follow";

setupTestDb("owner-follow");
beforeEach(clearTestDatabase);

/** No settle window: the test profiles were written a moment ago. */
const run = (ownerSteamId: string, more: { settleMs?: number } = {}) =>
	followOwnerOfNewPlayers({ ownerSteamId, settleMs: 0, ...more });

const followsOwner = (
	followerId: mongoose.Types.ObjectId,
	ownerId: mongoose.Types.ObjectId
) => FollowModel.exists({ followeeId: ownerId, followerId });

describe("every player follows the owner", () => {
	test("existing players follow the owner once, the owner not themself, with no bell", async () => {
		const owner = await player();
		const a = await player();
		const b = await player();
		expect(await run(owner.steamId)).toMatchObject({
			added: 2,
			atLimit: 0,
			ownerFound: true,
			scanned: 3,
		});
		expect(await followsOwner(a.userId, owner.userId)).toBeTruthy();
		expect(await followsOwner(b.userId, owner.userId)).toBeTruthy();
		expect(await FollowModel.countDocuments({ followerId: owner.userId })).toBe(
			0
		);
		expect((await followStatus(owner.userId, a.steamId)).followedBy).toBe(true);
		expect(await NotificationModel.countDocuments()).toBe(0);
		expect(await run(owner.steamId)).toMatchObject({ added: 0, scanned: 0 });
	});

	test("a player who unfollowed stays unfollowed; a new player is followed", async () => {
		const owner = await player();
		const a = await player();
		await run(owner.steamId);
		await setFollow(a.userId, owner.steamId, false);
		const late = await player();
		expect(await run(owner.steamId)).toMatchObject({ added: 1, scanned: 1 });
		expect(await followsOwner(a.userId, owner.userId)).toBeNull();
		expect(await followsOwner(late.userId, owner.userId)).toBeTruthy();
	});

	test("a player who already follows the owner keeps that follow and its date", async () => {
		const owner = await player();
		const fan = await player();
		await setFollow(fan.userId, owner.steamId, true);
		const before = await FollowModel.findOne({ followerId: fan.userId }).lean();
		expect(await run(owner.steamId)).toMatchObject({ added: 0, scanned: 2 });
		const after = await FollowModel.findOne({ followerId: fan.userId }).lean();
		expect(after?.createdAt).toEqual(before?.createdAt);
		expect(await FollowModel.countDocuments({ followerId: fan.userId })).toBe(
			1
		);
	});

	test("a player at the follow limit is left out", async () => {
		const owner = await player();
		const busy = await player();
		await FollowModel.insertMany(
			Array.from({ length: FOLLOW_MAX }, () => ({
				followeeId: new mongoose.Types.ObjectId(),
				followerId: busy.userId,
			}))
		);
		expect(await run(owner.steamId)).toMatchObject({ added: 0, atLimit: 1 });
		expect(await followsOwner(busy.userId, owner.userId)).toBeNull();
	});

	test("a profile from the last minute waits for the next run", async () => {
		const owner = await player();
		const fresh = await player();
		expect(await run(owner.steamId, { settleMs: 60_000 })).toMatchObject({
			added: 0,
			scanned: 0,
		});
		const later = new Date(Date.now() + 61_000);
		expect(
			await followOwnerOfNewPlayers({ now: later, ownerSteamId: owner.steamId })
		).toMatchObject({ added: 1, scanned: 2 });
		expect(await followsOwner(fresh.userId, owner.userId)).toBeTruthy();
	});

	test("an imported profile with no account is skipped, the next player still follows", async () => {
		const owner = await player();
		await ProfileModel.collection.insertOne({ steamId: "76561190000000077" });
		const late = await player();
		expect(await run(owner.steamId)).toMatchObject({ added: 1, scanned: 3 });
		expect(await followsOwner(late.userId, owner.userId)).toBeTruthy();
	});

	test("without the owner's profile nothing runs", async () => {
		await player();
		expect(await run("76561190000000002")).toEqual({
			added: 0,
			atLimit: 0,
			ownerFound: false,
			scanned: 0,
		});
		expect(await FollowModel.countDocuments()).toBe(0);
		expect(await ProfileModel.countDocuments()).toBe(1);
	});
});
