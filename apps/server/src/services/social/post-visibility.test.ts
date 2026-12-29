// System posts without the fields their text is built from stay out of every
// feed query, pages stay full, and a backfilled payload shows the post again.
//   cd apps/server && bun test src/services/social/post-visibility.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { mongoose, type PostKind, PostModel } from "@hype/db";

import { clearTestDatabase } from "../../testing/db";
import { setupTestDb } from "../commerce/test-helpers";
import { latestPostId, listFeed, listFeedAfter } from "./feed";
import { DISPLAY_FIELDS, isDisplayablePost } from "./post-visibility";
import { describeSystemPost } from "./system-posts";

setupTestDb("post-visibility");

beforeEach(async () => {
	await clearTestDatabase();
});

const { ObjectId } = mongoose.Types;
const NO_FIELDS = new Set<PostKind>(["user", "news", "page", "safe_new"]);
const SYSTEM_KINDS = (Object.keys(DISPLAY_FIELDS) as PostKind[]).filter(
	(kind) => !NO_FIELDS.has(kind)
);

let clock = Date.UTC(2026, 11, 1);
/**
 * Insert raw, like the legacy importer: no mongoose defaults, so a row
 * without `payload` has no payload field at all.
 */
async function insert(doc: Record<string, unknown>) {
	clock += 60_000;
	const _id = new ObjectId();
	await PostModel.collection.insertOne({
		_id,
		commentCount: 0,
		createdAt: new Date(clock),
		deleted: 0,
		likeCount: 0,
		message: "",
		...doc,
	});
	return String(_id);
}

/** Inserts in order: each call takes its createdAt before its first await. */
const insertAll = (docs: Record<string, unknown>[]) =>
	Promise.all(docs.map(insert));

const ids = (items: { id: string }[]) => items.map((p) => p.id);
const everything = (limit = 50) => listFeed({ limit, scope: "all" }, null);

describe("displayable posts in the feeds", () => {
	test("system posts with no payload are left out, every kind", async () => {
		const shown = [
			await insert({ kind: "user", message: "hello" }),
			await insert({ kind: "safe_new" }),
			await insert({
				kind: "safe_status",
				payload: { attempts: 12, potCents: 5000, safeNumber: 7 },
			}),
		];
		await insertAll(
			SYSTEM_KINDS.map((kind) => ({ kind, message: "legacy raw text" }))
		);
		const page = await everything();
		expect(ids(page.items).sort()).toEqual([...shown].sort());
		expect(page.items.find((p) => p.kind === "safe_status")?.event?.title).toBe(
			"The 7th safe currently has $50"
		);
	});

	test("null, empty or 0 fields count as missing; any one listed field is enough", async () => {
		await insert({ kind: "daily_raid", payload: { gamemode: "" } });
		await insert({ kind: "lottery_status", payload: { lotteryId: null } });
		await insert({ kind: "safe_status", payload: {} });
		// "The 0th safe": the activity bridge writes 0 for a missing number.
		await insert({
			kind: "safe_status",
			payload: { attempts: 4, safeNumber: 0 },
		});
		const kept = await insertAll(
			SYSTEM_KINDS.map((kind) => {
				const field = DISPLAY_FIELDS[kind].at(-1) as string;
				const [root, key] = field.split(".");
				return key
					? { kind, [root as string]: { [key]: 3 } }
					: { kind, [field]: "x" };
			})
		);
		// Room for every kind, and for one more that should not be there.
		const page = await everything(kept.length + 1);
		expect(ids(page.items).sort()).toEqual(kept.sort());
	});

	test("pages stay full when hidden posts sit between the shown ones", async () => {
		// Five user posts, each followed by four payload-less system posts.
		const inserted = await insertAll(
			Array.from({ length: 5 }, (_, i) => [
				{ kind: "user", message: `post ${i}` },
				...Array.from({ length: 4 }, () => ({ kind: "lottery_status" })),
			]).flat()
		);
		const shown = inserted.filter((_, i) => i % 5 === 0);
		const first = await everything(3);
		expect(ids(first.items)).toEqual(shown.slice(2).reverse());
		expect(first.nextCursor).not.toBeNull();
		const second = await listFeed(
			{ cursor: first.nextCursor as string, limit: 3, scope: "all" },
			null
		);
		expect(ids(second.items)).toEqual(shown.slice(0, 2).reverse());
		expect(second.nextCursor).toBeNull();
	});

	test("profile timelines, polling and the latest id skip them too", async () => {
		const authorId = new ObjectId();
		const anchor = await insert({ authorId, kind: "user", message: "first" });
		const party = await insert({
			authorId,
			kind: "lfg",
			payload: { partyName: "Mvm", playersNeeded: 2 },
		});
		await insert({ authorId, kind: "lfg" });
		await insert({ authorId, kind: "plus_donation" });

		const timeline = await listFeed(
			{ authorId: String(authorId), limit: 10, scope: "all" },
			null
		);
		expect(ids(timeline.items)).toEqual([party, anchor]);
		const fresh = await listFeedAfter(anchor, { scope: "all" }, null);
		expect(ids(fresh.items)).toEqual([party]);
		expect(fresh.nextCursor).toBeNull();
		expect(await latestPostId()).toBe(party);
	});

	test("polling says when there are more new posts than it answers with", async () => {
		const anchor = await insert({ kind: "user", message: "read already" });
		const added = await insertAll(
			Array.from({ length: 51 }, (_, i) => ({
				kind: "user",
				message: `post ${i}`,
			}))
		);
		const after = (id: string) => listFeedAfter(id, { scope: "all" }, null);
		const full = await after(anchor);
		expect(ids(full.items)).toEqual(added.slice(1).reverse());
		expect(full.nextCursor).not.toBeNull();
		// Fifty of them fit.
		const fits = await after(added[0] ?? "");
		expect(fits.items).toHaveLength(50);
		expect(fits.nextCursor).toBeNull();
	});

	test("a backfilled payload shows the post again with no other change", async () => {
		const raid = await insert({ kind: "daily_raid", message: "Payload" });
		expect(ids((await everything()).items)).toEqual([]);

		await PostModel.updateOne(
			{ _id: new ObjectId(raid) },
			{ $set: { payload: { gamemode: "Payload" } } }
		);
		const [post] = (await everything()).items;
		expect(post?.id).toBe(raid);
		expect(post?.event?.subtitle).toContain("Payload");
	});
});

