// /api/seo over HTTP: the sitemap index (every non-empty page of every
// collection) and the listing pages, with what each collection keeps out:
// private, banned and thin profiles, deleted threads, unmarketable items,
// disabled servers, pending events, unlisted collections, drafts, and whatever
// has a page marked noindex (closed submissions, ended contracts, bare maps).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/seo.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PETS_PUBLIC } from "@hype/contracts/pets";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const db = await import("@hype/db");
const { SITEMAP_PAGE_SIZE } = await import("@hype/contracts/seo-sitemap");
const { createApp } = await import("../app");

const { mongoose } = db;
const { ObjectId } = mongoose.Types;
const app = createApp();
let ip = 0;
const get = (path: string) => {
	ip += 1;
	return app.request(path, { headers: { "x-real-ip": `10.47.0.${ip % 250}` } });
};
const json = async <T>(path: string) => {
	const res = await get(path);
	expect(res.status).toBe(200);
	return (await res.json()) as T;
};

interface Chunk {
	lastModified: string;
	page: number;
	type: string;
}
interface Item {
	id: string;
	lastModified: string;
}
const page = async (type: string, n = 1) =>
	(await json<{ items: Item[] }>(`/api/seo/sitemap/${type}?page=${n}`)).items;
const ids = async (type: string, n = 1) =>
	(await page(type, n)).map((i) => i.id);

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const steamId = (n: number) => `7656119800${String(n).padStart(7, "0")}`;

/** Named profiles: what each one has decides whether it is listed. */
const PROFILES = {
	bio: 1,
	banned: 2,
	comment: 3,
	deletedThreadOnly: 4,
	items: 5,
	ordinaryItem: 11,
	pickedItem: 12,
	playtime: 6,
	post: 7,
	private: 8,
	secondsOfPlay: 13,
	thin: 9,
	thread: 10,
} as const;
const user = Object.fromEntries(
	Object.keys(PROFILES).map((k) => [k, new ObjectId()])
) as Record<keyof typeof PROFILES, InstanceType<typeof ObjectId>>;
/** Plain profiles with a bio after the named ones (they fill page 1 and spill). */
const BULK = SITEMAP_PAGE_SIZE + 3;

const category = { empty: new ObjectId(), used: new ObjectId() };
const thread = { deleted: new ObjectId(), visible: new ObjectId() };

async function seedProfiles() {
	const named = Object.entries(PROFILES).map(([key, n]) => ({
		_id: new ObjectId(),
		bio: key === "bio" || key === "banned" || key === "private" ? "Hi" : "",
		createdAt: key === "post" ? at("2019-05-05") : new Date(0),
		// The import wrote "not known" as 1 January 1970.
		joinedAt:
			key === "post" || key === "thread" ? new Date(0) : at("2020-01-01"),
		lastPlayedAt: key === "playtime" ? at("2026-05-02") : undefined,
		lastSeenWebAt: key === "bio" ? at("2026-06-01") : undefined,
		settings: {
			featuredItems: key === "pickedItem" ? [String(ids2.item)] : [],
			privateProfile: key === "private",
		},
		steamId: steamId(n),
		userId: user[key as keyof typeof PROFILES],
	}));
	const bulk = Array.from({ length: BULK }, (_, k) => ({
		_id: new ObjectId(),
		bio: "Bulk",
		joinedAt: at("2021-01-01"),
		steamId: steamId(1000 + k),
		userId: new ObjectId(),
	}));
	await db.ProfileModel.collection.insertMany([...named, ...bulk]);
	await db.UserModel.collection.insertOne({
		_id: user.banned,
		banned: true,
		email: "banned@example.test",
	});
	await db.ServerPlaytimeModel.collection.insertMany([
		{ steamId: steamId(PROFILES.playtime), total: 3600 },
		{ steamId: steamId(PROFILES.secondsOfPlay), total: 60 },
		{ steamId: steamId(PROFILES.thin), total: 0 },
	]);
	await db.InventoryItemModel.collection.insertMany([
		// A badge is on the Featured Items card by itself, a hat only when picked.
		{ itemId: ids2.badge, quantity: 1, userId: user.items },
		{ itemId: ids2.item, quantity: 1, userId: user.ordinaryItem },
		{ itemId: ids2.item, quantity: 1, userId: user.pickedItem },
	]);
	await db.ForumCommentModel.collection.insertOne({
		authorId: user.comment,
		deleted: 0,
		threadId: thread.visible,
	});
	await db.PostModel.collection.insertOne({ authorId: user.post, deleted: 0 });
}

