// /api/items through the real app with the switch on (rest.md M-1). A player
// whose inventory or profile is private is "A private player" on every read
// that names players: one copy's history (holder and past owners), the
// recent moves of a store item, the drops feed, its player filter and the
// summary. The player themself and staff (mod and up) see the name, and only
// on the per-viewer history read; the cached reads mask it for everybody.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	CollectionResponse,
	InventoryPage,
} from "@hype/contracts/inventory";
import {
	type DropsPage,
	type DropsSummary,
	type HistoryPlayer,
	type ItemHistory,
	PRIVATE_PLAYER_NAME,
	type RecentHistory,
} from "@hype/contracts/item-history";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { invalidateStoreCatalog } = await import(
	"../services/inventory/catalog-cache"
);
const { clearDropsCache } = await import("../services/inventory/drops-views");
const { makeStoreItem, rowIdOf, sendTrade, serialOfRow } = await import(
	"../services/inventory/history-test-helpers"
);
const { grantItems } = await import("../services/inventory/items");
const { acceptOffer } = await import("../services/market/trades");
const { app, get, makeUser, origin } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;
type Setting = "privateInventory" | "privateProfile";

const SERVER = {
	id: new mongoose.Types.ObjectId(),
	map: "pl_upward",
	name: "Titan Payload #1",
};

const asPlayer = (u: User) => ({
	name: u.name,
	steamId: u.steamId,
	userId: new mongoose.Types.ObjectId(u.id),
});

/** One unboxed copy on the test server; returns its serial. */
async function unbox(user: User, storeItemId: unknown): Promise<number> {
	const [rowId] = await grantItems(
		asPlayer(user),
		String(storeItemId),
		1,
		undefined,
		{ cause: { origin: "chest", server: SERVER } }
	);
	if (!rowId) {
		throw new Error("nothing unboxed");
	}
	return serialOfRow(rowId);
}

const masked = (player: HistoryPlayer | null | undefined) =>
	expect(player).toEqual({
		avatar: "",
		name: PRIVATE_PLAYER_NAME,
		nameColor: "",
		private: true,
		steamId: null,
	});

const named = (player: HistoryPlayer | null | undefined, user: User) =>
	expect(player).toMatchObject({ name: user.name, steamId: user.steamId });

let hidden: User;
let pub: User;
let staff: User;
let stranger: User;
let itemId: string;
/** A copy the hidden player unboxed and traded to `pub`. */
let tradedSerial: number;
/** A copy the hidden player unboxed and still holds. */
let keptSerial: number;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** Fresh players and copies, then `setting` turned on for `hidden`. */
async function setUp(setting: Setting) {
	await clearTestDatabase();
	clearDropsCache();
	hidden = await makeUser("Hidden Heavy");
	pub = await makeUser("Public Pyro");
	staff = await makeUser("Staff Spy", "mod");
	stranger = await makeUser("Stranger Scout");
	const hat = await makeStoreItem({ name: "Drop Hat" });
	itemId = String(hat._id);
	tradedSerial = await unbox(hidden, itemId);
	keptSerial = await unbox(hidden, itemId);
	await unbox(pub, itemId);
	await acceptOffer(
		asPlayer(pub),
		await sendTrade(asPlayer(hidden), asPlayer(pub), [
			await rowIdOf(tradedSerial),
		])
	);
	// Turned on after the trade: a private inventory cannot be traded with.
	await ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(hidden.id) },
		{ $set: { [`settings.${setting}`]: true } }
	);
	clearDropsCache();
}

