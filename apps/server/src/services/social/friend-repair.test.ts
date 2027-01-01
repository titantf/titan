// What a call that broke off left behind is put right by pressing the button
// again: a block (#6663) and a friendship (#6665). And the notification of a
// friend request says what the request is: read once it is gone, unread again
// when they ask again (#6664).
import { beforeEach, describe, expect, test } from "bun:test";
import { BLOCK_MAX } from "@hype/contracts/blocks";
import {
	BlockModel,
	FollowModel,
	GuildPendingModel,
	mongoose,
	NotificationModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { setBlock } from "./blocks";
import { setFollow } from "./follows";
import { FRIEND_ACCEPT_NOTICE, FRIEND_REQUEST_NOTICE } from "./friend-notices";
import {
	acceptFriend,
	cancelFriendRequest,
	declineFriend,
	friendStatus,
	requestFriend,
} from "./friend-requests";

setupTestDb("friend-repair");
beforeEach(clearTestDatabase);

type Player = Awaited<ReturnType<typeof player>>;
type Press = (me: Player, them: Player) => Promise<unknown>;

const { ObjectId } = mongoose.Types;

const pair = () => Promise.all([player(), player()]);

const ask: Press = (me, them) => requestFriend(me.userId, them.steamId);

/** The notifications of one kind from one player to the other. */
const notices = (from: Player, to: Player, type: string) =>
	NotificationModel.find(
		{ recipientId: to.userId, senderId: from.userId, type },
		{ push: 1, read: 1 }
	).lean<{ push?: boolean; read: boolean }[]>();

/** Whether each request notice of `from` is read. */
const requestsRead = async (from: Player, to: Player) =>
	(await notices(from, to, FRIEND_REQUEST_NOTICE)).map((row) => row.read);

const openMarks = () =>
	FollowModel.countDocuments({ friendAskedAt: { $exists: true } });

describe("a block that broke off half way (#6663)", () => {
	test("blocking again ends what was left, also at the limit", async () => {
		const [ana, ben] = await pair();
		await ask(ana, ben);
		await setFollow(ben.userId, ana.steamId, true);
		await GuildPendingModel.create({
			byId: ben.userId,
			expiresAt: new Date(Date.now() + 60_000),
			guildId: new ObjectId(),
			kind: "invite",
			userId: ana.userId,
		});
		// The block was written, and nothing after it.
		const since = new Date("2026-12-01T00:00:00.000Z");
		const block = { blockedId: ben.userId, blockerId: ana.userId };
		await BlockModel.create({ ...block, createdAt: since });
		await BlockModel.insertMany(
			Array.from({ length: BLOCK_MAX - 1 }, () => ({
				blockedId: new ObjectId(),
				blockerId: ana.userId,
			}))
		);

		expect(await setBlock(ana.userId, ben.steamId, true)).toEqual({
			blocked: true,
			steamId: ben.steamId,
		});
		expect(await FollowModel.countDocuments()).toBe(0);
		expect(await GuildPendingModel.countDocuments()).toBe(0);
		// The first block stands, with its date.
		const kept = await BlockModel.find(block).lean();
		expect(kept.map((row) => row.createdAt)).toEqual([since]);
	});
});

/** The ways the sender ends a request, so that they can ask again. */
const TAKEN_BACK: Record<string, Press> = {
	"taking it back": (me, them) => cancelFriendRequest(me.userId, them.steamId),
	unfollowing: (me, them) => setFollow(me.userId, them.steamId, false),
};

const ENDINGS: Record<string, Press> = {
	...TAKEN_BACK,
	"a block by the other player": (me, them) =>
		setBlock(them.userId, me.steamId, true),
	"a block by the sender": (me, them) =>
		setBlock(me.userId, them.steamId, true),
};

describe("the notification of a friend request (#6664)", () => {
	test.each(Object.entries(ENDINGS))("%s marks it as read", async (_, end) => {
		const [ana, ben] = await pair();
		await ask(ana, ben);
		expect(await requestsRead(ana, ben)).toEqual([false]);
		await end(ana, ben);
		expect(await requestsRead(ana, ben)).toEqual([true]);
	});

	test.each(Object.entries(TAKEN_BACK))(
		"asking again after %s makes it unread, with no second one",
		async (_, end) => {
			const [ana, ben] = await pair();
			await ask(ana, ben);
			// As the push service leaves it once it was sent.
			await NotificationModel.updateMany({}, { $unset: { push: 1 } });
			await end(ana, ben);
			expect(await requestsRead(ana, ben)).toEqual([true]);
			await ask(ana, ben);
			const rows = await notices(ana, ben, FRIEND_REQUEST_NOTICE);
			expect(rows.map((row) => row.read)).toEqual([false]);
			// Nothing waits for a push.
			expect(rows[0]?.push).toBeUndefined();
		}
	);

	test("pressing it on an open request leaves a read one alone", async () => {
		const [ana, ben] = await pair();
		await ask(ana, ben);
		await NotificationModel.updateMany({}, { $set: { read: true } });
		await ask(ana, ben);
		expect(await requestsRead(ana, ben)).toEqual([true]);
	});

	test("it stays read when they ask again after a decline", async () => {
		const [ana, ben] = await pair();
		await ask(ana, ben);
		await declineFriend(ben.userId, ana.steamId);
		await cancelFriendRequest(ana.userId, ben.steamId);
		await ask(ana, ben);
		expect(await requestsRead(ana, ben)).toEqual([true]);
	});
});

const ANSWERS: Record<string, Press> = {
	"accepting again": (me, them) => acceptFriend(me.userId, them.steamId),
	"adding them as a friend": ask,
	"following again": (me, them) => setFollow(me.userId, them.steamId, true),
};

/** Ana asked and Ben follows back, but the call broke off after the follow. */
async function halfAccepted() {
	const [ana, ben] = await pair();
	await ask(ana, ben);
	await FollowModel.create({ followeeId: ana.userId, followerId: ben.userId });
	expect(await openMarks()).toBe(1);
	return { ana, ben };
}

describe("an accept that broke off half way (#6665)", () => {
	test.each(Object.entries(ANSWERS))("%s closes it", async (_, press) => {
		const { ana, ben } = await halfAccepted();
		await press(ben, ana);
		expect(await openMarks()).toBe(0);
		expect(await requestsRead(ana, ben)).toEqual([true]);
		expect(await notices(ben, ana, FRIEND_ACCEPT_NOTICE)).toHaveLength(1);

		// Once more changes nothing and tells nobody.
		expect(await press(ben, ana)).toMatchObject({ following: true });
		expect(await notices(ben, ana, FRIEND_ACCEPT_NOTICE)).toHaveLength(1);
		expect(await notices(ben, ana, "social.follow")).toHaveLength(0);
		expect((await friendStatus(ben.userId, ana.steamId)).state).toBe("friends");
	});

	test("the sender closes it too, and nobody is told", async () => {
		const { ana, ben } = await halfAccepted();
		await ask(ana, ben);
		expect(await openMarks()).toBe(0);
		expect(await requestsRead(ana, ben)).toEqual([true]);
		expect(await NotificationModel.countDocuments()).toBe(1);
	});
});
