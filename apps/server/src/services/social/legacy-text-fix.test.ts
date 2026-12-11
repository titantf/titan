// The one-off legacy text fix (scripts/fix-legacy-post-text.ts): a dry run
// writes nothing, a real run backs up every original before it changes it,
// and running it again changes nothing.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	CommentModel,
	mongoose,
	PostModel,
	ProfileCommentModel,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import type { LegacyTextBackup } from "./legacy-text-fix";
import {
	BACKUP_COLLECTION,
	countBackups,
	fixLegacyPostText,
} from "./legacy-text-fix";

setupTestDb("legacy-text-fix");
beforeEach(clearTestDatabase);

const { ObjectId } = mongoose.Types;

/** Raw imported text (real titan.tf samples) and what it becomes. */
const SERVERS_RAW =
	"Servers are down due to SourceMod\\n\\nWe\\'ll update again.";
const SERVERS_FIXED =
	"Servers are down due to SourceMod\n\nWe'll update again.";
const VIDEO_RAW =
	"#### It ain\\'t big enough...\\n\\n[video=youtube]https://www.youtube.com/watch?v=pamgs-9cxQ0[/video]";
const VIDEO_FIXED =
	"#### It ain't big enough...\n\n[video]https://www.youtube.com/watch?v=pamgs-9cxQ0[/video]";
const CLEAN = "# 10k players!";
/** A new post that looks escaped; it was never imported, so it stays. */
const NEW_TEXT = "Typed by hand: \\n and \\'";

const backups = () =>
	mongoose.connection.collection<LegacyTextBackup>(BACKUP_COLLECTION);

async function seed() {
	const authorId = new ObjectId();
	const [servers, video, clean, fresh, raid] = await PostModel.create([
		{ authorId, legacyId: 1, message: SERVERS_RAW },
		{ authorId, legacyId: 2, message: VIDEO_RAW },
		{ authorId, legacyId: 3, message: CLEAN },
		{ authorId, message: NEW_TEXT },
		{ kind: "daily_raid", legacyId: 4, message: "it\\'s raw" },
	]);
	const comment = await CommentModel.create({
		authorId,
		legacyId: 10,
		message: SERVERS_RAW,
		postId: servers?._id,
	});
	const wall = await ProfileCommentModel.create({
		authorId,
		legacyId: 20,
		message: VIDEO_RAW,
		targetId: new ObjectId(),
	});
	return { clean, comment, fresh, raid, servers, video, wall };
}

interface Stored {
	legacyTextFixedAt?: Date;
	message: string;
}

/** The stored document; fails the test when it is gone. */
async function message(
	model: mongoose.Model<unknown>,
	id: unknown
): Promise<Stored> {
	const doc = (await model.findById(id).lean()) as Stored | null;
	if (!doc) {
		throw new Error(`document ${String(id)} is missing`);
	}
	return doc;
}

const asModel = (m: unknown) => m as mongoose.Model<unknown>;

