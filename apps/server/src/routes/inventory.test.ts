// HTTP tests for /api/inventory spend/mutation paths: every retry-sensitive
// route requires an Idempotency-Key, replays return the stored response
// without repeating the effect, and concurrent duplicates apply once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import { LOADOUT_SLOTS } from "../services/inventory";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	CollectionSlotModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { grantItems } = await import("../services/inventory/testing");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 0;
async function makeUser(role: string): Promise<TestUser> {
	n += 1;
	const steamId = `765611980000${String(10_000 + n)}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({ name: `${role}-${n}`, steamId, userId: user.id });
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	user: TestUser,
	{ body, key }: { body?: unknown; key?: string | null } = {}
) => {
	const headers: Record<string, string> = {
		cookie: user.cookie,
		origin: ORIGIN,
	};
	if (key) {
		headers["idempotency-key"] = key;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(`/api/inventory${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

const owner = (u: TestUser) => ({
	steamId: u.steamId,
	userId: new mongoose.Types.ObjectId(u.id),
});

let seq = 0;
async function makeItem(fields: Record<string, unknown>) {
	seq += 1;
	const [doc] = await StoreItemModel.create([
		{
			name: `Item ${seq}`,
			quality: "Common",
			type: "Miscellaneous",
			...fields,
		},
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	return doc;
}

/**
 * A chest of `quality` and something it can drop (its own rarity and the
 * next, for the 3% upgrade). Price 0 keeps the chest itself out of drops.
 */
async function makeChest(quality: string, name?: string) {
	await makeItem({ price: 500, quality });
	await makeItem({ price: 500, quality: "Epic" });
	return makeItem({
		function: "Chest",
		price: 0,
		quality,
		...(name && { name }),
	});
}

const balance = async (u: TestUser) =>
	(await ProfileModel.findOne({ userId: u.id }).lean())?.credits ?? -1;

interface SpendCase {
	body?: unknown;
	/** Assert the effect happened exactly once. */
	check: () => Promise<void>;
	method: string;
	path: string;
	user: TestUser;
}

let member: TestUser;
let staff: TestUser;

beforeAll(async () => {
	member = await makeUser("user");
	staff = await makeUser("admin");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** Every retry-sensitive inventory mutation, freshly set up per call. */
const SPEND_PATHS: Record<string, () => Promise<SpendCase>> = {
	"craft set": async () => {
		await StoreItemModel.deleteMany({ type: "Trading Card" });
		const cards = await Promise.all(
			Array.from({ length: 9 }, (_, i) =>
				makeItem({ legacyId: 3201 + i, type: "Trading Card" })
			)
		);
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		// Two full sets: a repeated craft would succeed if not deduplicated.
		await Promise.all(
			cards.map((card) => grantItems(owner(member), card._id, 2))
		);
		return {
			body: { series: 1 },
			check: async () => {
				expect(
					await InventoryItemModel.countDocuments({
						itemId: { $in: cards.map((c) => c._id) },
						userId: member.id,
					})
				).toBe(9);
			},
			method: "POST",
			path: "/cards/craft",
			user: member,
		};
	},
	delete: async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner(member), item._id);
		return {
			check: async () => {
				expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
			},
			method: "DELETE",
			path: `/items/${id}`,
			user: member,
		};
	},
	"open chest": async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		await makeItem({ price: 500, quality: "Rare" });
		const [id] = await grantItems(owner(member), chest._id);
		const before = await InventoryItemModel.countDocuments({
			userId: member.id,
		});
		return {
			body: { ids: [String(id)] },
			check: async () => {
				expect(
					await InventoryItemModel.countDocuments({ userId: member.id })
				).toBe(before);
				expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
			},
			method: "POST",
			path: "/chests/open",
			user: member,
		};
	},
	"open the next chests by count": async () => {
		// Its own player: chests other cases leave behind would come first.
		const player = await makeUser("user");
		const chest = await makeChest("Rare");
		await grantItems(owner(player), chest._id, 3);
		return {
			body: { count: 2 },
			check: async () => {
				expect(
					await InventoryItemModel.countDocuments({
						itemId: chest._id,
						userId: player.id,
					})
				).toBe(1);
			},
			method: "POST",
			path: "/chests/open",
			user: player,
		};
	},
	sell: async () => {
		const item = await makeItem({ price: 1000 });
		const [id] = await grantItems(owner(member), item._id);
		const start = await balance(member);
		return {
			check: async () => {
				expect(await balance(member)).toBe(start + 600);
				expect(
					await LedgerEntryModel.countDocuments({
						refId: String(id),
						reason: "inventory.sell",
					})
				).toBe(1);
			},
			method: "POST",
			path: `/items/${id}/sell`,
			user: member,
		};
	},
	"slot into collection": async () => {
		const item = await makeItem({ price: 100, quality: "Rare", type: "Emote" });
		const [id] = await grantItems(owner(member), item._id);
		return {
			check: async () => {
				expect(
					await CollectionSlotModel.countDocuments({ itemId: item._id })
				).toBe(1);
			},
			method: "POST",
			path: `/items/${id}/slot`,
			user: member,
		};
	},
	"titanium grant": async () => {
		const base = await makeItem({ price: 900, type: "Badge" });
		return {
			body: { itemId: String(base._id), steamId: member.steamId },
			check: async () => {
				const variant = await StoreItemModel.findOne({
					name: base.name,
					quality: "Titanium",
				}).lean();
				expect(
					await InventoryItemModel.countDocuments({ itemId: variant?._id })
				).toBe(1);
				expect(
					await ServerLogModel.countDocuments({
						message: { $regex: `Titanium ${base.name}$` },
					})
				).toBe(1);
			},
			method: "POST",
			path: "/admin/titanium",
			user: staff,
		};
	},
	"use gift card": async () => {
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const [id] = await grantItems(owner(member), card._id);
		const start = await balance(member);
		return {
			check: async () => {
				expect(await balance(member)).toBe(start + 1000);
			},
			method: "POST",
			path: `/items/${id}/use`,
			user: member,
		};
	},
};

describe("inventory spend paths over HTTP", () => {
	for (const [name, setup] of Object.entries(SPEND_PATHS)) {
		describe(name, () => {
			// Fixtures are built in a hook, not in the timed test body.
			let c: SpendCase;
			beforeEach(async () => {
				c = await setup();
			});

			test("requires an Idempotency-Key", async () => {
				const res = await call(c.method, c.path, c.user, {
					body: c.body,
					key: null,
				});
				expect(res.status).toBe(400);
				const body = (await res.json()) as { error: { code: string } };
				expect(body.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
			});

			test("an exact replay returns the stored response once", async () => {
				const key = randomUUID();
				const first = await call(c.method, c.path, c.user, {
					body: c.body,
					key,
				});
				expect(first.status).toBe(200);
				const firstBody = await first.json();
				const second = await call(c.method, c.path, c.user, {
					body: c.body,
					key,
				});
				expect(second.status).toBe(200);
				expect(second.headers.get("idempotent-replayed")).toBe("true");
				expect(await second.json()).toEqual(firstBody);
				await c.check();
			});

			test("concurrent duplicates apply the effect once", async () => {
				const key = randomUUID();
				const responses = await Promise.all(
					Array.from({ length: 6 }, () =>
						call(c.method, c.path, c.user, { body: c.body, key })
					)
				);
				const fresh = responses.filter(
					(r) => r.status === 200 && !r.headers.get("idempotent-replayed")
				);
				expect(fresh).toHaveLength(1);
				for (const r of responses) {
					expect([200, 409]).toContain(r.status);
				}
				await c.check();
			});
		});
	}
});

describe("loadout over HTTP", () => {
	test("selling the equipped item empties the slot", async () => {
		const item = await makeItem({ price: 1000, type: "Emote" });
		const [id] = await grantItems(owner(member), item._id);
		const equip = await call("PUT", "/loadout/0/2", member, {
			body: { inventoryId: String(id) },
		});
		expect(equip.status).toBe(200);
		const sold = await call("POST", `/items/${id}/sell`, member, {
			key: randomUUID(),
		});
		expect(sold.status).toBe(200);
		const loadout = (await (await call("GET", "/loadout", member)).json()) as {
			presets: { slots: { item: unknown; slot: number }[] }[];
		};
		const slot = loadout.presets[0]?.slots.find((s) => s.slot === 2);
		expect(slot?.item).toBeNull();
	});

	test("the name tag slot after the name can be equipped and emptied", async () => {
		const item = await makeItem({ price: 1000, type: "Name Tag" });
		const [id] = await grantItems(owner(member), item._id);
		const equip = await call("PUT", "/loadout/0/60", member, {
			body: { inventoryId: String(id) },
		});
		expect(equip.status).toBe(200);
		const empty = await call("DELETE", "/loadout/0/60", member);
		expect(empty.status).toBe(200);
		// One past the last slot of the catalogue (text item slots end it) is
		// still refused.
		const last = Math.max(...LOADOUT_SLOTS.map((s) => s.slot));
		const beyond = await call("DELETE", `/loadout/0/${last + 1}`, member);
		expect(beyond.status).toBe(400);
	});

	test("domain errors keep their code", async () => {
		const res = await call(
			"POST",
			`/items/${new mongoose.Types.ObjectId()}/sell`,
			member,
			{ key: randomUUID() }
		);
		expect(res.status).toBe(404);
		const body = (await res.json()) as { error: { code: string } };
		expect(body.error.code).toBe("ITEM_NOT_FOUND");
	});
});

describe("chests over HTTP", () => {
	interface Page {
		items: { id: string; name: string }[];
		pages: number;
		total: number;
	}
	const list = async (user: TestUser, query = "") =>
		(await (await call("GET", `/chests${query}`, user)).json()) as Page;

	test("pages the list in name order and opens by count after a skip", async () => {
		const player = await makeUser("user");
		const beta = await makeChest("Rare", "Beta Chest");
		const alpha = await makeChest("Rare", "Alpha Chest");
		const betas = await grantItems(owner(player), beta._id, 2);
		const alphas = await grantItems(owner(player), alpha._id, 3);

		const all = await list(player);
		expect(all.total).toBe(5);
		expect(all.pages).toBe(1);
		expect(all.items.map((i) => i.id)).toEqual(
			[...alphas, ...betas].map(String)
		);
		const first = await list(player, "?limit=2&page=1");
		expect(first).toMatchObject({ pages: 3, total: 5 });
		expect(first.items.map((i) => i.id)).toEqual(
			alphas.slice(0, 2).map(String)
		);
		const last = await list(player, "?limit=2&page=3");
		expect(last.items.map((i) => i.id)).toEqual([String(betas[1])]);
		expect((await call("GET", "/chests?limit=0", player)).status).toBe(400);

		// The first chest failed earlier in this run, so the next two are asked.
		const opened = await call("POST", "/chests/open", player, {
			body: { count: 2, skip: 1 },
			key: randomUUID(),
		});
		expect(opened.status).toBe(200);
		const body = (await opened.json()) as { results: { chestId: string }[] };
		expect(body.results.map((r) => r.chestId)).toEqual(
			alphas.slice(1, 3).map(String)
		);
		// What the two dropped is listed too when it is a chest, so only these.
		const left = (await list(player)).items.filter((i) =>
			[alpha.name, beta.name].includes(i.name)
		);
		expect(left.map((i) => i.id)).toEqual([alphas[0], ...betas].map(String));
	});

	test("count past the last chest opens what is there, none is an error", async () => {
		const player = await makeUser("user");
		const chest = await makeChest("Rare");
		await grantItems(owner(player), chest._id, 1);
		const res = await call("POST", "/chests/open", player, {
			body: { count: 5 },
			key: randomUUID(),
		});
		expect(res.status).toBe(200);
		expect(((await res.json()) as { results: unknown[] }).results).toHaveLength(
			1
		);
		// The drop may itself be a chest (one from another case): clear it out.
		await InventoryItemModel.deleteMany({ userId: player.id });
		const none = await call("POST", "/chests/open", player, {
			body: { count: 1 },
			key: randomUUID(),
		});
		expect(none.status).toBe(400);
		const err = (await none.json()) as { error: { code: string } };
		expect(err.error.code).toBe("NO_CHESTS");
	});
});
