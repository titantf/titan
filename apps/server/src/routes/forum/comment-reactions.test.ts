// Emote reactions on forum replies, over HTTP (#1235), and the rules they
// share with a thread's own: closed threads, notifications and blocks.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	ForumComment,
	ForumCommentList,
	ThreadDetail,
	ToggleReactionResponse,
} from "@hype/contracts/forum";

import { makeReply, makeThread } from "../../testing/staff-content-fixtures";
import {
	call,
	codeOf,
	db,
	getJson,
	makeUser,
	newId,
	oid,
	setUpCast,
	type TestUser,
	tearDown,
} from "../../testing/staff-content-harness";

const {
	BlockModel,
	EmoteModel,
	ForumCommentModel,
	ForumCommentReactionModel,
	ForumThreadModel,
	NotificationModel,
} = db;

const smile = newId();
const wave = newId();

let alice: TestUser;
let bob: TestUser;
let threadId: string;
let replyId: string;

beforeAll(async () => {
	const { admin } = await setUpCast();
	await ForumCommentReactionModel.syncIndexes();
	await EmoteModel.create(
		[
			{ id: smile, name: "smile" },
			{ id: wave, name: "wave" },
		].map(({ id, name }) => ({
			_id: oid(id),
			creatorId: oid(admin.id),
			image: `/emotes/${name}.png`,
			name,
			steamId: admin.steamId,
		}))
	);
}, 60_000);

// New ones for each test: reactions are rate limited per player.
beforeEach(async () => {
	[alice, bob] = await Promise.all([makeUser(), makeUser()]);
	threadId = await makeThread(alice);
	replyId = await makeReply(alice, threadId);
});

afterAll(tearDown, 60_000);

const react = (
	user: TestUser | null,
	id: string,
	{ emoteId = smile, reacted = true } = {}
) =>
	call("PUT", `/api/forum/comments/${id}/reactions`, user, {
		emoteId,
		reacted,
	});

/** Alice's own answer to the reply; returns its id. */
async function makeNested() {
	const nested = await ForumCommentModel.create({
		authorId: oid(alice.id),
		message: "under it",
		parentId: oid(replyId),
		steamId: alice.steamId,
		threadId: oid(threadId),
	});
	return String(nested._id);
}

const reactToThread = (user: TestUser, id: string, reacted = true) =>
	call("PUT", `/api/forum/threads/${id}/reactions`, user, {
		emoteId: smile,
		reacted,
	});

const answerOf = async (res: Response) => {
	expect(res.status).toBe(200);
	return (await res.json()) as ToggleReactionResponse;
};

const repliesFor = async (user: TestUser | null) =>
	(
		await getJson<ForumCommentList>(
			`/api/forum/threads/${threadId}/comments`,
			user
		)
	).items;

/** What a reply shows of its reactions: emote, count, the viewer's own. */
const shown = (reply: ForumComment | undefined) =>
	reply?.reactions?.map((r) => [r.emote.name, r.count, r.mine]);

/** The reactions `user` heard about, by reply id (null: the thread's own). */
const told = async (user: TestUser) =>
	(
		await NotificationModel.find({
			recipientId: oid(user.id),
			type: "forum.reaction",
		})
			.sort({ _id: 1 })
			.lean()
	).map((n) => (n.payload as { commentId?: string }).commentId ?? null);

const expectRefused = async (res: Response, status: number, code: string) => {
	expect(res.status).toBe(status);
	expect(await codeOf(res)).toBe(code);
};

