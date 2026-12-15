// GET /api/social/profiles/:steamId/levels: the collector maths against the
// client's (collectorProgress over the full collection book and the card
// list), privacy (private profile, private inventory), nulls for a player
// without levels, and the battle pass pick (best level in a running pass).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	collectorLevel,
	collectorProgress,
} from "@hype/contracts/collector-levels";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import {
	BattlepassProgressModel,
	CampaignModel,
	CollectionSlotModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	SeasonModel,
	SeasonPlayerModel,
	StoreItemModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { runningPassLevel } from "../flair/earn";
import { invalidateStoreCatalog } from "../inventory/catalog-cache";
import { collectionBook } from "../inventory/collection-book";
import { collectionSetCounts } from "../inventory/collection-sections";
import { listCardSeries } from "../inventory/queries";
import { grantItems } from "../inventory/testing";
import { addSeasonXp } from "../progression/seasons/xp";
import { clearCache } from "../stats/cache";

const PUBLIC_CACHE = "public, max-age=60, stale-while-revalidate=300";
const NOT_SHARED = "private, no-store";
const HOUR = 3_600_000;

let app: Hono<AppEnv>;
let seq = 0;

interface Player {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

async function makePlayer(
	extra: Record<string, unknown> = {}
): Promise<Player> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	await ProfileModel.create({ name: `L${seq}`, steamId, userId, ...extra });
	return { steamId, userId };
}

function item(fields: Record<string, unknown>) {
	seq += 1;
	return StoreItemModel.create({ name: `Item ${seq}`, ...fields });
}

/**
 * A small catalogue across the book's kinds of section: two type sections, a
 * free consumable (supply), an event set, the trading cards (also a book
 * section) and the Dust the book never shows.
 */
async function seedCatalogue() {
	const emotes = await Promise.all(
		[1, 2, 3].map(() => item({ price: 10, type: "Emote" }))
	);
	const trails = await Promise.all(
		[1, 2].map(() => item({ price: 5, type: "Trail" }))
	);
	const supply = await item({ price: 0, type: "Consumable" });
	const goodbye = await Promise.all(
		[3692, 3693].map((legacyId) => item({ legacyId, type: "Miscellaneous" }))
	);
	const cards = await Promise.all(
		Array.from({ length: 9 }, (_, i) =>
			item({ legacyId: 3201 + i, type: "Trading Card" })
		)
	);
	const dust = await item({ name: "Dust", price: 1, type: "Emote" });
	invalidateStoreCatalog();
	return { cards, dust, emotes, goodbye, supply, trails };
}

const slot = (p: Player, itemIds: mongoose.Types.ObjectId[]) =>
	CollectionSlotModel.insertMany(
		itemIds.map((itemId) => ({ itemId, steamId: p.steamId, userId: p.userId }))
	);

/** A battle pass (running by default) where `p` reached `level`. */
async function pass(
	p: Player,
	level: number,
	{
		enabled = true,
		from = -HOUR,
		to = HOUR,
	}: { enabled?: boolean; from?: number; to?: number } = {}
) {
	const now = Date.now();
	seq += 1;
	const campaign = await CampaignModel.create({
		enabled,
		endsAt: new Date(now + to),
		name: `Pass ${seq}`,
		slug: `pass-${seq}`,
		startsAt: new Date(now + from),
	});
	await BattlepassProgressModel.create({
		campaignId: campaign._id,
		level,
		userId: p.userId,
	});
}

async function levels(
	steamId: string,
	viewer?: { role?: string; userId: mongoose.Types.ObjectId }
) {
	const res = await app.request(`/api/social/profiles/${steamId}/levels`, {
		headers: viewer
			? {
					"x-test-role": viewer.role ?? "user",
					"x-test-user": String(viewer.userId),
				}
			: {},
	});
	return {
		body: (await res.json()) as PlayerLevelsResponse,
		cache: res.headers.get("cache-control"),
		status: res.status,
	};
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ProfileModel,
			CollectionSlotModel,
			CampaignModel,
			BattlepassProgressModel,
		].map((m) => m.init())
	);
	// Imported after the file's own connection: lib/http opens the app's
	// database connection on import when there is none.
	const { noStoreByDefault, onError } = await import("../../lib/http");
	const { profileRoutes } = await import("../../routes/social/profiles");
	app = new Hono<AppEnv>();
	app.use(noStoreByDefault);
	app.use(async (c, next) => {
		const id = c.req.header("x-test-user");
		c.set(
			"user",
			id
				? ({
						id,
						role: c.req.header("x-test-role") ?? "user",
					} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
				: null
		);
		await next();
	});
	app.route("/api/social/profiles", profileRoutes);
	app.onError(onError);
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[
			ProfileModel,
			StoreItemModel,
			CollectionSlotModel,
			InventoryItemModel,
			CampaignModel,
			BattlepassProgressModel,
			SeasonModel,
			SeasonPlayerModel,
		].map((m) => m.collection.deleteMany({}))
	);
	invalidateStoreCatalog();
	clearCache("social:levels:");
	clearCache("seasons:");
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("collector levels match the client's maths", () => {
	test("items: the light counts equal the book's sections, and the level equals collectorProgress over them", async () => {
		const cat = await seedCatalogue();
		const p = await makePlayer();
		// Two whole sections (Trails, Goodbye 2020), part of two more, the Dust.
		await slot(p, [
			...cat.trails.map((i) => i._id),
			...cat.goodbye.map((i) => i._id),
			cat.emotes[0]?._id as mongoose.Types.ObjectId,
			cat.cards[0]?._id as mongoose.Types.ObjectId,
			cat.dust._id,
		]);

		// What the web client feeds collectorProgress (player-levels.tsx).
		const book = await collectionBook(p.userId, "book", false);
		const clientSets = book.sections.map((s) => ({
			owned: s.count,
			total: s.total,
		}));
		expect(await collectionSetCounts(p.userId)).toEqual(clientSets);

		const client = collectorProgress("items", clientSets);
		// 6 unique + 2 finished sections × 25 = 56 points: level 5.
		expect(client.points).toBe(56);
		const { body } = await levels(p.steamId);
		expect(body.items).toEqual({ complete: false, level: client.level });
		expect(body.items?.level).toBe(5);
	});

	test("items: a whole book is complete", async () => {
		const cat = await seedCatalogue();
		const p = await makePlayer();
		await slot(
			p,
			[
				...cat.emotes,
				...cat.trails,
				cat.supply,
				...cat.goodbye,
				...cat.cards,
			].map((i) => i._id)
		);
		const book = await collectionBook(p.userId, "book", false);
		const client = collectorProgress(
			"items",
			book.sections.map((s) => ({ owned: s.count, total: s.total }))
		);
		expect(client.complete).toBe(true);
		expect((await levels(p.steamId)).body.items).toEqual({
			complete: true,
			level: client.level,
		});
	});

	test("cards: the level equals collectorProgress over the card list", async () => {
		const cat = await seedCatalogue();
		const p = await makePlayer();
		for (const card of cat.cards.slice(0, 4)) {
			// biome-ignore lint/performance/noAwaitInLoops: deterministic setup
			await grantItems(p, card._id, 2);
		}
		// What GET /api/inventory/cards gives the client.
		const series = await listCardSeries(p.userId);
		const clientSets = series.map((s) => ({ owned: s.owned, total: s.total }));
		const client = collectorProgress("cards", clientSets);
		expect(client.points).toBe(4);
		const { body } = await levels(p.steamId);
		expect(body.cards).toEqual(collectorLevel("cards", clientSets));
		expect(body.cards).toEqual({ complete: false, level: client.level });
	});
});

