// A community writer's own drafts (/api/social/blog-drafts, #232): who may
// write, that nobody reads or changes someone else's draft, and that a post
// which is with staff or on the blog no longer changes. What staff do with the
// posts is in staff-writers.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	BLOG_DRAFTS_OPEN_MAX,
	BLOG_DRAFTS_PATH,
	BLOG_DRAFTS_STAFF_PATH,
	BLOG_WRITERS_PATH,
	BLOG_DRAFT_ERROR_CODES as CODES,
} from "@hype/contracts/blog-drafts";
import type {
	BlogDraft,
	BlogDraftList,
	BlogDraftResponse,
} from "@hype/contracts/blog-drafts-schemas";

import {
	call,
	db,
	errorCode,
	makeUser,
	type TestUser,
	tearDown,
} from "../../testing/staff-events-news-harness";

const {
	BlogDraftModel,
	BlogPostModel,
	BlogWriterModel,
	mongoose,
	PatchModel,
	PostModel,
	UserModel,
} = db;

const BODY = {
	banner: "",
	content: "Hello **world**",
	patchNumber: "",
	title: "My first post",
};

const url = (id: string, action?: "submit" | "withdraw") =>
	[BLOG_DRAFTS_PATH, id, ...(action ? [action] : [])].join("/");

/** A fresh player with the writer role (rate limits count per player). */
async function makeWriter(): Promise<TestUser> {
	const user = await makeUser();
	await BlogWriterModel.create({ steamId: user.steamId, userId: user.id });
	return user;
}

const read = async <T>(res: Response, status = 200): Promise<T> => {
	expect(res.status).toBe(status);
	return (await res.json()) as T;
};

const refused = async (res: Response, status: number, code?: string) => {
	expect(res.status).toBe(status);
	if (code) {
		expect(await errorCode(res)).toBe(code);
	}
};

const create = async (user: TestUser, over: Partial<typeof BODY> = {}) =>
	read<BlogDraft>(
		await call("POST", BLOG_DRAFTS_PATH, user, { ...BODY, ...over }),
		201
	);

const submit = async (user: TestUser, id: string) =>
	read<BlogDraft>(await call("POST", url(id, "submit"), user));

const stored = (id: string) => BlogDraftModel.findById(id).lean();

let admin: TestUser;
let ana: TestUser;
let ben: TestUser;

beforeAll(async () => {
	await mongoose.connection.asPromise();
	admin = await makeUser("admin");
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		BlogDraftModel.deleteMany({}),
		BlogPostModel.deleteMany({}),
		BlogWriterModel.deleteMany({}),
		PatchModel.deleteMany({}),
		PostModel.deleteMany({}),
	]);
	ana = await makeWriter();
	ben = await makeWriter();
});

afterAll(tearDown, 60_000);

describe("who may write", () => {
	test("signed out: every route is 401", async () => {
		const { id } = await create(ana);
		const requests = [
			["GET", BLOG_DRAFTS_PATH],
			["POST", BLOG_DRAFTS_PATH],
			["GET", url(id)],
			["PATCH", url(id)],
			["DELETE", url(id)],
			["POST", url(id, "submit")],
			["POST", url(id, "withdraw")],
		] as const;
		for (const [method, path] of requests) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(method, path, null, BODY);
			await refused(res, 401);
		}
		expect(await BlogDraftModel.countDocuments({})).toBe(1);
	});

	test("a player without the role cannot start a draft, staff included", async () => {
		const player = await makeUser();
		for (const user of [player, admin]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const list = await call("GET", BLOG_DRAFTS_PATH, user);
			expect(await read<BlogDraftList>(list)).toEqual({
				items: [],
				writer: false,
			});
			await refused(
				await call("POST", BLOG_DRAFTS_PATH, user, BODY),
				403,
				CODES.notAWriter
			);
		}
		expect(await BlogDraftModel.countDocuments({})).toBe(0);
	});

	test("without the role any more: reads, takes back and deletes only", async () => {
		const { id } = await create(ana);
		const sent = await create(ana);
		await submit(ana, sent.id);
		await BlogWriterModel.deleteMany({ userId: ana.id });

		const own = await read<BlogDraftResponse>(await call("GET", url(id), ana));
		expect(own.writer).toBe(false);
		expect(own.draft.content).toBe(BODY.content);
		await refused(
			await call("PATCH", url(id), ana, { ...BODY, title: "Changed" }),
			403,
			CODES.notAWriter
		);
		await refused(
			await call("POST", url(id, "submit"), ana),
			403,
			CODES.notAWriter
		);
		expect((await stored(id))?.title).toBe(BODY.title);
		expect((await stored(id))?.status).toBe("draft");

		await read(await call("POST", url(sent.id, "withdraw"), ana));
		await read(await call("DELETE", url(id), ana));
		expect(await stored(id)).toBeNull();
	});

	test("a banned writer cannot write", async () => {
		const cy = await makeWriter();
		await UserModel.updateOne({ _id: cy.id }, { $set: { banned: true } });
		await refused(await call("POST", BLOG_DRAFTS_PATH, cy, BODY), 403);
		expect(await BlogDraftModel.countDocuments({})).toBe(0);
	});
});

