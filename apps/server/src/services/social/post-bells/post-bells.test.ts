// The bell for a followed player's new posts (#5094): who is told, who is
// not, once only, and at most one an hour per author.
import { beforeEach, describe, expect, test } from "bun:test";
import { mentionToken } from "@hype/contracts/mentions";
import {
	BanModel,
	BlockModel,
	FollowModel,
	NotificationModel,
	PostNoticeModel,
} from "@hype/db";

import { clearTestDatabase } from "../../../testing/db";
import { setupTestDb } from "../../commerce/test-helpers";
import { guildCrew, player } from "../../farm/test-helpers";
import { failOnCall } from "../../market/testing/failpoint";
import { setBlock } from "../blocks";
import { addComment } from "../comments";
import { setFollow } from "../follows";
import { createPost } from "../posts";
import { deletePost } from "../removal";
import { setRepost } from "../reposts";
import { POST_BELL_GAP_MS, runPostBells } from "./run";

setupTestDb("post-bells");
beforeEach(clearTestDatabase);

const MINUTE = 60_000;

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});
type Player = Awaited<ReturnType<typeof viewer>>;

/** `fan` follows `author`, with the bell on for a minute already. */
const ring = (fan: Pick<Player, "userId">, author: Pick<Player, "userId">) =>
	FollowModel.create({
		followeeId: author.userId,
		followerId: fan.userId,
		postBellAt: new Date(Date.now() - MINUTE),
	});

const toldTo = (who: Pick<Player, "userId">) =>
	NotificationModel.find({
		recipientId: who.userId,
		type: "social.post",
	}).lean();

const waiting = () => PostNoticeModel.countDocuments();

describe("the bell for new posts", () => {
	test("a new post tells a follower once and links to it", async () => {
		const author = await viewer("pb-author");
		const fan = await viewer("pb-fan");
		await ring(fan, author);
		const { postId } = await createPost(author, "a new map is out");
		expect(await waiting()).toBe(1);
		expect(await runPostBells()).toEqual({ told: 1, watched: 1 });
		const [note, ...more] = await toldTo(fan);
		expect(more).toHaveLength(0);
		expect(note).toMatchObject({
			category: "activity",
			payload: { href: `/activity/${postId}`, postId },
		});
		expect(note?.message).toContain("a new map is out");
		expect(String(note?.senderId)).toBe(author.id);
		expect(await waiting()).toBe(0);
		expect(await runPostBells()).toEqual({ told: 0, watched: 0 });
		expect(await toldTo(author)).toHaveLength(0);
	});

	test("a follow alone tells nobody, and nothing waits for the job", async () => {
		const author = await viewer("off-author");
		const fan = await viewer("off-fan");
		await setFollow(fan.userId, author.steamId, true);
		await createPost(author, "nobody asked");
		expect(await waiting()).toBe(0);
		await runPostBells();
		expect(await toldTo(fan)).toHaveLength(0);
	});

	test("a post from before the bell is not told", async () => {
		const author = await viewer("old-author");
		const early = await viewer("old-early");
		const late = await viewer("old-late");
		await ring(early, author);
		await createPost(author, "before the bell");
		await FollowModel.create({
			followeeId: author.userId,
			followerId: late.userId,
			postBellAt: new Date(Date.now() + MINUTE),
		});
		await runPostBells();
		expect(await toldTo(early)).toHaveLength(1);
		expect(await toldTo(late)).toHaveLength(0);
	});

	test("replies, reposts and guestbook posts tell nobody", async () => {
		const author = await viewer("re-author");
		const other = await viewer("re-other");
		const fan = await viewer("re-fan");
		await ring(fan, author);
		const { postId } = await createPost(other, "something to share");
		await addComment(author, postId, "nice");
		await setRepost(author, postId, true);
		await createPost(author, "hello there", {
			guestbookOfId: other.userId,
			only: false,
		});
		expect(await waiting()).toBe(0);
		await runPostBells();
		expect(await toldTo(fan)).toHaveLength(0);
	});

	test("a quote is a post", async () => {
		const author = await viewer("qu-author");
		const other = await viewer("qu-other");
		const fan = await viewer("qu-fan");
		await ring(fan, author);
		const quoted = await createPost(other, "something to quote");
		const { postId } = await createPost(author, "so true", undefined, {
			quotedPostId: quoted.postId,
		});
		await runPostBells();
		const notes = await toldTo(fan);
		expect(notes).toHaveLength(1);
		expect(notes[0]?.payload).toMatchObject({ postId });
	});

	test("a mentioned follower hears of the post once", async () => {
		const author = await viewer("me-author");
		const fan = await viewer("me-fan");
		await ring(fan, author);
		await createPost(author, `hi ${mentionToken("Fan", fan.steamId)}`);
		await runPostBells();
		const notes = await NotificationModel.find({
			recipientId: fan.userId,
		}).lean();
		expect(notes.map((note) => note.type)).toEqual(["social.mention"]);
	});
});