describe("nulls", () => {
	test("a player with no season XP, nothing collected and no running pass has only a career level", async () => {
		await seedCatalogue();
		const p = await makePlayer({ score: 30_000 });
		const res = await levels(p.steamId);
		expect(res.status).toBe(200);
		expect(res.body).toEqual({
			battlepass: null,
			cards: null,
			career: 25,
			items: null,
			season: null,
		});
		expect(res.cache).toBe(PUBLIC_CACHE);
	});

	test("an unknown player is a 404", async () => {
		const res = await levels("76561198399999999");
		expect(res.status).toBe(404);
	});

	test("season XP in the running season shows its level", async () => {
		const p = await makePlayer();
		await addSeasonXp({
			now: new Date(),
			steamId: p.steamId,
			userId: p.userId,
			xp: 2500,
		});
		expect((await levels(p.steamId)).body.season).toBe(3);
	});
});

describe("battle pass: best level in a running pass only", () => {
	test("the best of two running passes; ended, future and disabled passes never count", async () => {
		const p = await makePlayer();
		await pass(p, 7);
		await pass(p, 12);
		await pass(p, 40, { from: -3 * HOUR, to: -HOUR });
		await pass(p, 60, { from: HOUR, to: 3 * HOUR });
		await pass(p, 50, { enabled: false });
		expect(await runningPassLevel(p.userId, new Date())).toBe(12);
		expect((await levels(p.steamId)).body.battlepass).toBe(12);
	});

	test("only ended or future passes, or level 0 in a running one: null", async () => {
		const p = await makePlayer();
		await pass(p, 40, { from: -3 * HOUR, to: -HOUR });
		await pass(p, 60, { from: HOUR, to: 3 * HOUR });
		expect((await levels(p.steamId)).body.battlepass).toBeNull();
		clearCache("social:levels:");
		await pass(p, 0);
		expect((await levels(p.steamId)).body.battlepass).toBeNull();
	});
});