describe("a reaction on a reply", () => {
	test("is added once, counted per emote, and taken back", async () => {
		const first = await answerOf(await react(bob, replyId));
		expect(first.reacted).toBe(true);
		expect(first.reward?.kind).toBe("forumReact");
		// Sent again: nothing changes and nothing is paid.
		const again = await answerOf(await react(bob, replyId));
		expect(again).toEqual({ ...first, reward: null });

		await answerOf(await react(alice, replyId));
		await answerOf(await react(alice, replyId, { emoteId: wave }));
		const [forBob] = await repliesFor(bob);
		expect(shown(forBob)).toEqual([
			["smile", 2, true],
			["wave", 1, false],
		]);
		expect(forBob?.reactions?.[0]?.reactors).toHaveLength(2);
		const [signedOut] = await repliesFor(null);
		expect(shown(signedOut)).toEqual([
			["smile", 2, false],
			["wave", 1, false],
		]);

		const off = await answerOf(await react(bob, replyId, { reacted: false }));
		expect(off).toMatchObject({ reacted: false, reward: null });
		expect(off.reactions.map((r) => [r.emote.name, r.count, r.mine])).toEqual([
			["smile", 1, false],
			["wave", 1, false],
		]);
	});

	test("shows on a reply under another one, and only there", async () => {
		const nested = await makeNested();
		await answerOf(await react(bob, nested));
		const [top] = await repliesFor(bob);
		expect(shown(top)).toEqual([]);
		expect(shown(top?.replies[0])).toEqual([["smile", 1, true]]);
	});

	test("does not count as a reaction on the thread", async () => {
		await answerOf(await react(bob, replyId));
		const { reactions, stats } = await getJson<ThreadDetail>(
			`/api/forum/threads/${threadId}`,
			bob
		);
		expect(reactions).toEqual([]);
		expect(stats.reactions).toBe(0);
	});

	test("needs a signed-in player, a real emote and a real reply", async () => {
		expect((await react(null, replyId)).status).toBe(401);
		await expectRefused(
			await react(bob, replyId, { emoteId: newId() }),
			400,
			"INVALID_EMOTE"
		);
		await expectRefused(await react(bob, newId()), 404, "COMMENT_NOT_FOUND");
	});

	test("with an emote that was deleted since is taken back (#6364)", async () => {
		const emoteId = newId();
		const toThread = (method: string, body: object) =>
			call(method, `/api/forum/threads/${threadId}/reactions`, bob, {
				emoteId,
				...body,
			});
		await EmoteModel.create({
			_id: oid(emoteId),
			creatorId: oid(alice.id),
			image: "/emotes/gone.png",
			name: "gone",
			steamId: alice.steamId,
		});
		await answerOf(await react(bob, replyId, { emoteId }));
		await answerOf(await toThread("PUT", { reacted: true }));
		await EmoteModel.deleteOne({ _id: oid(emoteId) });

		const gone = { reacted: false, reactions: [], reward: null };
		expect(
			await answerOf(await react(bob, replyId, { emoteId, reacted: false }))
		).toEqual(gone);
		expect(await answerOf(await toThread("POST", {}))).toEqual(gone);
		// Sent again with its state: still off.
		expect(await answerOf(await toThread("PUT", { reacted: false }))).toEqual(
			gone
		);
		const thread = await ForumThreadModel.findById(threadId).lean();
		expect(thread?.reactionCount).toBe(0);
		// Nobody adds it again.
		await expectRefused(
			await react(bob, replyId, { emoteId }),
			400,
			"INVALID_EMOTE"
		);
		await expectRefused(
			await toThread("PUT", { reacted: true }),
			400,
			"INVALID_EMOTE"
		);
	});

	test("is refused on a deleted reply and on what is under it", async () => {
		const nested = await makeNested();
		await ForumCommentModel.updateOne({ _id: replyId }, { deleted: 1 });
		for (const id of [replyId, nested]) {
			// biome-ignore lint/performance/noAwaitInLoops: one reply after the other
			await expectRefused(await react(bob, id), 404, "COMMENT_NOT_FOUND");
		}
	});
});

describe("a closed thread", () => {
	const closings = [
		{ code: "THREAD_LOCKED", fields: { locked: true }, name: "locked" },
		{
			code: "THREAD_ARCHIVED",
			fields: { archivedAt: new Date() },
			name: "archived",
		},
	];
	for (const { code, fields, name } of closings) {
		test(`${name}: shows its reactions and takes no change`, async () => {
			await answerOf(await react(bob, replyId));
			await answerOf(await reactToThread(bob, threadId));
			await ForumThreadModel.updateOne({ _id: threadId }, fields);

			const refused = [
				await react(alice, replyId),
				await react(bob, replyId, { reacted: false }),
				await reactToThread(alice, threadId),
				await reactToThread(bob, threadId, false),
			];
			for (const res of refused) {
				// biome-ignore lint/performance/noAwaitInLoops: one after the other
				await expectRefused(res, 403, code);
			}
			const [reply] = await repliesFor(bob);
			expect(shown(reply)).toEqual([["smile", 1, true]]);
			const detail = await getJson<ThreadDetail>(
				`/api/forum/threads/${threadId}`,
				bob
			);
			expect(detail.reactions.map((r) => r.count)).toEqual([1]);
			expect(detail.viewer.canComment).toBe(false);
		});
	}
});

