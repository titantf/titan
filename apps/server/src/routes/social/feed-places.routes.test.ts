// Where a player stopped reading the feed, over HTTP (#6991): GET and PUT
// /api/social/feed/places, and GET /api/social/feed?at= to go on from there.
import { beforeEach, expect, test } from "bun:test";

import type { FeedPost } from "../../services/social/posts";
import {
	callApi,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "../guilds-test-kit";

const { FeedPlacesModel, ForumThreadModel, PostModel, mongoose } = db;

registerGuildTestDb();

const PLACES = "/api/social/feed/places";
const DAY = 86_400_000;
const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
/** A place that was saved `minutes` ago. */
const place = (minutes: number) => ({
	savedAt: ago(minutes * 60_000),
	seen: ago((minutes + 10) * 60_000),
	stop: ago((minutes + 90) * 60_000),
});

const save = async (user: TestUser | null, body: unknown) => {
	const res = await callApi("PUT", PLACES, user, { body });
	return {
		body: (await res.json()) as Record<string, { savedAt: string }>,
		status: res.status,
	};
};
const kept = async (user: TestUser) =>
	(await callApi("GET", PLACES, user)).json();

beforeEach(async () => {
	await Promise.all([
		FeedPlacesModel.deleteMany({}),
		ForumThreadModel.deleteMany({}),
		PostModel.deleteMany({}),
	]);
});

test("a place is the account's: signed out there is none", async () => {
	expect((await callApi("GET", PLACES, null)).status).toBe(401);
	expect((await save(null, { all: place(5) })).status).toBe(401);
});

test("each list has its own, and only its player sees it", async () => {
	const [reader, other] = await Promise.all([makeUser(), makeUser()]);
	expect(await kept(reader)).toEqual({});
	const all = place(9);
	const news = place(5);
	expect(await save(reader, { all })).toEqual({ body: { all }, status: 200 });
	expect((await save(reader, { news })).body).toEqual({ all, news });
	expect(await kept(reader)).toEqual({ all, news });
	expect(await kept(other)).toEqual({});
});

test("the later of two devices counts", async () => {
	const reader = await makeUser();
	const later = place(5);
	await save(reader, { all: later });
	expect((await save(reader, { all: place(20) })).body).toEqual({ all: later });
	const latest = place(1);
	expect((await save(reader, { all: latest })).body).toEqual({ all: latest });
});

test("a clock that runs ahead does not hold its place", async () => {
	const reader = await makeUser();
	const ahead = { ...place(5), savedAt: ago(-DAY) };
	const { body } = await save(reader, { all: ahead });
	expect(Date.parse(body.all?.savedAt ?? "")).toBeLessThanOrEqual(Date.now());
});

test("a place older than 30 days is gone", async () => {
	const reader = await makeUser();
	const old = { ...place(5), savedAt: ago(31 * DAY) };
	expect((await save(reader, { all: old })).body).toEqual({});
});

test("anything else is turned away", async () => {
	const reader = await makeUser();
	const answers = await Promise.all(
		[
			{ foryou: place(5) },
			{ all: { ...place(5), stop: "yesterday" } },
			{ all: { savedAt: ago(0) } },
		].map((body) => save(reader, body))
	);
	expect(answers.map(({ status }) => status)).toEqual([400, 400, 400]);
	expect(await kept(reader)).toEqual({});
});

test("the list goes on from a moment: posts and threads of it and older", async () => {
	const author = await makeUser();
	const times = [1, 2, 3, 4].map((hours) => new Date(NOW - hours * 3_600_000));
	const posts = await Promise.all(
		times.map((createdAt) =>
			PostModel.create({ createdAt, kind: "user" as const, message: "A post" })
		)
	);
	const [newer, older] = await ForumThreadModel.create(
		[1.5, 2.5].map((hours) => ({
			authorId: new mongoose.Types.ObjectId(author.id),
			createdAt: new Date(NOW - hours * 3_600_000),
			message: "Hello",
			steamId: author.steamId,
			title: "A thread",
		}))
	);
	const read = async (query: string) => {
		const res = await callApi(
			"GET",
			`/api/social/feed?scope=all${query}`,
			null
		);
		expect(res.status).toBe(200);
		const page = (await res.json()) as {
			items: FeedPost[];
			threads: { id: string }[];
		};
		return {
			posts: page.items.map(({ id }) => id),
			threads: page.threads.map(({ id }) => id),
		};
	};
	const ids = posts.map(({ _id }) => String(_id));
	expect(await read("")).toEqual({
		posts: ids,
		threads: [String(newer?._id), String(older?._id)],
	});
	const from = await read(`&at=${times[1]?.toISOString()}`);
	expect(from).toEqual({ posts: ids.slice(1), threads: [String(older?._id)] });
	// Between two posts: the next older one is first.
	const between = new Date(NOW - 2.2 * 3_600_000).toISOString();
	expect((await read(`&at=${between}`)).posts).toEqual(ids.slice(2));
	expect(
		(await callApi("GET", "/api/social/feed?at=yesterday", null)).status
	).toBe(400);
});
