// A row of the bell that stands for many likes is read whole (#5822).
import { describe, expect, test } from "bun:test";

import {
	bell,
	call,
	db,
	makePlayer,
	type Player,
	setupPushDatabase,
} from "../push/testing/browsers";

const { mongoose, NotificationModel } = db;

setupPushDatabase();

const START = Date.UTC(2026, 11, 1);
const newId = () => String(new mongoose.Types.ObjectId());

/** Likes of one post, a minute apart; their ids, oldest first. */
async function likes(player: Player, postId: string, count: number) {
	const rows = await NotificationModel.insertMany(
		Array.from({ length: count }, (_, i) => ({
			category: "activity" as const,
			createdAt: new Date(START + i * 60_000),
			message: `Player ${i} liked your post: "Nice map"`,
			payload: { href: `/activity/${postId}`, postId, targetId: postId },
			recipientId: player.id,
			title: "New Like",
			type: "social.like",
		}))
	);
	return rows.map((row) => String(row._id));
}

const mark = async (player: Player, body: Record<string, unknown>) => {
	const res = await call("POST", "/api/core/notifications/read", player, body);
	expect(res.status).toBe(200);
	return ((await res.json()) as { updated: number }).updated;
};

const unread = async (player: Player) =>
	(
		await NotificationModel.find({ read: false, recipientId: player.id })
			.sort({ createdAt: 1 })
			.lean()
	).map((row) => String(row._id));

describe("POST /api/core/notifications/read with `row`", () => {
	test("reads the older likes of the same post, not a newer one", async () => {
		const player = await makePlayer();
		const ids = await likes(player, newId(), 30);
		// The bell showed the newest 24 but one, which came later.
		expect(await mark(player, { ids: ids.slice(5, 29), row: true })).toBe(29);
		expect(await unread(player)).toEqual(ids.slice(29));
	});

	test("reads the older reposts of the same post", async () => {
		const player = await makePlayer();
		const [postId, otherId] = [newId(), newId()];
		const rows = await NotificationModel.insertMany(
			[postId, postId, otherId].map((id, i) => ({
				category: "activity" as const,
				createdAt: new Date(START + i * 60_000),
				message: `Player ${i} reposted your post.`,
				payload: { href: `/activity/${id}`, postId: id, targetId: id },
				recipientId: player.id,
				title: "New Repost",
				type: "social.repost",
			}))
		);
		const [, newest, other] = rows.map((row) => String(row._id));
		expect(await mark(player, { ids: [newest], row: true })).toBe(2);
		expect(await unread(player)).toEqual([String(other)]);
	});

	test("leaves other posts, other kinds and other players alone", async () => {
		const [player, stranger] = [await makePlayer(), await makePlayer()];
		const postId = newId();
		const [first, second] = await likes(player, postId, 2);
		const [other] = await likes(player, newId(), 1);
		const [foreign] = await likes(stranger, postId, 1);
		const trade = await bell(player);
		expect(await mark(player, { ids: [second], row: true })).toBe(2);
		const left = await unread(player);
		expect(left).not.toContain(first);
		expect(left.sort()).toEqual([other, trade].map(String).sort());
		expect(await unread(stranger)).toEqual([String(foreign)]);
	});

	test("a thread's reactions and those of a reply under it stay apart", async () => {
		const player = await makePlayer();
		const threadId = newId();
		const reaction = async (commentId?: string) =>
			String(
				(
					await NotificationModel.create({
						category: "forum",
						createdAt: new Date(START),
						message: "Ana reacted to your thread",
						payload: { commentId, href: `/forum/thread/${threadId}`, threadId },
						recipientId: player.id,
						title: "New Reaction",
						type: "forum.reaction",
					})
				)._id
			);
		const one = await reaction();
		await reaction();
		const reply = await reaction(newId());
		expect(await mark(player, { ids: [one], row: true })).toBe(2);
		expect(await unread(player)).toEqual([reply]);
	});

	test("without it, and for unread again, only the given ones", async () => {
		const player = await makePlayer();
		const ids = await likes(player, newId(), 3);
		expect(await mark(player, { ids: ids.slice(2) })).toBe(1);
		expect(await unread(player)).toEqual(ids.slice(0, 2));
		expect(await mark(player, { ids, row: true })).toBe(2);
		expect(
			await mark(player, { ids: ids.slice(2), read: false, row: true })
		).toBe(1);
		expect(await unread(player)).toEqual(ids.slice(2));
	});
});
