// Edit history (#908): every edit keeps the version it replaced, a fix within
// 2 minutes shows nowhere but to staff, and a deleted item's history is for
// staff only.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	ForumCommentModel,
	ForumThreadModel,
	mongoose,
	PostModel,
	ReplyModel,
	RevisionModel,
	ServerLogModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { player } from "../farm/test-helpers";
import { editComment as editReply } from "../forum/comment-edit";
import { createComment } from "../forum/comments";
import { createThread, editThread } from "../forum/threads";
import { addComment } from "./comments";
import { editComment, editPost } from "./post-edit";
import { createPost, deletePost } from "./posts";
import { editHistory } from "./revisions";

setupTestDb("edit-history");
beforeEach(clearTestDatabase);

const viewer = async (name: string, role = "user") => ({
	...(await player()),
	name,
	role,
});

/** Moves an item an hour back, past the 2 minutes of a quick fix. */
const age = (
	model: { collection: { name: string } },
	id: string
): Promise<unknown> =>
	mongoose.connection
		.collection(model.collection.name)
		.updateOne(
			{ _id: new mongoose.Types.ObjectId(id) },
			{ $set: { createdAt: new Date(Date.now() - 3_600_000) } }
		);

describe("post history", () => {
	test("keeps every version, oldest first", async () => {
		const author = await viewer("eh-author");
		const { postId } = await createPost(author, "first words");
		await age(PostModel, postId);
		await editPost(author, postId, "second words");
		await editPost(author, postId, "second words");
		await editPost(author, postId, "third words");
		const { deleted, versions } = await editHistory("post", postId, null);
		expect(deleted).toBe(false);
		expect(versions.map((v) => v.message)).toEqual([
			"first words",
			"second words",
			"third words",
		]);
		expect(versions.map((v) => v.current)).toEqual([false, false, true]);
		expect(versions.every((v) => v.editor?.id === author.id)).toBe(true);
		expect(versions.some((v) => v.moderator || v.quick)).toBe(false);
		const post = await PostModel.findById(postId).lean();
		expect(post?.editedAt).toBeInstanceOf(Date);
	});

	test("a fix within 2 minutes shows to staff only", async () => {
		const author = await viewer("qf-author");
		const mod = await viewer("qf-mod", "mod");
		const { postId } = await createPost(author, "a tpyo");
		await editPost(author, postId, "a typo");
		const post = await PostModel.findById(postId).lean();
		expect(post?.editedAt ?? null).toBeNull();
		const seen = await editHistory("post", postId, author);
		expect(seen.versions.map((v) => v.message)).toEqual(["a typo"]);
		const staff = await editHistory("post", postId, mod);
		expect(staff.versions.map((v) => [v.message, v.quick])).toEqual([
			["a tpyo", true],
			["a typo", false],
		]);
	});

	test("hiding or showing the link card alone is no edit (#1574)", async () => {
		const author = await viewer("lc-author");
		const text = "look: https://example.com/page";
		const { postId } = await createPost(author, text);
		await age(PostModel, postId);
		const read = () => PostModel.findById(postId).lean();
		await editPost(author, postId, text, { linkCard: false });
		expect(await read()).toMatchObject({ linkCardOff: true, message: text });
		// Left out: the choice stays, also when the words change.
		await editPost(author, postId, text);
		expect((await read())?.linkCardOff).toBe(true);
		await editPost(author, postId, text, { linkCard: true });
		const post = await read();
		expect(post?.linkCardOff ?? false).toBe(false);
		expect(post?.editedAt ?? null).toBeNull();
		const { versions } = await editHistory("post", postId, author);
		expect(versions).toHaveLength(1);
	});

	test("a deleted post keeps its history, for staff only", async () => {
		const author = await viewer("dl-author");
		const mod = await viewer("dl-mod", "mod");
		const { postId } = await createPost(author, "before");
		await age(PostModel, postId);
		await editPost(author, postId, "after");
		await deletePost(author, postId);
		await expect(editHistory("post", postId, author)).rejects.toMatchObject({
			status: 404,
		});
		const staff = await editHistory("post", postId, mod);
		expect(staff.deleted).toBe(true);
		expect(staff.versions).toHaveLength(2);
	});
});