describe("a draft belongs to its writer", () => {
	test("another writer's draft is 404 on every route and stays as it is", async () => {
		const { id } = await create(ana);
		const requests = [
			["GET", url(id)],
			["PATCH", url(id)],
			["DELETE", url(id)],
			["POST", url(id, "submit")],
			["POST", url(id, "withdraw")],
		] as const;
		for (const user of [ben, admin]) {
			for (const [method, path] of requests) {
				// biome-ignore lint/performance/noAwaitInLoops: one request at a time
				const res = await call(method, path, user, {
					...BODY,
					title: "Taken over",
				});
				await refused(res, 404, "NOT_FOUND");
			}
		}
		expect(await stored(id)).toMatchObject({
			status: "draft",
			title: BODY.title,
		});
	});

	test("another writer's sent post cannot be taken back or read", async () => {
		const { id } = await create(ana);
		await submit(ana, id);
		await refused(await call("GET", url(id), ben), 404);
		await refused(await call("POST", url(id, "withdraw"), ben), 404);
		expect((await stored(id))?.status).toBe("review");
	});

	test("the list holds only own drafts", async () => {
		const mine = await create(ana, { title: "Mine" });
		await create(ben, { title: "Theirs" });
		const list = await read<BlogDraftList>(
			await call("GET", BLOG_DRAFTS_PATH, ana)
		);
		expect(list.writer).toBe(true);
		expect(list.items.map((item) => item.id)).toEqual([mine.id]);
	});
});

describe("writing", () => {
	test("create, edit and read back", async () => {
		const { id } = await create(ana);
		const next = {
			...BODY,
			banner: "https://example.com/a.png",
			title: "Better title",
		};
		const saved = await read<BlogDraft>(
			await call("PATCH", url(id), ana, next)
		);
		expect(saved).toMatchObject({ ...next, id, status: "draft" });
		const own = await read<BlogDraftResponse>(await call("GET", url(id), ana));
		expect(own).toMatchObject({ draft: next, writer: true });
	});

	test("an older tab does not write over what was saved since (#5197)", async () => {
		const { id, updatedAt } = await create(ana);
		const newer = { ...BODY, content: "From the second tab", updatedAt };
		const saved = await read<BlogDraft>(
			await call("PATCH", url(id), ana, newer)
		);
		await refused(
			await call("PATCH", url(id), ana, {
				...BODY,
				content: "From the first tab",
				updatedAt,
			}),
			409,
			CODES.changed
		);
		expect((await stored(id))?.content).toBe(newer.content);
		// The same text again, because its answer was lost, is no conflict.
		const again = await read<BlogDraft>(
			await call("PATCH", url(id), ana, newer)
		);
		expect(again.updatedAt).toBe(saved.updatedAt);
		await read(
			await call("PATCH", url(id), ana, {
				...BODY,
				content: "Next",
				updatedAt: saved.updatedAt,
			})
		);
	});

	test("an older tab does not send what was saved since (#6749)", async () => {
		const { id, updatedAt } = await create(ana);
		const newer = await read<BlogDraft>(
			await call("PATCH", url(id), ana, {
				...BODY,
				content: "From the second tab",
				updatedAt,
			})
		);
		await refused(
			await call("POST", url(id, "submit"), ana, { updatedAt }),
			409,
			CODES.changed
		);
		expect((await stored(id))?.status).toBe("draft");
		const sent = await read<BlogDraft>(
			await call("POST", url(id, "submit"), ana, {
				updatedAt: newer.updatedAt,
			})
		);
		expect(sent.status).toBe("review");
	});

	test("nothing in the body can publish or pin", async () => {
		const { id } = await create(ana);
		for (const extra of [
			{ visible: true },
			{ pinned: true },
			{ status: "published" },
			{ authorId: ben.id },
		]) {
			const body = { ...BODY, ...extra };
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const created = await call("POST", BLOG_DRAFTS_PATH, ana, body);
			await refused(created, 400);
			await refused(await call("PATCH", url(id), ana, body), 400);
		}
		expect(await BlogPostModel.countDocuments({})).toBe(0);
		expect((await stored(id))?.status).toBe("draft");
	});

	test("needs a title and text, and a patch that exists", async () => {
		await refused(
			await call("POST", BLOG_DRAFTS_PATH, ana, { ...BODY, title: " " }),
			400
		);
		await refused(
			await call("POST", BLOG_DRAFTS_PATH, ana, { ...BODY, content: " " }),
			400
		);
		await refused(
			await call("POST", BLOG_DRAFTS_PATH, ana, {
				...BODY,
				patchNumber: "9.9",
			}),
			400,
			"PATCH_NOT_FOUND"
		);
		await PatchModel.create({ content: "Notes", number: "9.9" });
		expect((await create(ana, { patchNumber: "9.9" })).patchNumber).toBe("9.9");
	});

	test("a limit on posts that are not published", async () => {
		const row = {
			authorId: new mongoose.Types.ObjectId(ana.id),
			authorSteamId: ana.steamId,
			content: "Text",
			title: "Post",
		};
		await BlogDraftModel.insertMany(
			Array.from({ length: BLOG_DRAFTS_OPEN_MAX }, () => ({ ...row }))
		);
		await refused(
			await call("POST", BLOG_DRAFTS_PATH, ana, BODY),
			409,
			CODES.limit
		);
		await BlogDraftModel.updateOne(
			{ authorId: row.authorId },
			{ $set: { status: "published" } }
		);
		await create(ana);
	});
});