describe("privacy", () => {
	async function veteran(extra: Record<string, unknown> = {}) {
		const cat = await seedCatalogue();
		const p = await makePlayer({ score: 5000, ...extra });
		await slot(
			p,
			cat.trails.map((i) => i._id)
		);
		await grantItems(p, cat.cards[0]?._id as mongoose.Types.ObjectId, 1);
		await addSeasonXp({
			now: new Date(),
			steamId: p.steamId,
			userId: p.userId,
			xp: 2500,
		});
		await pass(p, 9);
		return p;
	}

	const full = (body: PlayerLevelsResponse) => {
		expect(body.career).toBe(5);
		expect(body.season).toBe(3);
		// Two trails, one finished section: 2 + 25 = 27 points, level 3.
		expect(body.items).toEqual({ complete: false, level: 3 });
		expect(body.cards).toEqual({ complete: false, level: 1 });
		expect(body.battlepass).toBe(9);
	};

	test("a private profile shows others only the career level, never publicly cached; owner and staff see everything", async () => {
		const hidden = await veteran({ settings: { privateProfile: true } });
		const other = await makePlayer();
		// The owner reads first: their cached copy must not reach anyone else.
		const own = await levels(hidden.steamId, hidden);
		full(own.body);
		expect(own.cache).toBe(NOT_SHARED);

		const blank = {
			battlepass: null,
			cards: null,
			career: 5,
			items: null,
			season: null,
		};
		for (const viewer of [undefined, other]) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time
			const res = await levels(hidden.steamId, viewer);
			expect(res.status).toBe(200);
			expect(res.body).toEqual(blank);
			expect(res.cache).toBe(NOT_SHARED);
		}
		const staff = await levels(hidden.steamId, {
			role: "mod",
			userId: other.userId,
		});
		full(staff.body);
		expect(staff.cache).toBe(NOT_SHARED);
	});

	test("a private inventory hides the card collector from everyone but the owner", async () => {
		const p = await veteran({ settings: { privateInventory: true } });
		const other = await makePlayer();
		const anon = await levels(p.steamId);
		expect(anon.body.cards).toBeNull();
		expect(anon.body.items).toEqual({ complete: false, level: 3 });
		expect(anon.body.season).toBe(3);
		expect(anon.cache).toBe(NOT_SHARED);
		expect((await levels(p.steamId, other)).body.cards).toBeNull();
		full((await levels(p.steamId, p)).body);
	});

	test("a public profile is the same for everyone and cached publicly", async () => {
		const p = await veteran();
		const anon = await levels(p.steamId);
		full(anon.body);
		expect(anon.cache).toBe(PUBLIC_CACHE);
	});
});