async function seedForum() {
	await db.ForumCategoryModel.collection.insertMany([
		{ _id: category.used, name: "Used" },
		{ _id: category.empty, name: "Empty" },
	]);
	await db.ForumThreadModel.collection.insertMany([
		{
			_id: thread.visible,
			authorId: user.thread,
			createdAt: at("2026-01-01"),
			deleted: 0,
			editedAt: at("2026-02-01"),
			lastActivityAt: at("2026-03-01"),
			tagIds: [category.used],
			title: "Visible",
		},
		{
			_id: thread.deleted,
			authorId: user.deletedThreadOnly,
			createdAt: at("2026-04-01"),
			deleted: 1,
			lastActivityAt: at("2026-04-01"),
			tagIds: [category.empty],
			title: "Deleted",
		},
	]);
}

const ids2 = {
	article: new ObjectId(),
	badge: new ObjectId(),
	collection: new ObjectId(),
	egg: new ObjectId(),
	event: new ObjectId(),
	item: new ObjectId(),
	server: new ObjectId(),
};

async function seedOthers() {
	const stamp = { createdAt: at("2025-01-01"), updatedAt: at("2025-06-01") };
	await db.StoreItemModel.collection.insertMany([
		{ _id: ids2.item, isMarketable: true, name: "Hat", ...stamp },
		{
			_id: ids2.badge,
			isMarketable: false,
			name: "Badge",
			type: "Badge",
			...stamp,
		},
		// Never on the market, whatever its switch says (#2019).
		{ name: "Medal", type: "Medal", ...stamp },
		{ _id: ids2.egg, name: "Pet Egg", type: "Pet Egg", ...stamp },
	]);
	await db.GameServerModel.collection.insertMany([
		{
			_id: ids2.server,
			address: "1.2.3.4:27015",
			enabled: true,
			lastHeartbeatAt: at("2026-07-01"),
			...stamp,
		},
		{ address: "1.2.3.5:27015", enabled: false, ...stamp },
	]);
	await db.CampaignModel.collection.insertMany([
		{ enabled: true, slug: "season-1", startsAt: at("2025-07-01"), ...stamp },
		{ enabled: false, slug: "season-0", startsAt: at("2024-01-01"), ...stamp },
		// The next season's pass, made before its start.
		{
			enabled: true,
			seasonNumber: 2,
			slug: "season-2",
			startsAt: at("2999-01-01"),
			...stamp,
		},
	]);
	await db.NewMapModel.collection.insertMany([
		{ addedAt: at("2025-02-01"), map: "cp_Badlands " },
		{ addedAt: at("2024-02-01"), map: "cp_badlands" },
	]);
	await db.MapEntryModel.collection.insertMany([
		{ description: "Two hills and a spire.", name: "cp_badlands", ...stamp },
		{ name: "koth_viaduct", rating: { count: 1 }, ...stamp },
		// No play, no rating and no text: the page is noindex.
		{ name: "ctf_bare", rating: { count: 0 }, ...stamp },
	]);
	await db.GuildModel.collection.insertOne({ tag: "SAP", ...stamp });
	await db.WorkshopSubmissionModel.collection.insertMany([
		{ deleted: false, title: "Shown", ...stamp },
		{ deleted: true, title: "Gone", ...stamp },
		{ deleted: false, result: "closed_mod", title: "Closed", ...stamp },
	]);
	await db.WorkshopCollectionModel.collection.insertMany([
		{ _id: ids2.collection, deleted: false, visibility: "public", ...stamp },
		{ deleted: false, visibility: "unlisted", ...stamp },
	]);
	// contractId has a unique index, so each row needs its own.
	await db.PlayerContractModel.collection.insertMany([
		{ contractId: new ObjectId(), status: "live", ...stamp },
		{ contractId: new ObjectId(), status: "pending", ...stamp },
		{ contractId: new ObjectId(), status: "ended", ...stamp },
	]);
	await db.VoteModel.collection.insertMany([
		{ deleted: false, title: "Open", ...stamp },
		{ deleted: true, title: "Gone", ...stamp },
	]);
	// number and ticketId have unique indexes, so each row needs its own.
	await db.SupportTopicModel.collection.insertMany(
		[
			{ hidden: false, shared: true },
			{ hidden: false, shared: false },
			{ hidden: true, shared: true },
			{ shared: true },
		].map((flags, i) => ({
			...flags,
			number: 501 + i,
			ticketId: new ObjectId(),
			title: "Flag question",
			...stamp,
		}))
	);
	await db.EventModel.collection.insertMany([
		{ _id: ids2.event, deleted: false, pending: false, ...stamp },
		{ deleted: false, parentId: ids2.event, pending: false, ...stamp },
		{ deleted: false, pending: true, ...stamp },
		{ deleted: true, pending: false, ...stamp },
	]);
	await db.CalendarPostModel.collection.insertMany([
		{ publishedAt: at("2025-08-01"), visible: true, ...stamp },
		{ publishedAt: at("2025-08-01"), visible: false, ...stamp },
	]);
	const run = (popfile: string, day: string, unranked = "") => ({
		completedAt: at(day),
		map: "mvm_coaltown",
		popfile,
		sessionId: new ObjectId(),
		steamId: steamId(PROFILES.bio),
		teamSize: 1,
		time: 600,
		unranked,
		x1000: false,
	});
	await db.NovusMissionCompletionModel.collection.insertMany([
		run("mvm_coaltown_advanced", "2026-08-01"),
		run("mvm_coaltown_advanced", "2026-08-03"),
		run("MVM_Coaltown_Advanced", "2026-08-02"),
		run("mvm_coaltown_expert1", "2026-08-04", "cheats"),
	]);
}