describe("sent and published posts are locked", () => {
	test("in review: no edit, no delete, no second send; taken back it opens again", async () => {
		const { id } = await create(ana);
		const sent = await submit(ana, id);
		expect(sent.status).toBe("review");
		expect(sent.submittedAt).not.toBeNull();

		await refused(
			await call("PATCH", url(id), ana, { ...BODY, content: "Swapped" }),
			409,
			CODES.inReview
		);
		await refused(await call("DELETE", url(id), ana), 409, CODES.inReview);
		await refused(
			await call("POST", url(id, "submit"), ana),
			409,
			CODES.inReview
		);
		expect((await stored(id))?.content).toBe(BODY.content);

		const back = await read<BlogDraft>(
			await call("POST", url(id, "withdraw"), ana)
		);
		expect(back).toMatchObject({ status: "draft", submittedAt: null });
		await read(
			await call("PATCH", url(id), ana, { ...BODY, content: "Changed" })
		);
		await refused(
			await call("POST", url(id, "withdraw"), ana),
			409,
			CODES.notInReview
		);
	});

	test("published: the writer changes neither the draft nor the live post", async () => {
		const { id } = await create(ana);
		const { submittedAt } = await submit(ana, id);
		const { blogPostId } = await read<{ blogPostId: string }>(
			await call("POST", `${BLOG_DRAFTS_STAFF_PATH}/${id}/publish`, admin, {
				submittedAt,
			})
		);

		const change = { ...BODY, content: "Swapped" };
		const attempts = [
			["PATCH", url(id)],
			["DELETE", url(id)],
			["POST", url(id, "submit")],
			["POST", url(id, "withdraw")],
		] as const;
		for (const [method, path] of attempts) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(method, path, ana, change);
			await refused(res, 409, CODES.published);
		}
		await refused(
			await call("PATCH", `/api/social/blog/${blogPostId}`, ana, change),
			403
		);
		expect(await BlogPostModel.findById(blogPostId).lean()).toMatchObject({
			content: BODY.content,
			title: BODY.title,
			visible: true,
		});
	});
});

describe("a writer has no staff right", () => {
	test("cannot publish, turn down, read the queue or change writers", async () => {
		const { id } = await create(ana);
		const { submittedAt } = await submit(ana, id);
		const requests = [
			["GET", BLOG_DRAFTS_STAFF_PATH],
			["GET", `${BLOG_DRAFTS_STAFF_PATH}/${id}`],
			["POST", `${BLOG_DRAFTS_STAFF_PATH}/${id}/publish`],
			["POST", `${BLOG_DRAFTS_STAFF_PATH}/${id}/reject`],
			["GET", BLOG_WRITERS_PATH],
			["PUT", `${BLOG_WRITERS_PATH}/${ben.id}`],
			["DELETE", `${BLOG_WRITERS_PATH}/${ben.id}`],
			["POST", "/api/social/blog"],
			["GET", "/api/social/staff/blog"],
		] as const;
		for (const [method, path] of requests) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(method, path, ana, {
				...BODY,
				reason: "No reason",
				submittedAt,
				visible: true,
			});
			await refused(res, 403);
		}
		expect((await stored(id))?.status).toBe("review");
		expect(await BlogPostModel.countDocuments({})).toBe(0);
		expect(await BlogWriterModel.countDocuments({})).toBe(2);
	});
});