describe("fixLegacyPostText", () => {
	test("a dry run counts and writes nothing", async () => {
		const docs = await seed();
		const counts = await fixLegacyPostText({ apply: false });
		expect(counts.social_posts).toEqual({
			backedUp: 0,
			changed: 2,
			fixed: 0,
			pending: 3,
			skipped: 0,
			unchanged: 1,
		});
		expect(counts.social_comments.changed).toBe(1);
		expect(counts.profile_comments.changed).toBe(1);
		expect(await backups().countDocuments()).toBe(0);
		const post = await message(asModel(PostModel), docs.servers?._id);
		expect(post.message).toBe(SERVERS_RAW);
		expect(post.legacyTextFixedAt).toBeUndefined();
	});

	test("a real run backs up, fixes and stamps; new and system posts stay", async () => {
		const docs = await seed();
		const counts = await fixLegacyPostText({ apply: true });
		expect(counts.social_posts).toEqual({
			backedUp: 2,
			changed: 2,
			fixed: 3,
			pending: 3,
			skipped: 0,
			unchanged: 1,
		});
		expect(counts.social_comments.fixed).toBe(1);
		expect(counts.profile_comments.fixed).toBe(1);

		const posts = asModel(PostModel);
		expect((await message(posts, docs.servers?._id)).message).toBe(
			SERVERS_FIXED
		);
		expect((await message(posts, docs.video?._id)).message).toBe(VIDEO_FIXED);
		const clean = await message(posts, docs.clean?._id);
		expect(clean.message).toBe(CLEAN);
		expect(clean.legacyTextFixedAt).toBeInstanceOf(Date);
		const fresh = await message(posts, docs.fresh?._id);
		expect(fresh.message).toBe(NEW_TEXT);
		expect(fresh.legacyTextFixedAt).toBeUndefined();
		const raid = await message(posts, docs.raid?._id);
		expect(raid.message).toBe("it\\'s raw");
		expect(raid.legacyTextFixedAt).toBeUndefined();
		expect(
			(await message(asModel(CommentModel), docs.comment._id)).message
		).toBe(SERVERS_FIXED);
		expect(
			(await message(asModel(ProfileCommentModel), docs.wall._id)).message
		).toBe(VIDEO_FIXED);

		const saved = await backups().findOne({
			_id: `social_posts:${String(docs.servers?._id)}:message`,
		});
		expect(saved?.original).toBe(SERVERS_RAW);
		expect(saved?.fixed).toBe(SERVERS_FIXED);
		expect(saved?.docId).toEqual(docs.servers?._id);
		expect(await countBackups()).toEqual({
			profile_comments: 1,
			social_comments: 1,
			social_posts: 2,
		});
	});

	test("running it again changes nothing", async () => {
		const docs = await seed();
		await fixLegacyPostText({ apply: true });
		const first = await message(asModel(PostModel), docs.servers?._id);
		const again = await fixLegacyPostText({ apply: true });
		for (const counts of Object.values(again)) {
			expect(counts.pending).toBe(0);
			expect(counts.fixed).toBe(0);
		}
		const second = await message(asModel(PostModel), docs.servers?._id);
		expect(second).toEqual(first);
		expect(await backups().countDocuments()).toBe(4);
	});

	test("an edited post is left alone", async () => {
		const docs = await seed();
		await PostModel.updateOne(
			{ _id: docs.video?._id },
			{ $set: { legacyTextFixedAt: new Date(), message: "Edited \\n text" } }
		);
		const counts = await fixLegacyPostText({ apply: true });
		expect(counts.social_posts.pending).toBe(2);
		const video = await message(asModel(PostModel), docs.video?._id);
		expect(video.message).toBe("Edited \\n text");
		expect(await backups().countDocuments({ docId: docs.video?._id })).toBe(0);
	});

	test("a legacy row without a message is stamped, so nothing stays pending", async () => {
		const _id = new ObjectId();
		await CommentModel.collection.insertOne({
			_id,
			authorId: new ObjectId(),
			legacyId: 11,
			message: null,
			postId: new ObjectId(),
		});
		const counts = await fixLegacyPostText({ apply: true });
		expect(counts.social_comments.fixed).toBe(1);
		const stored = (await CommentModel.findById(_id).lean()) as Stored | null;
		expect(stored?.legacyTextFixedAt).toBeInstanceOf(Date);
		const again = await fixLegacyPostText({ apply: false });
		expect(again.social_comments.pending).toBe(0);
	});

	test("a run stopped after its backups resumes and keeps the first original", async () => {
		const docs = await seed();
		const id = `social_posts:${String(docs.servers?._id)}:message`;
		await backups().insertOne({
			_id: id,
			backedUpAt: new Date(),
			collection: "social_posts",
			docId: docs.servers?._id as mongoose.Types.ObjectId,
			field: "message",
			fixed: SERVERS_FIXED,
			original: SERVERS_RAW,
		});
		const counts = await fixLegacyPostText({ apply: true });
		expect(counts.social_posts.backedUp).toBe(1);
		expect(counts.social_posts.fixed).toBe(3);
		expect((await backups().findOne({ _id: id }))?.original).toBe(SERVERS_RAW);
		expect((await message(asModel(PostModel), docs.servers?._id)).message).toBe(
			SERVERS_FIXED
		);
	});
});