beforeAll(async () => {
	await resetTestDatabase();
	await seedProfiles();
	await seedForum();
	await seedOthers();
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("GET /api/seo/sitemap", () => {
	test("lists every non-empty page, cached for everybody", async () => {
		const res = await get("/api/seo/sitemap");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public, max-age=600");
		const { chunks } = (await res.json()) as { chunks: Chunk[] };
		const pages = (type: string) =>
			chunks.filter((c) => c.type === type).map((c) => c.page);
		expect(pages("profiles")).toEqual([1, 2]);
		for (const type of [
			"forum-threads",
			"forum-categories",
			"items",
			"catalog-items",
			"servers",
			"battlepasses",
			"maps",
			"guilds",
			"workshop",
			"workshop-collections",
			"workshop-contracts",
			"votes",
			"events",
			"calendar",
			"support-topics",
			"mvm-missions",
		]) {
			expect(pages(type)).toEqual([1]);
		}
		const lastModified = (type: string) =>
			chunks.find((c) => c.type === type)?.lastModified;
		expect(lastModified("forum-threads")).toBe("2026-03-01T12:00:00.000Z");
		expect(lastModified("servers")).toBe("2026-07-01T12:00:00.000Z");
		expect(lastModified("profiles")).toBe("2026-06-01T12:00:00.000Z");
	});
});

describe("GET /api/seo/sitemap/profiles", () => {
	test("keeps out private, banned and thin profiles", async () => {
		const listed = new Set(await ids("profiles"));
		for (const key of [
			"bio",
			"comment",
			"items",
			"pickedItem",
			"playtime",
			"post",
			"thread",
		]) {
			expect(listed.has(steamId(PROFILES[key as keyof typeof PROFILES]))).toBe(
				true
			);
		}
		for (const key of [
			"banned",
			"deletedThreadOnly",
			"ordinaryItem",
			"private",
			"secondsOfPlay",
			"thin",
		]) {
			expect(listed.has(steamId(PROFILES[key as keyof typeof PROFILES]))).toBe(
				false
			);
		}
	});

	test("pages 10,000 profiles at a time, dated by the last visit or game", async () => {
		const first = await page("profiles", 1);
		const second = await page("profiles", 2);
		const named = Object.keys(PROFILES).length;
		expect(first.length).toBe(SITEMAP_PAGE_SIZE - 6);
		expect(second.length).toBe(named + BULK - SITEMAP_PAGE_SIZE);
		const date = (n: number) =>
			first.find((i) => i.id === steamId(n))?.lastModified;
		expect(date(PROFILES.bio)).toBe("2026-06-01T12:00:00.000Z");
		expect(date(PROFILES.playtime)).toBe("2026-05-02T12:00:00.000Z");
		expect(date(PROFILES.items)).toBe("2020-01-01T12:00:00.000Z");
		expect(await page("profiles", 3)).toEqual([]);
	});

	test("a join date of 1970 is not known: the row's own date counts", async () => {
		const first = await page("profiles", 1);
		const date = (n: number) =>
			first.find((i) => i.id === steamId(n))?.lastModified ?? "";
		expect(date(PROFILES.post)).toBe("2019-05-05T12:00:00.000Z");
		// Neither date is known: when the row was written.
		expect(Date.parse(date(PROFILES.thread))).toBeGreaterThan(
			at("2026-01-01").getTime()
		);
	});
});

describe("GET /api/seo/sitemap/:type", () => {
	test("forum threads leave the deleted out; categories need a thread", async () => {
		expect(await page("forum-threads")).toEqual([
			{ id: String(thread.visible), lastModified: "2026-03-01T12:00:00.000Z" },
		]);
		expect(await ids("forum-categories")).toEqual([String(category.used)]);
	});

	test("items, servers and battle passes keep only what is listed", async () => {
		// The pet items wait for their release (#1608).
		expect(new Set(await ids("items"))).toEqual(
			new Set((PETS_PUBLIC ? [ids2.item, ids2.egg] : [ids2.item]).map(String))
		);
		expect(await ids("servers")).toEqual([String(ids2.server)]);
		expect(await page("battlepasses")).toEqual([
			{ id: "season-1", lastModified: "2025-07-01T12:00:00.000Z" },
		]);
	});

	test("the Item Catalog lists every item page by its slug", async () => {
		const listed = await page("catalog-items");
		expect(listed).toContainEqual({
			id: `${ids2.item}-hat`,
			lastModified: "2025-06-01T12:00:00.000Z",
		});
		// Not for sale on the market, but it has a page.
		expect(listed.map((i) => i.id)).toContain(`${ids2.badge}-badge`);
	});

	test("maps: one per name, as the library spells it", async () => {
		expect(await page("maps")).toEqual([
			{ id: "cp_Badlands", lastModified: "2025-06-01T12:00:00.000Z" },
			{ id: "koth_viaduct", lastModified: "2025-06-01T12:00:00.000Z" },
		]);
	});

	test("workshop, votes and guilds leave the deleted and unlisted out", async () => {
		expect(await ids("workshop")).toHaveLength(1);
		expect(await ids("workshop-collections")).toEqual([
			String(ids2.collection),
		]);
		expect(await ids("workshop-contracts")).toHaveLength(1);
		expect(await ids("votes")).toHaveLength(1);
		expect(await ids("guilds")).toEqual(["SAP"]);
	});

	test("support topics: public ones only, by their number (#166)", async () => {
		expect(await ids("support-topics")).toEqual(["501"]);
	});

	test("events: approved series roots only; calendar: visible posts", async () => {
		expect(await ids("events")).toEqual([String(ids2.event)]);
		const calendar = await page("calendar");
		expect(calendar).toHaveLength(1);
		expect(calendar[0]?.lastModified).toBe("2025-08-01T12:00:00.000Z");
	});

	test("MvM missions: ranked ones once, dated by their newest run", async () => {
		expect(await page("mvm-missions")).toEqual([
			{
				id: "mvm_coaltown_advanced",
				lastModified: "2026-08-03T12:00:00.000Z",
			},
		]);
	});

	test("an unknown collection or page is refused", async () => {
		expect((await get("/api/seo/sitemap/secrets")).status).toBe(400);
		expect((await get("/api/seo/sitemap/items?page=0")).status).toBe(400);
		expect(await page("items", 2)).toEqual([]);
	});
});