describe("the author hears about a reaction", () => {
	test("once a day per player and reply, never about their own", async () => {
		await react(alice, replyId);
		expect(await told(alice)).toEqual([]);
		await react(bob, replyId);
		await react(bob, replyId, { emoteId: wave });
		await react(bob, replyId, { reacted: false });
		await react(bob, replyId);
		expect(await told(alice)).toEqual([replyId]);
		// The thread is told apart from its replies.
		await reactToThread(bob, threadId);
		await reactToThread(bob, threadId, false);
		await reactToThread(bob, threadId);
		expect(await told(alice)).toEqual([replyId, null]);
	});

	test("not in a thread they muted", async () => {
		const muted = await call(
			"PUT",
			`/api/forum/threads/${threadId}/notify-level`,
			alice,
			{ level: "muted" }
		);
		expect(muted.status).toBe(200);
		await answerOf(await react(bob, replyId));
		expect(await told(alice)).toEqual([]);
	});

	test("a player they blocked cannot react (#6345)", async () => {
		await BlockModel.create({
			blockedId: oid(bob.id),
			blockerId: oid(alice.id),
		});
		await expectRefused(await react(bob, replyId), 403, "BLOCKED");
		await expectRefused(await reactToThread(bob, threadId), 403, "BLOCKED");
		expect(await told(alice)).toEqual([]);
		// Their like still counts, and nobody hears of it.
		const like = await call("PUT", `/api/forum/comments/${replyId}/like`, bob, {
			liked: true,
		});
		expect(await like.json()).toMatchObject({ liked: true, likes: 1 });
		expect(
			await NotificationModel.countDocuments({
				recipientId: oid(alice.id),
				type: "forum.comment.like",
			})
		).toBe(0);
	});
});

describe("an emoji (#6344)", () => {
	test("is a reaction like an emote; what is no emoji is refused", async () => {
		const { reactions } = await answerOf(
			await react(bob, replyId, { emoteId: "👍🏽" })
		);
		expect(reactions.map((r) => [r.emote.id, r.emote.image, r.mine])).toEqual([
			["👍🏽", "", true],
		]);
		for (const emoteId of ["ok", "👍👍", "7", "❤️"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			const res = await react(bob, replyId, { emoteId });
			expect(res.status).toBe(400);
		}
	});
});

describe("the author's switch (#6345)", () => {
	const turn = (user: TestUser, allowReactions: boolean) =>
		call("PATCH", `/api/forum/threads/${threadId}/options`, user, {
			allowReactions,
		});
	const detail = () =>
		getJson<ThreadDetail>(`/api/forum/threads/${threadId}`, bob);

	test("on by default; off hides and refuses, on brings them back", async () => {
		await answerOf(await react(bob, replyId));
		await answerOf(await reactToThread(bob, threadId));
		expect((await detail()).viewer.canReact).toBe(true);

		expect((await turn(bob, false)).status).toBe(403);
		expect((await turn(alice, false)).status).toBe(200);
		const off = await detail();
		expect([off.reactions, off.stats.reactions, off.viewer.canReact]).toEqual([
			[],
			0,
			false,
		]);
		expect(off.thread.allowReactions).toBe(false);
		expect(shown((await repliesFor(bob))[0]) ?? []).toEqual([]);
		await expectRefused(await react(bob, replyId), 403, "REACTIONS_OFF");
		await expectRefused(
			await reactToThread(bob, threadId),
			403,
			"REACTIONS_OFF"
		);

		expect((await turn(alice, true)).status).toBe(200);
		expect((await detail()).reactions).toHaveLength(1);
		expect(shown((await repliesFor(bob))[0])).toEqual([["smile", 1, true]]);
		const row = await ForumThreadModel.findById(threadId).lean();
		expect(row?.allowReactions).toBeUndefined();
	});
});