describe("comment history", () => {
	test("only its author edits it", async () => {
		const author = await viewer("ce-author");
		const other = await viewer("ce-other", "admin");
		const { postId } = await createPost(author, "a post");
		const { comment } = await addComment(author, postId, "old text");
		await age(ReplyModel, comment.id);
		await expect(
			editComment(other, comment.id, "not yours")
		).rejects.toMatchObject({ status: 403 });
		const edited = await editComment(author, comment.id, "new text");
		expect(edited).toMatchObject({ canEdit: true, message: "new text" });
		expect(edited.editedAt).not.toBeNull();
		const { versions } = await editHistory("comment", comment.id, null);
		expect(versions.map((v) => v.message)).toEqual(["old text", "new text"]);
	});
});

describe("forum history", () => {
	const input = { message: "body", tagIds: [], title: "Title" };

	test("a thread keeps its title and text; tags alone are no edit", async () => {
		const author = await viewer("th-author");
		const { id } = await createThread(author, input);
		await age(ForumThreadModel, id);
		await editThread(author, id, input);
		expect(await RevisionModel.countDocuments({ targetId: id })).toBe(0);
		await editThread(author, id, { ...input, title: "New title" });
		const { versions } = await editHistory("thread", id, null);
		expect(versions.map((v) => [v.title, v.message])).toEqual([
			["Title", "body"],
			["New title", "body"],
		]);
	});

	test("an admin's edit is marked and logged; others may not edit", async () => {
		const author = await viewer("fr-author");
		const other = await viewer("fr-other", "mod");
		const admin = await viewer("fr-admin", "admin");
		const { id } = await createThread(author, input);
		const { comment } = await createComment(author, id, { content: "rude" });
		await expect(editReply(other, comment.id, "x")).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
		const edited = await editReply(admin, comment.id, "polite", admin);
		expect(edited.html).toContain("polite");
		expect(edited.editedAt).not.toBeNull();
		const { versions } = await editHistory("reply", comment.id, null);
		expect(versions.map((v) => [v.message, v.moderator])).toEqual([
			["rude", false],
			["polite", true],
		]);
		expect(versions[1]?.editor?.id).toBe(admin.id);
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: "edited forum comment" },
			})
		).toBe(1);
	});

	test("a reply under a deleted comment shows its history to staff only", async () => {
		const author = await viewer("ud-author");
		const mod = await viewer("ud-mod", "mod");
		const { id } = await createThread(author, input);
		const top = await createComment(author, id, { content: "top" });
		const { comment } = await createComment(author, id, {
			content: "below",
			replyTo: top.comment.id,
		});
		const seen = await editHistory("reply", comment.id, null);
		expect(seen.versions).toHaveLength(1);
		await ForumCommentModel.updateOne({ _id: top.comment.id }, { deleted: 1 });
		await expect(
			editHistory("reply", comment.id, author)
		).rejects.toMatchObject({ status: 404 });
		expect((await editHistory("reply", comment.id, mod)).deleted).toBe(true);
	});

	test("a locked thread's replies are for admins, an archived one's for nobody", async () => {
		const author = await viewer("lk-author");
		const admin = await viewer("lk-admin", "admin");
		const { id } = await createThread(author, input);
		const { comment } = await createComment(author, id, { content: "one" });
		await ForumThreadModel.updateOne({ _id: id }, { locked: true });
		await expect(editReply(author, comment.id, "two")).rejects.toMatchObject({
			code: "THREAD_LOCKED",
		});
		await editReply(admin, comment.id, "two", admin);
		await ForumThreadModel.updateOne({ _id: id }, { archivedAt: new Date() });
		await expect(editReply(admin, comment.id, "three")).rejects.toMatchObject({
			code: "THREAD_ARCHIVED",
		});
		const row = await ForumCommentModel.findById(comment.id).lean();
		expect(row?.message).toBe("two");
	});
});