describe("who may not hear of a post", () => {
	test("a guild-only post reaches members alone", async () => {
		const { guild, member, owner } = await guildCrew(0);
		const outsider = await viewer("gu-outsider");
		await ring(member, owner);
		await ring(outsider, owner);
		await createPost(
			{ ...owner, name: "gu-owner", role: "user" },
			"for the guild",
			{ guildId: guild._id, only: true }
		);
		expect(await runPostBells()).toMatchObject({ told: 1 });
		expect(await toldTo(member)).toHaveLength(1);
		expect(await toldTo(outsider)).toHaveLength(0);
	});

	test("nobody hears of a post deleted before the job ran", async () => {
		const author = await viewer("de-author");
		const fan = await viewer("de-fan");
		await ring(fan, author);
		const { postId } = await createPost(author, "never mind");
		await deletePost(author, postId);
		await runPostBells();
		expect(await toldTo(fan)).toHaveLength(0);
		expect(await waiting()).toBe(0);
	});

	test("nobody hears of a banned author", async () => {
		const author = await viewer("ba-author");
		const fan = await viewer("ba-fan");
		await ring(fan, author);
		await createPost(author, "last words");
		await BanModel.create({
			lengthSeconds: 0,
			permanent: true,
			reason: "Aimbot",
			steamId: author.steamId,
		});
		await runPostBells();
		expect(await toldTo(fan)).toHaveLength(0);
	});

	test("a block takes the bell along, whoever blocked", async () => {
		const author = await viewer("bl-author");
		const blocker = await viewer("bl-blocker");
		const blocked = await viewer("bl-blocked");
		const fan = await viewer("bl-fan");
		await ring(blocker, author);
		await ring(blocked, author);
		await ring(fan, author);
		await createPost(author, "to all but two");
		await setBlock(blocker.userId, author.steamId, true);
		await setBlock(author.userId, blocked.steamId, true);
		await runPostBells();
		expect(await toldTo(blocker)).toHaveLength(0);
		expect(await toldTo(blocked)).toHaveLength(0);
		expect(await toldTo(fan)).toHaveLength(1);
	});

	test("a block counts also while the follow is still there", async () => {
		const author = await viewer("bf-author");
		const blocker = await viewer("bf-blocker");
		const blocked = await viewer("bf-blocked");
		await ring(blocker, author);
		await ring(blocked, author);
		await createPost(author, "to nobody");
		await BlockModel.create([
			{ blockedId: author.userId, blockerId: blocker.userId },
			{ blockedId: blocked.userId, blockerId: author.userId },
		]);
		expect(await runPostBells()).toEqual({ told: 0, watched: 1 });
	});

	test("an unfollow turns the bell off, also for the next follow", async () => {
		const author = await viewer("un-author");
		const fan = await viewer("un-fan");
		await ring(fan, author);
		await createPost(author, "just before you left");
		await setFollow(fan.userId, author.steamId, false);
		const again = await setFollow(fan.userId, author.steamId, true);
		expect(again.notifyPosts).toBe(false);
		await createPost(author, "after you came back");
		await runPostBells();
		expect(await toldTo(fan)).toHaveLength(0);
	});
});

describe("once only", () => {
	test("two runs at the same time tell once", async () => {
		const author = await viewer("tw-author");
		const fans = await Promise.all(["tw-a", "tw-b", "tw-c"].map(viewer));
		await Promise.all(fans.map((fan) => ring(fan, author)));
		await createPost(author, "told by two");
		const runs = await Promise.all([runPostBells(), runPostBells()]);
		expect(runs.reduce((sum, run) => sum + run.told, 0)).toBe(fans.length);
		expect(
			await NotificationModel.countDocuments({ type: "social.post" })
		).toBe(fans.length);
		expect(await waiting()).toBe(0);
	});

	test("a run that stopped goes on after the followers it told", async () => {
		const author = await viewer("cu-author");
		const fans = await Promise.all(["cu-a", "cu-b"].map(viewer));
		const [first, second] = fans.sort((a, b) => a.id.localeCompare(b.id));
		if (!(first && second)) {
			throw new Error("Two followers expected");
		}
		await ring(first, author);
		await ring(second, author);
		await createPost(author, "in two goes");
		await PostNoticeModel.updateOne({}, { $set: { cursor: first.userId } });
		expect(await runPostBells()).toMatchObject({ told: 1 });
		expect(await toldTo(first)).toHaveLength(0);
		expect(await toldTo(second)).toHaveLength(1);
	});

	test("a post that fails does not keep back a newer one (#6139)", async () => {
		const first = await viewer("fa-first");
		const second = await viewer("fa-second");
		const fanOfFirst = await viewer("fa-fan-a");
		const fanOfSecond = await viewer("fa-fan-b");
		await ring(fanOfFirst, first);
		await ring(fanOfSecond, second);
		await createPost(first, "the older one");
		await createPost(second, "the newer one");
		const armed = failOnCall(NotificationModel, "insertMany");
		try {
			await expect(runPostBells()).rejects.toThrow(
				"1 posts could not be told to followers"
			);
		} finally {
			armed.restore();
		}
		expect(await toldTo(fanOfFirst)).toHaveLength(0);
		expect(await toldTo(fanOfSecond)).toHaveLength(1);

		expect(await runPostBells()).toEqual({ told: 1, watched: 1 });
		expect(await toldTo(fanOfFirst)).toHaveLength(1);
		expect(await toldTo(fanOfSecond)).toHaveLength(1);
		expect(await waiting()).toBe(0);
	});

	test("several posts in an hour give one notification, the next hour another", async () => {
		const author = await viewer("ho-author");
		const fan = await viewer("ho-fan");
		await ring(fan, author);
		await createPost(author, "one");
		await createPost(author, "two");
		expect(await runPostBells()).toEqual({ told: 1, watched: 2 });
		await createPost(author, "three");
		expect(await runPostBells()).toEqual({ told: 0, watched: 1 });
		// The hour after the last one is over.
		await FollowModel.updateOne(
			{ followeeId: author.userId, followerId: fan.userId },
			{ $set: { postToldAt: new Date(Date.now() - POST_BELL_GAP_MS - MINUTE) } }
		);
		await createPost(author, "four");
		expect(await runPostBells()).toEqual({ told: 1, watched: 1 });
		expect(await toldTo(fan)).toHaveLength(2);
	});
});
