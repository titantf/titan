// HTTP checks of /api/social/drafts (#240): only the writer reaches a draft,
// saving twice keeps one, a guestbook draft keeps whose guestbook it is, the
// limit, what happens to the pictures, and account deletion and export.
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import type { MediaUpload } from "@hype/contracts/media-uploads";
import {
	type PostDraftInput,
	postDraftListSchema,
	postDraftRemovedSchema,
	postDraftSchema,
} from "@hype/contracts/post-drafts";
import {
	COMMENT_DRAFT_MAX,
	DRAFT_TEXT_MAX,
	POST_DRAFT_MAX,
	POST_DRAFT_PICTURES_MAX,
	POST_DRAFTS_PATH,
} from "@hype/contracts/social-limits";

import {
	app,
	db,
	expectError,
	keyOf,
	makeUser,
	ORIGIN,
	objects,
	registerMediaUploadSuite,
	type SessionUser,
	uploaded,
} from "../../services/media/testing/kit";
import { png } from "../../services/page-background/testing/pictures";

const { eraseAccount } = await import(
	"../../services/core/account-data/delete"
);
const { buildAccountExport } = await import(
	"../../services/core/account-data/export"
);

registerMediaUploadSuite();

const DRAFTS = "social_post_drafts";
const oid = (id: string) => new db.mongoose.Types.ObjectId(id);