for (const setting of ["privateInventory", "privateProfile"] as const) {
	describe(`a player with ${setting}`, () => {
		beforeEach(() => setUp(setting), 60_000);

		test("GET /history/:serial masks the holder for the public and strangers only", async () => {
			const path = `/api/items/history/${keptSerial}`;
			for (const viewer of [undefined, stranger]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				const { body, status } = await get<ItemHistory>(path, viewer);
				expect(status).toBe(200);
				masked(body.state.holder);
				for (const event of body.events) {
					masked(event.to);
				}
				expect(JSON.stringify(body)).not.toContain(hidden.steamId);
				expect(JSON.stringify(body)).not.toContain(hidden.name);
			}
			for (const viewer of [hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				const { body } = await get<ItemHistory>(path, viewer);
				named(body.state.holder, hidden);
				// The flag still tells the viewer the name is hidden from others.
				expect(body.state.holder?.private).toBe(true);
			}
		});

		test("GET /history/:serial masks a past owner, not the public new owner", async () => {
			const path = `/api/items/history/${tradedSerial}`;
			const { body } = await get<ItemHistory>(path);
			named(body.state.holder, pub);
			const traded = body.events.find((e) => e.event === "traded");
			masked(traded?.from);
			named(traded?.to, pub);
			masked(body.events.find((e) => e.event === "created")?.to);
			// The owners list: the new owner since the trade, then the past
			// owner (masked) from the unbox until the trade.
			const [now, before] = body.owners;
			expect(body.owners).toHaveLength(2);
			named(now?.player, pub);
			expect(now).toMatchObject({ how: "traded", until: null });
			masked(before?.player);
			expect(before).toMatchObject({ how: "created", until: now?.from });
			expect(JSON.stringify(body.owners)).not.toContain(hidden.name);
			const own = await get<ItemHistory>(path, hidden);
			named(own.body.events.find((e) => e.event === "traded")?.from, hidden);
			named(own.body.owners[1]?.player, hidden);
			const mod = await get<ItemHistory>(path, staff);
			named(mod.body.events.find((e) => e.event === "traded")?.from, hidden);
		});

		test("GET /history/:serial is never publicly cacheable", async () => {
			const res = await app.request(`/api/items/history/${keptSerial}`, {
				headers: { origin },
			});
			expect(res.headers.get("cache-control") ?? "").not.toContain("public");
		});

		test("GET /:storeItemId/recent-history is cached, so it masks for everybody", async () => {
			for (const viewer of [undefined, hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time, so the later ones are served what the first one cached
				const { body, status } = await get<RecentHistory>(
					`/api/items/${itemId}/recent-history`,
					viewer
				);
				expect(status).toBe(200);
				const traded = body.items.find((m) => m.serial === tradedSerial);
				masked(traded?.from);
				named(traded?.to, pub);
				expect(JSON.stringify(body)).not.toContain(hidden.steamId);
			}
		});

		test("GET /drops masks the player's rows for everybody, owner and staff too", async () => {
			for (const viewer of [undefined, hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time, so the later ones are served what the first one cached
				const { body, status } = await get<DropsPage>(
					"/api/items/drops",
					viewer
				);
				expect(status).toBe(200);
				expect(body.items).toHaveLength(3);
				const mine = body.items.filter((r) => r.player.private);
				expect(mine).toHaveLength(2);
				for (const row of mine) {
					masked(row.player);
					expect(row).toMatchObject({
						how: "unbox",
						item: { name: "Drop Hat" },
						server: { map: SERVER.map, name: SERVER.name },
					});
				}
				named(body.items.find((r) => !r.player.private)?.player, pub);
				expect(JSON.stringify(body)).not.toContain(hidden.steamId);
			}
		});

		test("GET /drops?player= lists nothing for the player, for anybody", async () => {
			for (const viewer of [undefined, hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time, so the later ones are served what the first one cached
				const { body } = await get<DropsPage>(
					`/api/items/drops?player=${hidden.steamId}`,
					viewer
				);
				expect(body).toEqual({ items: [], nextCursor: null });
			}
			const { body } = await get<DropsPage>(
				`/api/items/drops?player=${pub.steamId}`
			);
			expect(body.items).toHaveLength(1);
			named(body.items[0]?.player, pub);
		});

		test("GET /drops/summary masks the player in the best of the day", async () => {
			for (const viewer of [undefined, hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time, so the later ones are served what the first one cached
				const { body, status } = await get<DropsSummary>(
					"/api/items/drops/summary",
					viewer
				);
				expect(status).toBe(200);
				expect(body.today).toBe(3);
				expect(body.best).toHaveLength(3);
				for (const row of body.best.filter((r) => r.player.private)) {
					masked(row.player);
				}
				expect(body.best.filter((r) => r.player.private)).toHaveLength(2);
				expect(body.servers).toEqual([
					{ id: String(SERVER.id), name: SERVER.name, notable: 3, total: 3 },
				]);
				expect(JSON.stringify(body)).not.toContain(hidden.steamId);
				clearDropsCache();
			}
		});
	});
}

describe("the owner of an inventory", () => {
	beforeEach(() => setUp("privateProfile"), 60_000);

	test("says whether their profile is private", async () => {
		const ownerOf = async (user: User) =>
			(
				await get<InventoryPage>(
					`/api/inventory/users/${user.steamId}/items`,
					user
				)
			).body.owner;
		expect(await ownerOf(hidden)).toMatchObject({
			privateInventory: false,
			privateProfile: true,
		});
		expect(await ownerOf(pub)).toMatchObject({ privateProfile: false });
	});

	test("a private profile hides their items, collection and pets", async () => {
		const paths = [
			`/api/inventory/users/${hidden.steamId}/items`,
			`/api/inventory/collection/${hidden.steamId}?view=book`,
			`/api/inventory/collection/${hidden.steamId}?view=checklist`,
			`/api/pets/book/${hidden.steamId}`,
		];
		for (const path of paths) {
			for (const viewer of [undefined, stranger]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				const { body, status } = await get<{ error?: { code?: string } }>(
					path,
					viewer
				);
				expect(status).toBe(403);
				expect(body.error?.code).toBe("PRIVATE_PROFILE");
			}
			for (const viewer of [hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				expect((await get(path, viewer)).status).toBe(200);
			}
		}
	});
});

describe("one item of a private profile", () => {
	beforeEach(() => setUp("privateProfile"), 60_000);

	test("opens for its owner and moderators only", async () => {
		const path = `/api/inventory/items/${await rowIdOf(keptSerial)}`;
		for (const [viewer, status] of [
			[undefined, 404],
			[stranger, 404],
			[hidden, 200],
			[staff, 200],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
			expect((await get(path, viewer)).status).toBe(status);
		}
	});
});

describe("a private inventory", () => {
	beforeEach(() => setUp("privateInventory"), 60_000);

	test("opens for its owner and moderators only", async () => {
		const list = `/api/inventory/users/${hidden.steamId}/items`;
		const paths = [
			[list, 403],
			[`/api/inventory/items/${await rowIdOf(keptSerial)}`, 404],
			[`/api/inventory/collection/${hidden.steamId}?view=book`, 403],
			[`/api/inventory/collection/${hidden.steamId}?view=checklist`, 403],
			[`/api/pets/book/${hidden.steamId}`, 403],
		] as const;
		for (const [path, refused] of paths) {
			for (const [viewer, status] of [
				[undefined, refused],
				[stranger, refused],
				[hidden, 200],
				[staff, 200],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				expect((await get(path, viewer)).status).toBe(status);
			}
		}
		// A moderator looks; nothing there is theirs to use.
		const { body } = await get<InventoryPage>(list, staff);
		expect(body.mode).toBe("inspect");
		expect(body.owner.isOwner).toBe(false);
	});

	test("a moderator's checklist ticks what the player has", async () => {
		const emote = await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		invalidateStoreCatalog();
		await unbox(hidden, emote._id);
		const { body } = await get<CollectionResponse>(
			`/api/inventory/collection/${hidden.steamId}?view=checklist`,
			staff
		);
		expect(body.count).toBe(1);
	});
});

describe("a public player", () => {
	beforeEach(async () => {
		await setUp("privateInventory");
		await ProfileModel.updateOne(
			{ userId: new mongoose.Types.ObjectId(hidden.id) },
			{ $set: { settings: {} } }
		);
		clearDropsCache();
	}, 60_000);

	test("is named on every read", async () => {
		const history = await get<ItemHistory>(`/api/items/history/${keptSerial}`);
		named(history.body.state.holder, hidden);
		expect(history.body.state.holder?.private).toBe(false);
		const drops = await get<DropsPage>(
			`/api/items/drops?player=${hidden.steamId}`
		);
		expect(drops.body.items).toHaveLength(2);
		for (const row of drops.body.items) {
			named(row.player, hidden);
		}
	});
});
