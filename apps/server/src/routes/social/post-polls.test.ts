// Polls in activity posts (#354) over HTTP: what a poll needs, one vote per
// player, who sees the votes and when, and the end of a poll.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { PollView } from "@hype/contracts/forum";
import { POLL_MAX_OPTIONS } from "@hype/contracts/polls";

import { makePost } from "../../testing/staff-content-fixtures";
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

const { GuildMemberModel, PollModel, PollVoteModel, PostModel } = db;

let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
	({ alice, bob } = await setUpCast());
}, 60_000);

afterAll(tearDown, 60_000);

interface Post {
	id: string;
	poll: PollView | null;
}

const NEW_POLL = { length: 0, options: ["red", "blue"], question: "Which?" };

/** Posts by a new player each time: a player may only post a few a minute. */
const send = async (poll: unknown) =>
	call("POST", "/api/social/posts", await makeUser(), {
		content: "Vote please",
		poll,
	});

async function postWithPoll(part: Partial<typeof NEW_POLL> = {}) {
	const res = await send({ ...NEW_POLL, ...part });
	expect(res.ok).toBe(true);
	const { post } = (await res.json()) as { post: Post };
	const poll = post.poll as PollView;
	return { id: post.id, options: poll.options.map((o) => o.id), poll };
}

const vote = (user: TestUser | null, id: string, optionId?: string) =>
	call("POST", `/api/social/posts/${id}/poll/vote`, user, { optionId });

const read = async (id: string, user: TestUser | null) =>
	(await getJson<{ post: Post }>(`/api/social/posts/${id}`, user)).post.poll;

/** The poll began two hours ago. */
const age = (poll: PollView) =>
	PollModel.collection.updateOne(
		{ _id: oid(poll.id) },
		{ $set: { createdAt: new Date(Date.now() - 2 * 3_600_000) } }
	);

describe("a new poll", () => {
	test("is stored with its options in order, open and without votes", async () => {
		const { id, poll } = await postWithPoll({
			options: [" red ", "", "blue"],
		});
		expect(poll).toMatchObject({
			expired: false,
			expiresAt: null,
			myVote: null,
			question: "Which?",
			totalVotes: 0,
		});
		expect(poll.options.map((o) => o.name)).toEqual(["red", "blue"]);
		const doc = await PostModel.findById(id).lean();
		expect(String(doc?.pollId)).toBe(poll.id);
	});

	test("one that can't work is refused, and so is its post", async () => {
		const before = await PostModel.countDocuments();
		for (const bad of [
			{ ...NEW_POLL, options: ["only one"] },
			{ ...NEW_POLL, options: ["one", "  "] },
			{
				...NEW_POLL,
				options: Array.from({ length: POLL_MAX_OPTIONS + 1 }, String),
			},
			{ ...NEW_POLL, question: " " },
			{ ...NEW_POLL, length: 7 },
			{ ...NEW_POLL, options: ["red", " red"] },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			expect((await send(bad)).status).toBe(400);
		}
		expect(await PostModel.countDocuments()).toBe(before);
	});

	test("a post without one has none, and takes no votes", async () => {
		const id = await makePost(alice);
		expect(await read(id, bob)).toBeNull();
		const res = await vote(bob, id, newId());
		expect(res.status).toBe(404);
		expect(await codeOf(res)).toBe("NO_POLL");
	});
});

describe("voting", () => {
	test("once, and only those who voted see the votes", async () => {
		const { id, options } = await postWithPoll();
		expect((await vote(null, id, options[0])).status).toBe(401);
		const res = await vote(alice, id, options[1]);
		expect(res.status).toBe(200);
		const mine = (await res.json()) as PollView;
		expect(mine.myVote).toBe(options[1] ?? "");
		expect(mine.options.map((o) => o.votes)).toEqual([0, 1]);
		expect(mine.resultsHidden).toBeUndefined();
		expect(await read(id, alice)).toEqual(mine);

		for (const user of [bob, null]) {
			// biome-ignore lint/performance/noAwaitInLoops: one read per case
			const seen = await read(id, user);
			expect(seen).toMatchObject({
				myVote: null,
				resultsHidden: true,
				totalVotes: 1,
			});
			expect(seen?.options.map((o) => o.votes)).toEqual([0, 0]);
		}

		const again = await vote(alice, id, options[0]);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_VOTED");
		expect((await read(id, alice))?.myVote).toBe(options[1] ?? "");
	});

	test("two votes at the same moment count once", async () => {
		const { id, options, poll } = await postWithPoll();
		const answers = await Promise.all(
			options.map((option) => vote(bob, id, option))
		);
		expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
		expect(await PollVoteModel.countDocuments({ pollId: oid(poll.id) })).toBe(
			1
		);
	});

	test("an option of another poll is refused", async () => {
		const [one, other] = await Promise.all([postWithPoll(), postWithPoll()]);
		const res = await vote(alice, one.id, other.options[0]);
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("INVALID_OPTION");
	});

	test("after the end nobody votes, and everyone sees the votes", async () => {
		const { id, options, poll } = await postWithPoll({ length: 3600 });
		expect(poll.expiresAt).not.toBeNull();
		expect((await vote(alice, id, options[0])).status).toBe(200);
		await age(poll);
		const late = await vote(bob, id, options[1]);
		expect(late.status).toBe(400);
		expect(await codeOf(late)).toBe("POLL_EXPIRED");
		const seen = await read(id, null);
		expect(seen).toMatchObject({ expired: true, totalVotes: 1 });
		expect(seen?.options.map((o) => o.votes)).toEqual([1, 0]);
		expect(seen?.resultsHidden).toBeUndefined();
	});

	test("the poll of a guild-only post is for its members", async () => {
		const { id, options } = await postWithPoll();
		const guildId = oid(newId());
		await PostModel.updateOne(
			{ _id: id },
			{ $set: { guildId, guildOnly: true } }
		);
		await GuildMemberModel.create({ guildId, userId: oid(alice.id) });
		expect((await vote(bob, id, options[0])).status).toBe(404);
		expect((await vote(alice, id, options[0])).status).toBe(200);
	});
});
