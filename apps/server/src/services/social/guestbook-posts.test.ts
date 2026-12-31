// Guestbook entries as posts (#1552): where they show, who may read, answer
// and delete them, and that a private profile keeps its guestbook closed.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
	BlockModel,
	DELETED,
	GuestbookPostModel,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { addComment } from "./comments";
import { listFeed } from "./feed";
import { createPost, getVisiblePost } from "./posts";
import { listProfileReplies } from "./profile-replies";
import { deletePost } from "./removal";
import type { Viewer } from "./viewer";
import { addWallComment, listWallComments } from "./wall";

const announce = await import("./announce");

setupTestDb("guestbook-posts");
beforeEach(clearTestDatabase);

const viewer = async (name: string) => ({
	...(await player()),
	name,
	role: "user",
});

const oid = (id: string) => new mongoose.Types.ObjectId(id);

const close = (owner: { id: string }) =>
	ProfileModel.updateOne(
		{ userId: oid(owner.id) },
		{ $set: { "settings.privateProfile": true } }
	);

const wallIds = async (owner: { steamId: string }, who: Viewer | null) =>
	(await listWallComments(owner.steamId, who, undefined, 10)).items.map(
		(post) => post.id
	);

const feedIds = async (who: Viewer | null, authorId?: string) =>
	(await listFeed({ authorId, limit: 10, scope: "all" }, who)).items.map(
		(post) => post.id
	);

describe("a post in a guestbook", () => {
	test("shows there and among the writer's posts, not in the home feed", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const { post } = await addWallComment(writer, owner.steamId, "+rep");
		expect(post.guestbook?.steamId).toBe(owner.steamId);
		expect(post).toMatchObject({ canEdit: true, kind: "user" });
		// Kept out of the reads that do not ask for guestbooks.
		expect(await GuestbookPostModel.countDocuments({})).toBe(1);
		expect(await PostModel.countDocuments({})).toBe(0);
		const { postId } = await createPost(writer, "a post of my own");

		expect(await wallIds(owner, null)).toEqual([post.id]);
		expect(await feedIds(null, writer.id)).toEqual([postId, post.id]);
		expect(await feedIds(null)).toEqual([postId]);
		expect(await feedIds(null, owner.id)).toEqual([]);
		expect(String((await getVisiblePost(post.id, null))._id)).toBe(post.id);
	});

	test("the owner hears of it once, also when it mentions them", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const { post } = await addWallComment(
			writer,
			owner.steamId,
			`thanks @${owner.steamId}`
		);
		const sent = await NotificationModel.find({
			recipientId: oid(owner.id),
		}).lean();
		expect(sent.map((n) => n.type)).toEqual(["social.profile_comment"]);
		expect(sent[0]?.payload).toMatchObject({ href: `/activity/${post.id}` });
		await addWallComment(owner, owner.steamId, "welcome, all");
		expect(
			await NotificationModel.countDocuments({ recipientId: oid(owner.id) })
		).toBe(1);
	});

	test("the same words fit two guestbooks, not one twice", async () => {
		const [one, two, writer] = [
			await viewer("One"),
			await viewer("Two"),
			await viewer("Writer"),
		];
		await addWallComment(writer, one.steamId, "+rep");
		await addWallComment(writer, two.steamId, "+rep");
		await createPost(writer, "+rep");
		await expect(
			addWallComment(writer, one.steamId, "+rep")
		).rejects.toMatchObject({ code: "DUPLICATE_POST" });
		expect(await GuestbookPostModel.countDocuments({})).toBe(2);
	});

	test("its writer and the guestbook's owner delete it, nobody else", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const other = await viewer("Other");
		const { post } = await addWallComment(writer, owner.steamId, "hello");
		await expect(deletePost(other, post.id)).rejects.toMatchObject({
			status: 403,
		});
		const [asOwner] = (
			await listWallComments(owner.steamId, owner, undefined, 10)
		).items;
		expect(asOwner).toMatchObject({ canDelete: true, canEdit: false });
		expect(await deletePost(owner, post.id)).toBe(DELETED.author);
		expect(await wallIds(owner, null)).toEqual([]);
	});

	test("a post outside a guestbook is not the owner's to delete", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const { postId } = await createPost(writer, `about @${owner.steamId}`);
		await expect(deletePost(owner, postId)).rejects.toMatchObject({
			status: 403,
		});
		expect((await PostModel.findById(postId).lean())?.deleted).toBe(
			DELETED.visible
		);
	});
});

describe("a private profile", () => {
	test("its guestbook is there for the owner and staff only", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const reader = await viewer("Reader");
		const mod = { ...(await viewer("Mod")), role: "mod" };
		const { post } = await addWallComment(writer, owner.steamId, "hello");
		await addComment(reader, post.id, "a reply in there");
		await close(owner);

		for (const who of [null, reader, writer]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader at a time
			await expect(wallIds(owner, who)).rejects.toMatchObject({ status: 403 });
			await expect(getVisiblePost(post.id, who)).rejects.toMatchObject({
				status: 404,
			});
			expect(await feedIds(who, writer.id)).toEqual([]);
			expect(
				(await listProfileReplies(reader.id, who, undefined, 10)).items
			).toEqual([]);
		}
		for (const who of [owner, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reader at a time
			expect(await wallIds(owner, who)).toEqual([post.id]);
			expect(await feedIds(who, writer.id)).toEqual([post.id]);
		}
		await expect(
			addWallComment(writer, owner.steamId, "again")
		).rejects.toMatchObject({ status: 403 });
	});

	test("replies in its guestbook are not posted in Discord", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const mod = { ...(await viewer("Mod")), role: "mod" };
		const { post } = await addWallComment(writer, owner.steamId, "hello");
		const told = spyOn(announce, "announceReply").mockImplementation(
			() => undefined
		);
		try {
			await addComment(writer, post.id, "anyone may read this");
			expect(told.mock.calls.map(([reply]) => reply.content)).toEqual([
				"anyone may read this",
			]);
			await close(owner);
			await addComment(owner, post.id, "between us");
			await addComment(mod, post.id, "staff only");
			expect(told).toHaveBeenCalledTimes(1);
		} finally {
			told.mockRestore();
		}
	});
});

describe("blocks", () => {
	test("a blocked player writes neither in the guestbook nor under its posts", async () => {
		const owner = await viewer("Owner");
		const writer = await viewer("Writer");
		const blocked = await viewer("Blocked");
		const { post } = await addWallComment(writer, owner.steamId, "hello");
		await BlockModel.create({
			blockedId: oid(blocked.id),
			blockerId: oid(owner.id),
		});
		await expect(
			addWallComment(blocked, owner.steamId, "let me in")
		).rejects.toMatchObject({ status: 403 });
		await expect(
			addComment(blocked, post.id, "then here")
		).rejects.toMatchObject({ status: 403 });
	});
});