describe("isDisplayablePost", () => {
	test("agrees with the feed query, row by row", async () => {
		const docs: Record<string, unknown>[] = [
			{ kind: "user", message: "hi" },
			{ kind: "safe_new" },
			{ kind: "safe_status" },
			{ kind: "safe_status", payload: { safeNumber: 0 } },
			{ kind: "safe_status", payload: { safeNumber: 7 } },
			{ kind: "daily_raid", payload: { gamemode: "" } },
			{ kind: "daily_raid", payload: { gamemode: "Payload" } },
			{ kind: "lottery_status", payload: { lotteryId: null } },
			{ kind: "blog", refId: "65a0" },
			{ kind: "blog", payload: {} },
			{ kind: "giveaway", payload: { hostName: "Ann" } },
		];
		const inserted = await insertAll(docs);
		const shown = new Set(ids((await everything()).items));
		const expected = inserted.filter((id) => shown.has(id));
		expect(inserted.filter((_, i) => isDisplayablePost(docs[i] ?? {}))).toEqual(
			expected
		);
		expect(expected.length).toBe(6);
	});
});

describe("DISPLAY_FIELDS", () => {
	test("covers every post kind and only kinds whose text needs no field are empty", () => {
		const empty = (Object.keys(DISPLAY_FIELDS) as PostKind[]).filter(
			(kind) => DISPLAY_FIELDS[kind].length === 0
		);
		expect(empty.sort()).toEqual([...NO_FIELDS].sort());
	});

	test("a kind's first listed field puts its value in the headline", () => {
		const samples: Partial<Record<PostKind, string>> = {
			community_challenge_completed: "Tank Buster",
			community_challenge_overtime: "Tank Buster",
			community_challenge_started: "Tank Buster",
			daily_raid: "Payload",
			giveaway: "Free hats",
			guild_founded: "OWLS",
			guild_renamed: "OWLS",
			legend_defeated: "Legend I",
			lfg: "Mvm",
			lottery_status: "42",
			lottery_winner: "42",
			marriage: "Ann",
			mystery_box: "Crate",
		};
		const text: Partial<Record<PostKind, string>> = {
			community_challenge_completed: "name",
			community_challenge_overtime: "name",
			community_challenge_started: "name",
			giveaway: "title",
			marriage: "accepterName",
			mystery_box: "name",
		};
		for (const [kind, value] of Object.entries(samples) as [
			PostKind,
			string,
		][]) {
			const field = text[kind] ?? DISPLAY_FIELDS[kind][0]?.split(".")[1];
			const d = describeSystemPost(
				kind,
				{ [field as string]: value },
				{ postId: "0000" }
			);
			expect(`${d?.title} ${d?.subtitle}`).toContain(value);
		}
	});
});
