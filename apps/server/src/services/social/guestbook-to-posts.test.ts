// #1552: guestbook entries become posts. The copy keeps ids, authors, dates
// and removals, is safe to repeat, and never touches the old rows; the
// catch-up carries over the gap without undoing what players did after the
// switch. Reads that do not ask for guestbook posts never see one.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	GuestbookPostModel,
	mongoose,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { compareGuestbook, moveGuestbook } from "./guestbook-to-posts";

setupTestDb("guestbook-to-posts");
beforeEach(clearTestDatabase);

const id = () => new mongoose.Types.ObjectId();
const oldEntries = () => mongoose.connection.collection("profile_comments");
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));
const NOTHING = { added: 0, changed: 0 };
const copy = () => moveGuestbook({ mode: "copy" }, true);
const row = (_id: mongoose.Types.ObjectId) =>
	GuestbookPostModel.findById(_id).lean();

async function seed() {
	const [writer, owner] = [id(), id()];
	const post = await PostModel.create({
		authorId: writer,
		legacyId: 7,
		message: "post",
	});
	const entry = {
		_id: id(),
		authorId: writer,
		authorSteamId: "76561198000000001",
		createdAt: at(1),
		deleted: 0,
		legacyId: 7,
		legacyTextFixedAt: at(9),
		message: "nice profile",
		targetId: owner,
		targetSteamId: "76561198000000002",
	};
	const gone = {
		_id: id(),
		authorId: writer,
		createdAt: at(3),
		deleted: 2,
		deletedAt: at(4),
		deletedReason: "spam",
		message: "gone",
		targetId: owner,
	};
	await oldEntries().insertMany([entry, gone]);
	return { entry, gone, owner, post, writer };
}

describe("copy", () => {
	test("a dry run writes nothing", async () => {
		await seed();
		expect(await moveGuestbook({ mode: "copy" }, false)).toEqual({
			added: 2,
			changed: 0,
		});
		expect((await compareGuestbook()).posts.rows).toBe(0);
	});

	test("keeps ids, authors, dates and removals; a second run finds nothing", async () => {
		const { entry, gone, owner, post, writer } = await seed();
		const before = await oldEntries().find().sort({ _id: 1 }).toArray();
		expect(await copy()).toEqual({ added: 2, changed: 0 });
		expect(await copy()).toEqual(NOTHING);

		const { entries, posts } = await compareGuestbook();
		expect(posts).toEqual(entries);
		expect(posts).toEqual({
			authors: 1,
			guestbooks: 1,
			removed: 1,
			rows: 2,
			visible: 1,
		});
		const moved = await row(entry._id);
		expect(moved).toMatchObject({
			authorId: writer,
			authorSteamId: entry.authorSteamId,
			commentCount: 0,
			createdAt: at(1),
			guestbookOfId: owner,
			kind: "user",
			legacyWallId: 7,
			likeCount: 0,
			message: "nice profile",
		});
		expect(moved?.legacyId).toBeUndefined();
		expect(await row(gone._id)).toMatchObject({
			deleted: 2,
			deletedAt: at(4),
			deletedReason: "spam",
		});
		// The old rows and the post stay as they were.
		expect(await oldEntries().find().sort({ _id: 1 }).toArray()).toEqual(
			before
		);
		expect((await PostModel.findById(post._id).lean())?.legacyId).toBe(7);
	});

	test("guestbook posts stay out of every read that does not ask for them", async () => {
		const { entry, post } = await seed();
		await copy();
		expect(await PostModel.countDocuments({})).toBe(1);
		expect(await PostModel.findById(entry._id).lean()).toBeNull();
		expect(await PostModel.distinct("_id")).toEqual([post._id]);
		expect(
			await PostModel.find({}, null, {
				...WITH_GUILD_ONLY,
				...WITH_REPLIES,
			}).lean()
		).toHaveLength(1);
		expect(await PostModel.aggregate([{ $match: {} }])).toHaveLength(1);
		expect(await PostModel.find({}, null, WITH_GUESTBOOK).lean()).toHaveLength(
			3
		);
		expect(await GuestbookPostModel.countDocuments({})).toBe(2);
		expect(await GuestbookPostModel.findById(post._id).lean()).toBeNull();
	});

	test("a later run follows new entries, removals and restores", async () => {
		const { entry, gone, owner, writer } = await seed();
		await copy();
		await oldEntries().updateOne(
			{ _id: entry._id },
			{ $set: { deleted: 1, deletedAt: at(20) } }
		);
		await oldEntries().updateOne(
			{ _id: gone._id },
			{ $set: { deleted: 0 }, $unset: { deletedAt: "", deletedReason: "" } }
		);
		await oldEntries().insertOne({
			authorId: writer,
			createdAt: at(21),
			deleted: 0,
			message: "again",
			targetId: owner,
		});
		expect(await copy()).toEqual({ added: 1, changed: 2 });
		expect((await row(entry._id))?.deleted).toBe(1);
		const restored = await row(gone._id);
		expect(restored?.deleted).toBe(0);
		expect(restored?.deletedAt).toBeUndefined();
		expect(await copy()).toEqual(NOTHING);
	});
});

describe("catch-up after the switch", () => {
	const since = at(30);
	const catchUp = () => moveGuestbook({ mode: "catch-up", since }, true);

	test("carries over the gap and keeps what players did on the new side", async () => {
		const { entry, gone, owner, writer } = await seed();
		const second = { ...entry, _id: id(), legacyId: 8, message: "second" };
		await oldEntries().insertOne(second);
		await copy();
		// In the gap, still on the old side.
		const late = {
			_id: id(),
			authorId: writer,
			createdAt: at(31),
			deleted: 0,
			message: "late",
			targetId: owner,
		};
		await oldEntries().insertOne(late);
		await oldEntries().updateOne(
			{ _id: second._id },
			{ $set: { deleted: 1, deletedAt: at(32) } }
		);
		// After the switch, on the new side.
		await GuestbookPostModel.updateOne(
			{ _id: entry._id },
			{ $set: { commentCount: 2, editedAt: at(40), message: "new text" } }
		);
		await GuestbookPostModel.updateOne(
			{ _id: gone._id },
			{ $set: { deletedAt: at(41), deletedReason: "still spam" } }
		);
		const fresh = await GuestbookPostModel.create({
			authorId: writer,
			guestbookOfId: owner,
			message: "written after the switch",
		});

		expect(await catchUp()).toEqual({ added: 1, changed: 1 });
		expect(await row(entry._id)).toMatchObject({
			commentCount: 2,
			message: "new text",
		});
		expect((await row(gone._id))?.deletedReason).toBe("still spam");
		expect((await row(second._id))?.deleted).toBe(1);
		expect((await row(late._id))?.message).toBe("late");
		expect(await catchUp()).toEqual(NOTHING);
		// A post without an old row is not part of the comparison.
		const { entries, posts } = await compareGuestbook();
		expect(posts).toEqual(entries);
		expect(await row(fresh._id)).not.toBeNull();
	});
});