const send = async (
	method: string,
	path: string,
	user: SessionUser | null,
	body?: unknown
): Promise<Response> =>
	await app.request(`${POST_DRAFTS_PATH}${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(user ? { cookie: user.cookie } : {}),
		},
		method,
	});

const draftOf = (over: Partial<PostDraftInput> = {}): PostDraftInput => ({
	cardOff: null,
	guestbookSteamId: null,
	pictures: [],
	text: "half a thought",
	...over,
});

const save = (
	user: SessionUser | null,
	id: string,
	over: Partial<PostDraftInput> = {}
) => send("PUT", `/${id}`, user, draftOf(over));

async function saved(
	user: SessionUser,
	id: string,
	over: Partial<PostDraftInput> = {}
) {
	const res = await save(user, id, over);
	expect(res.status).toBe(200);
	return postDraftSchema.parse(await res.json());
}

async function listed(user: SessionUser, path = "") {
	const res = await send("GET", path, user);
	expect(res.status).toBe(200);
	return postDraftListSchema.parse(await res.json()).items;
}

async function removed(user: SessionUser, path: string) {
	const res = await send("DELETE", path, user);
	expect(res.status).toBe(200);
	expect(postDraftRemovedSchema.parse(await res.json())).toEqual({
		removed: true,
	});
}

const stored = (picture: MediaUpload) => objects.has(keyOf(picture));

describe("saving", () => {
	test("a second save updates the same draft; the last saved is first", async () => {
		const user = await makeUser();
		const [first, second] = [randomUUID(), randomUUID()];
		const made = await saved(user, first, { text: "  one\n" });
		expect(made).toMatchObject({
			cardOff: null,
			guestbook: null,
			id: first,
			pictures: [],
			text: "  one\n",
		});
		await saved(user, second, { text: "two" });
		expect((await listed(user)).map((d) => d.id)).toEqual([second, first]);
		const link = "https://example.com/news";
		await saved(user, first, { cardOff: link, text: "one, longer" });
		const items = await listed(user);
		expect(items.map((d) => d.id)).toEqual([first, second]);
		expect(items[0]).toMatchObject({ cardOff: link, text: "one, longer" });
	});

	test("the same first save sent twice at once makes one draft", async () => {
		const user = await makeUser();
		const id = randomUUID();
		const answers = await Promise.all([save(user, id), save(user, id)]);
		expect(answers.map((res) => res.status)).toEqual([200, 200]);
		expect(await listed(user)).toHaveLength(1);
	});

	test("a guestbook draft keeps whose guestbook it is for", async () => {
		const user = await makeUser();
		const owner = await makeUser();
		const id = randomUUID();
		const guestbook = { name: owner.name, steamId: owner.steamId };
		const made = await saved(user, id, { guestbookSteamId: owner.steamId });
		expect(made.guestbook).toEqual(guestbook);
		expect((await listed(user))[0]?.guestbook).toEqual(guestbook);
		// Still a guestbook draft once that player is gone.
		await db.ProfileModel.deleteOne({ userId: owner.id });
		await db.UserModel.deleteOne({ _id: owner.id });
		expect((await listed(user))[0]?.guestbook?.steamId).toBe("");
		await expectError(
			await save(user, id, { guestbookSteamId: owner.steamId }),
			404,
			"PLAYER_NOT_FOUND"
		);
	});

	test("a draft keeps who may read, answer and react to the post", async () => {
		const user = await makeUser();
		const id = randomUUID();
		const options = {
			allowReactions: true,
			approveReplies: true,
			audience: "guild",
			replyAudience: "followers",
		} as const;
		expect(await saved(user, id, options)).toMatchObject(options);
		expect((await listed(user))[0]).toMatchObject(options);
		for (const replyAudience of ["friends", "guild"] as const) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: one draft, saved twice in order
				await saved(user, id, { ...options, replyAudience })
			).toMatchObject({ replyAudience });
		}
		// Left out, or a row from before the options: the defaults.
		const open = {
			allowReactions: false,
			approveReplies: false,
			audience: "public",
			replyAudience: "anyone",
		};
		expect(await saved(user, id)).toMatchObject(open);
		await db.PostDraftModel.collection.updateOne(
			{ userId: oid(user.id) },
			{
				$unset: {
					allowReactions: 1,
					approveReplies: 1,
					audience: 1,
					replyAudience: 1,
				},
			}
		);
		expect((await listed(user))[0]).toMatchObject(open);
	});

	test("what is refused: nothing in it, too much, a bad id or address", async () => {
		const user = await makeUser();
		const id = randomUUID();
		const url = "https://example.com/a.png";
		const refused = await Promise.all([
			save(user, id, { text: "  \n" }),
			save(user, id, { text: "x".repeat(DRAFT_TEXT_MAX + 1) }),
			save(user, id, { pictures: ["not an address"] }),
			save(user, id, {
				pictures: Array.from(
					{ length: POST_DRAFT_PICTURES_MAX + 1 },
					() => url
				),
			}),
			save(user, "not-a-uuid"),
		]);
		expect(refused.map((res) => res.status)).toEqual([400, 400, 400, 400, 400]);
		expect(await listed(user)).toEqual([]);
		// Pictures alone are enough.
		const made = await saved(user, id, { pictures: [url], text: "" });
		expect(made).toMatchObject({ pictures: [url], text: "" });
	});

	test("the limit: a new draft is refused, a saved one can still change", async () => {
		const user = await makeUser();
		const ids = Array.from({ length: POST_DRAFT_MAX }, () => randomUUID());
		await db.PostDraftModel.insertMany(
			ids.map((_id) => ({ _id, text: "kept", userId: oid(user.id) }))
		);
		await expectError(await save(user, randomUUID()), 409, "DRAFT_LIMIT");
		await saved(user, ids[0] ?? "", { text: "changed" });
		expect(await listed(user)).toHaveLength(POST_DRAFT_MAX);
	});
});

describe("the boxes of the site", () => {
	const ids = (items: { id: string }[]) => items.map((draft) => draft.id);

	test("a comment comes back to its box and is in no list", async () => {
		const user = await makeUser();
		const id = randomUUID();
		const place = {
			box: "comments:64b0c0c0c0c0c0c0c0c0c0c0",
			kind: "comment",
			replyTo: "64b0c0c0c0c0c0c0c0c0c0c1",
		} as const;
		expect(await saved(user, id, place)).toMatchObject(place);
		expect((await listed(user, "/boxes"))[0]).toMatchObject({ id, ...place });
		expect(await listed(user)).toEqual([]);
		expect(await listed(user, "?kind=thread")).toEqual([]);
		// Posted: it is gone from the box.
		await removed(user, `/${id}?posted=1`);
		expect(await listed(user, "/boxes")).toEqual([]);
	});

	test("a thread keeps its title, tags and poll, with or without text", async () => {
		const user = await makeUser();
		const id = randomUUID();
		const thread = {
			locked: false,
			pinned: false,
			poll: { length: 7, options: ["Yes", ""], question: "Well?" },
			tagIds: ["64b0c0c0c0c0c0c0c0c0c0c0"],
			title: "A title",
		};
		await saved(user, id, {
			box: "forum:new",
			kind: "thread",
			text: "",
			thread,
		});
		expect((await listed(user, "?kind=thread"))[0]).toMatchObject({
			box: "forum:new",
			id,
			kind: "thread",
			thread,
		});
		expect(await listed(user)).toEqual([]);
		// Tags alone are nothing to keep.
		const bare = { ...thread, poll: null, title: " " };
		const refused = await save(user, randomUUID(), {
			kind: "thread",
			text: "",
			thread: bare,
		});
		expect(refused.status).toBe(400);
	});

	test("Save draft takes a post out of its box, into the list", async () => {
		const user = await makeUser();
		const id = randomUUID();
		await saved(user, id, { box: "home" });
		expect(ids(await listed(user, "/boxes"))).toEqual([id]);
		await saved(user, id, { box: null });
		expect(await listed(user, "/boxes")).toEqual([]);
		expect(ids(await listed(user))).toEqual([id]);
		const odd = await save(user, id, { box: "<b>" });
		expect(odd.status).toBe(400);
	});

	test("comments never fill the list up: the oldest one goes", async () => {
		const user = await makeUser();
		const old = Array.from({ length: COMMENT_DRAFT_MAX }, () => randomUUID());
		await db.PostDraftModel.insertMany(
			old.map((_id, index) => ({
				_id,
				box: `comments:${index}`,
				kind: "comment",
				text: "kept",
				updatedAt: new Date(1_700_000_000_000 + index),
				userId: oid(user.id),
			}))
		);
		const id = randomUUID();
		await saved(user, id, { box: "comments:new", kind: "comment" });
		const kept = ids(await listed(user, "/boxes"));
		expect(kept).toHaveLength(COMMENT_DRAFT_MAX);
		expect(kept[0]).toBe(id);
		expect(kept).not.toContain(old[0] ?? "");
		await saved(user, randomUUID());
	});
});

describe("only the writer", () => {
	test("signed out: 401 everywhere", async () => {
		const id = randomUUID();
		await expectError(await send("GET", "", null), 401, "UNAUTHORIZED");
		await expectError(await send("GET", "/boxes", null), 401, "UNAUTHORIZED");
		await expectError(await save(null, id), 401, "UNAUTHORIZED");
		await expectError(
			await send("DELETE", `/${id}`, null),
			401,
			"UNAUTHORIZED"
		);
	});

	test("another player, staff included, cannot read, change or delete it", async () => {
		const user = await makeUser();
		const id = randomUUID();
		await saved(user, id, { box: "home", text: "mine" });
		const others = await Promise.all([makeUser(), makeUser("admin")]);
		await Promise.all(
			others.map(async (other) => {
				expect(await listed(other)).toEqual([]);
				expect(await listed(other, "/boxes")).toEqual([]);
				await expectError(
					await save(other, id, { text: "theirs" }),
					404,
					"NOT_FOUND"
				);
				await removed(other, `/${id}`);
			})
		);
		expect((await listed(user)).map((d) => d.text)).toEqual(["mine"]);
	});
});

describe("a save that takes a picture out", () => {
	test("removes the upload, unless something else uses it", async () => {
		const user = await makeUser();
		const [stays, goes, shared] = [
			await uploaded(user, png(24, 24)),
			await uploaded(user, png(25, 25)),
			await uploaded(user, png(26, 26)),
		];
		await saved(user, randomUUID(), { pictures: [shared.url] });
		const id = randomUUID();
		await saved(user, id, { pictures: [stays.url, goes.url, shared.url] });
		const made = await saved(user, id, { pictures: [stays.url] });
		expect(made.pictures).toEqual([stays.url]);
		expect([stays, goes, shared].map(stored)).toEqual([true, false, true]);
	});

	test("a refused save removes nothing", async () => {
		const user = await makeUser();
		const other = await makeUser();
		const picture = await uploaded(user, png(24, 24));
		const id = randomUUID();
		await saved(user, id, { pictures: [picture.url] });
		const refused = await Promise.all([
			save(user, id, { text: "" }),
			save(user, id, { guestbookSteamId: "76561190000000001" }),
			save(other, id),
		]);
		expect(refused.map((res) => res.status)).toEqual([400, 404, 404]);
		expect(stored(picture)).toBe(true);
		expect((await listed(user))[0]?.pictures).toEqual([picture.url]);
	});
});

describe("deleting", () => {
	test("twice is fine, and its picture goes with it", async () => {
		const user = await makeUser();
		const picture = await uploaded(user, png(24, 24));
		const id = randomUUID();
		await saved(user, id, { pictures: [picture.url] });
		await removed(user, `/${id}`);
		expect(await listed(user)).toEqual([]);
		expect(stored(picture)).toBe(false);
		await removed(user, `/${id}`);
	});

	test("posted=1 keeps the pictures", async () => {
		const user = await makeUser();
		const picture = await uploaded(user, png(24, 24));
		const id = randomUUID();
		await saved(user, id, { pictures: [picture.url] });
		await removed(user, `/${id}?posted=1`);
		expect(await listed(user)).toEqual([]);
		expect(stored(picture)).toBe(true);
	});

	test("a picture used in a post, another draft or not theirs stays", async () => {
		const user = await makeUser();
		const other = await makeUser();
		const [posted, shared, theirs] = [
			await uploaded(user, png(24, 24)),
			await uploaded(user, png(25, 25)),
			await uploaded(other, png(26, 26)),
		];
		await db.PostModel.collection.insertOne({
			authorId: oid(user.id),
			createdAt: new Date(),
			kind: "user",
			message: `look ![](${posted.url})`,
		});
		await saved(user, randomUUID(), { pictures: [shared.url] });
		const id = randomUUID();
		await saved(user, id, { pictures: [posted.url, shared.url, theirs.url] });
		await removed(user, `/${id}`);
		expect([posted, shared, theirs].map(stored)).toEqual([true, true, true]);
	});
});

describe("account data", () => {
	const account = (user: SessionUser) => ({
		createdAt: null,
		name: user.name,
		role: "user",
		steamId: user.steamId,
		userId: user.id,
	});

	test("the writer's export has the draft, the guestbook owner's does not", async () => {
		const user = await makeUser();
		const owner = await makeUser();
		await saved(user, randomUUID(), {
			guestbookSteamId: owner.steamId,
			text: "a secret surprise",
		});
		const [mine, theirs] = await Promise.all([
			buildAccountExport(account(user)),
			buildAccountExport(account(owner)),
		]);
		expect(JSON.stringify(mine.collections[DRAFTS])).toContain("surprise");
		expect(JSON.stringify(theirs)).not.toContain("surprise");
	}, 60_000);

	test("deleting the account deletes its drafts and their pictures", async () => {
		const user = await makeUser();
		const other = await makeUser();
		const picture = await uploaded(user, png(24, 24));
		await saved(user, randomUUID(), { pictures: [picture.url] });
		await saved(user, randomUUID(), { text: "another" });
		await saved(other, randomUUID(), { guestbookSteamId: user.steamId });
		const tally = await eraseAccount({
			steamId: user.steamId,
			userId: oid(user.id),
		});
		expect(tally.failed).toEqual([]);
		expect(tally.deleted[DRAFTS]).toBe(2);
		expect(
			await db.PostDraftModel.countDocuments({ userId: oid(user.id) })
		).toBe(0);
		expect(stored(picture)).toBe(false);
		expect(await listed(other)).toHaveLength(1);
	}, 60_000);
});
