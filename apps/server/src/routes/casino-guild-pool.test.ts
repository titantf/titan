// The prize pool of a guild (#6339) through the API: what goes in, the one way
// out, and that no item is lost or doubled, also in a race.
import { beforeEach, describe, expect, test } from "bun:test";
import type { GiveawayRow } from "@hype/contracts/casino";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import { GUILD_POOL, type GuildPool } from "@hype/contracts/guild-pool";
import { NEW_MEMBER_WAIT_MS } from "@hype/contracts/guilds-rules";

import {
	call,
	callApi,
	clearCache,
	crew,
	db,
	errorCode,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const {
	BankItemModel,
	GiveawayItemModel,
	GiveawayModel,
	GuildMemberModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	TradeBanModel,
	UserModel,
	WITH_GUILD_ONLY,
} = db;
const { drawExpiredGiveaways } = await import("../services/casino/giveaway");
const { eraseAccount } = await import("../services/core/account-data/delete");
const { heldRowsOf, inventoryOf, makeStakeItems } = await import(
	"../services/casino/test-helpers"
);

registerGuildTestDb();

const oid = (id: string) => new mongoose.Types.ObjectId(id);

let guild: Awaited<ReturnType<typeof crew>>["guild"];
let giver: TestUser;
let member: TestUser;
let officer: TestUser;
let owner: TestUser;

/** Signed in with Steam a month ago: old enough to give items away. */
async function settle({ id, steamId }: TestUser) {
	await UserModel.collection.updateOne(
		{ _id: oid(id) },
		{ $set: { createdAt: new Date(Date.now() - 30 * 86_400_000), steamId } }
	);
}

async function player(): Promise<TestUser> {
	const user = await makeUser();
	await settle(user);
	return user;
}

/** In the guild long enough to enter its giveaways. */
const joinedLongAgo = (user: TestUser) =>
	GuildMemberModel.updateOne(
		{ userId: user.id },
		{ $set: { joinedAt: new Date(Date.now() - 2 * NEW_MEMBER_WAIT_MS) } }
	);

beforeEach(async () => {
	({ guild, member, officer, owner } = await crew());
	giver = await player();
	expect((await call("POST", `/${guild.tag}/join`, giver)).status).toBe(200);
	await Promise.all([member, officer, owner].map(settle));
	await Promise.all([giver, member, officer, owner].map(joinedLongAgo));
	clearCache();
}, 60_000);

const stake = ({ id, steamId }: TestUser, prices = [500, 750]) =>
	makeStakeItems({ steamId, userId: oid(id) }, prices);

const add = (user: TestUser | null, itemIds: string[]) =>
	callApi("POST", "/api/casino/guild-pool", user, { body: { itemIds } });

/** Put in the pool; the ids it has there, which a giveaway takes. */
async function pooled(user = giver, prices?: number[]): Promise<string[]> {
	const before = new Set(await inPool());
	const res = await add(user, await stake(user, prices));
	expect(res.status).toBe(201);
	return (await inPool()).filter((id) => !before.has(id));
}

const inPool = async () =>
	(await heldRowsOf(guild.id)).map(({ _id }) => String(_id));

const itemsOf = async (user: TestUser) => (await inventoryOf(user.id)).length;

async function read(user: TestUser): Promise<GuildPool> {
	const res = await callApi("GET", "/api/casino/guild-pool", user);
	expect(res.status).toBe(200);
	return (await res.json()) as GuildPool;
}

const casino = (method: string, path: string, user: TestUser, body?: unknown) =>
	callApi(method, `/api/casino/giveaways${path}`, user, { body });

const start = (
	user: TestUser,
	itemIds: string[],
	more: Record<string, unknown> = {}
) =>
	casino("POST", "", user, {
		durationSec: 86_400,
		fromPool: true,
		itemIds,
		maxEntries: 0,
		message: "",
		title: "Pool party",
		...more,
	});

async function given(itemIds: string[], from = officer): Promise<GiveawayRow> {
	const res = await start(from, itemIds);
	expect(res.status).toBeLessThan(300);
	return (await res.json()) as GiveawayRow;
}

const enter = (user: TestUser, { id }: Pick<GiveawayRow, "id">) =>
	casino("POST", `/${id}/join`, user, {});

const expire = ({ id }: Pick<GiveawayRow, "id">) =>
	GiveawayModel.updateOne(
		{ _id: id },
		{ $set: { endsAt: new Date(Date.now() - 1000) } }
	);

const stored = ({ id }: Pick<GiveawayRow, "id">) =>
	GiveawayModel.findById(id, null, WITH_GUILD_ONLY).orFail().lean();

const disband = () => call("DELETE", `/${guild.tag}`, owner);

const demote = (user: TestUser) =>
	call("PUT", `/${guild.tag}/members/${user.id}/rank`, owner, {
		body: { rank: "member" },
	});

async function refused(res: Response, status: number, code?: string) {
	expect(res.status).toBe(status);
	if (code) {
		expect(await errorCode(res)).toBe(code);
	}
}

describe("adding", () => {
	test("an item goes in from the inventory, and the page says who added it", async () => {
		await pooled();
		expect(await itemsOf(giver)).toBe(0);
		const pool = await read(member);
		expect(pool.canGive).toBe(false);
		expect(pool.items).toHaveLength(2);
		expect(pool.items[0]?.giver?.id).toBe(giver.id);
		expect((await read(officer)).canGive).toBe(true);
		expect((await read(owner)).canGive).toBe(true);
	});

	test("a wrapped present keeps its secret in the pool and in the log", async () => {
		const ids = await stake(giver, [900]);
		await InventoryItemModel.updateOne(
			{ _id: ids[0] },
			{ $set: { wrap: { at: new Date(), by: oid(giver.id) } } }
		);
		expect((await add(giver, ids)).status).toBe(201);
		expect((await read(member)).items[0]?.name).toBe(PRESENT_NAME);
		const log = await call("GET", `/${guild.tag}/activity`, member);
		const { items } = (await log.json()) as {
			items: { items?: string[]; kind: string }[];
		};
		expect(items.find(({ kind }) => kind === "pool_added")?.items).toEqual([
			PRESENT_NAME,
		]);
	});

	test("nobody else can add or look", async () => {
		const outsider = await player();
		const ids = await stake(outsider);
		await refused(await add(outsider, ids), 403, "NO_GUILD");
		expect(await itemsOf(outsider)).toBe(2);
		const pool = "/api/casino/guild-pool";
		await refused(await callApi("GET", pool, outsider), 404, "NO_GUILD");
		await refused(await callApi("GET", pool, null), 401);
		await refused(await add(null, ids), 401);
		// Items of somebody else are not theirs to add.
		expect((await add(member, ids)).status).toBeGreaterThanOrEqual(400);
		expect(await itemsOf(outsider)).toBe(2);
	});

	test("a trade ban stops it, as in giveaways", async () => {
		const ids = await stake(giver);
		await TradeBanModel.create({
			createdAt: new Date(),
			expiresAt: null,
			issuedById: oid(owner.id),
			reason: "Scamming",
			steamId: giver.steamId,
			userId: oid(giver.id),
		});
		expect((await add(giver, ids)).status).toBeGreaterThanOrEqual(400);
		expect(await itemsOf(giver)).toBe(2);
		expect(await inPool()).toHaveLength(0);
	});

	test("only members see it in the log", async () => {
		await pooled();
		const logOf = async (user: TestUser) =>
			await (await call("GET", `/${guild.tag}/activity`, user)).text();
		expect(await logOf(member)).toContain("pool_added");
		expect(await logOf(await player())).not.toContain("pool_added");
	});
});

describe("giving away", () => {
	test("an officer starts one, a member wins it", async () => {
		const ids = await pooled();
		const g = await given(ids);
		expect(await stored(g)).toMatchObject({ fromPool: true, guildOnly: true });
		expect(await inPool()).toHaveLength(0);
		const rows = await GiveawayItemModel.find(
			{ giveawayId: g.id },
			null,
			WITH_GUILD_ONLY
		).lean();
		expect(rows.map(({ userId }) => String(userId))).toEqual([
			giver.id,
			giver.id,
		]);
		await refused(await enter(officer, g), 403, "OWN");
		// Who added the items may win them like anyone else.
		expect((await enter(giver, g)).status).toBe(200);
		await expire(g);
		await drawExpiredGiveaways();
		expect(String((await stored(g)).winnerId)).toBe(giver.id);
		expect(await itemsOf(giver)).toBe(2);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
	});

	test("nobody wins: the items lie in the pool again, still from their giver", async () => {
		const ids = await pooled();
		const g = await given(ids);
		await expire(g);
		await drawExpiredGiveaways();
		const ended = await stored(g);
		expect(ended).toMatchObject({ returnedToHost: true, status: "ended" });
		expect(await itemsOf(officer)).toBe(0);
		expect((await inPool()).toSorted()).toEqual(ids.toSorted());
		expect((await read(member)).items[0]?.giver?.id).toBe(giver.id);
		// And they can be given away again.
		await given(ids, owner);
	});

	test("it cannot be arranged who is in time for it", async () => {
		const ids = await pooled();
		await refused(
			await start(officer, ids, { maxEntries: 1 }),
			400,
			"POOL_ENTRIES"
		);
		const { lengths } = (await (
			await casino("GET", "/options", officer)
		).json()) as { lengths: number[] };
		const short = lengths.find((sec) => sec < GUILD_POOL.minLengthSec);
		if (short) {
			await refused(
				await start(officer, ids, { durationSec: short }),
				400,
				"POOL_LENGTH"
			);
		}
		expect(await inPool()).toHaveLength(2);
	});

	test("items of a giver with a trade ban stay in the pool", async () => {
		const ids = await pooled();
		await TradeBanModel.create({
			createdAt: new Date(),
			expiresAt: null,
			issuedById: oid(owner.id),
			reason: "Scamming",
			steamId: giver.steamId,
			userId: oid(giver.id),
		});
		await refused(await start(officer, ids), 409, "GIVER_BLOCKED");
		expect(await inPool()).toHaveLength(2);
	});
});

describe("every other way out is refused", () => {
	test("a member, the giver and an officer who lost the rank cannot start one", async () => {
		const ids = await pooled();
		await refused(await start(member, ids), 403, "RANK");
		await refused(await start(giver, ids), 403, "RANK");
		expect((await demote(officer)).status).toBe(200);
		await refused(await start(officer, ids), 403, "RANK");
		await refused(await start(await player(), ids), 403, "NO_GUILD");
		expect(await inPool()).toHaveLength(2);
	});

	test("an officer of another guild cannot take them", async () => {
		const ids = await pooled();
		const other = await crew();
		await settle(other.owner);
		await refused(await start(other.owner, ids), 409, "ITEM_UNAVAILABLE");
		expect(await inPool()).toHaveLength(2);
	});

	test("no giveaway takes them as the items of a player", async () => {
		const ids = await pooled();
		for (const user of [giver, officer]) {
			for (const guildOnly of [true, false]) {
				// biome-ignore lint/performance/noAwaitInLoops: one try after another names the one that gets through
				const res = await start(user, ids, { fromPool: undefined, guildOnly });
				expect(res.status).toBeGreaterThanOrEqual(400);
			}
		}
		expect((await add(giver, ids)).status).toBeGreaterThanOrEqual(400);
		expect(await inPool()).toHaveLength(2);
	});

	test("own items cannot be passed off as items of the pool", async () => {
		const ids = await stake(officer);
		await refused(await start(officer, ids), 409, "ITEM_UNAVAILABLE");
		expect(await itemsOf(officer)).toBe(2);
	});

	test("leaving the guild does not bring them back", async () => {
		await pooled();
		expect((await call("POST", `/${guild.tag}/leave`, giver)).status).toBe(200);
		expect(await itemsOf(giver)).toBe(0);
		expect((await read(member)).items).toHaveLength(2);
	});
});

describe("the giver deletes their account", () => {
	const erase = async ({ id, steamId }: TestUser) => {
		const { failed } = await eraseAccount({ steamId, userId: oid(id) });
		expect(failed).toEqual([]);
		clearCache();
	};

	test("the Guildmaster gets it when the guild is disbanded", async () => {
		await pooled();
		await pooled(member, [300]);
		await erase(giver);
		expect((await disband()).status).toBeLessThan(300);
		expect(await inPool()).toHaveLength(0);
		const all = [giver, member, owner];
		expect(await Promise.all(all.map(itemsOf))).toEqual([0, 1, 2]);
		const told = await NotificationModel.distinct("recipientId", {
			type: "guild.pool.returned",
		});
		expect(told.map(String).sort()).toEqual([member.id, owner.id].sort());
	});

	test("what they gave stays in the pool, without their name", async () => {
		const ids = await pooled();
		await erase(giver);
		expect((await inPool()).sort()).toEqual([...ids].sort());
		expect((await read(member)).items.map((item) => item.giver)).toEqual([
			null,
			null,
		]);
		expect(await BankItemModel.exists({ steamId: giver.steamId })).toBeNull();
		expect((await start(officer, ids)).status).toBeLessThan(300);
	});

	test("the winner of a running giveaway still gets every item", async () => {
		const g = await given(await pooled());
		expect((await enter(member, g)).status).toBe(200);
		await erase(giver);
		await expire(g);
		await drawExpiredGiveaways();
		expect(String((await stored(g)).winnerId)).toBe(member.id);
		expect(await itemsOf(member)).toBe(2);
		expect(await itemsOf(giver)).toBe(0);
	});
});

describe("disbanding", () => {
	test("each item goes back to who added it, also out of a giveaway", async () => {
		const running = await pooled(giver, [100]);
		await pooled(giver, [200]);
		await pooled(member, [300, 400]);
		const g = await given(running);
		expect((await enter(member, g)).status).toBe(200);
		expect((await disband()).status).toBeLessThan(300);
		expect(await stored(g)).toMatchObject({
			returnedToHost: true,
			status: "ended",
		});
		expect(await itemsOf(giver)).toBe(2);
		expect(await itemsOf(member)).toBe(2);
		expect(await itemsOf(officer)).toBe(0);
		expect(await inPool()).toHaveLength(0);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
		for (const user of [giver, member]) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: one player after another
				await NotificationModel.countDocuments({
					recipientId: oid(user.id),
					type: "guild.pool.returned",
				})
			).toBe(1);
		}
	});
});

describe("at the same moment", () => {
	test("two giveaways want one item: one of them gets it", async () => {
		const ids = await pooled();
		const results = await Promise.all([
			start(officer, ids),
			start(owner, ids.slice(0, 1)),
		]);
		const ok = results.filter(({ status }) => status < 300);
		expect(ok).toHaveLength(1);
		const held = await BankItemModel.countDocuments({
			"lockRef.refType": "Giveaway",
			_id: { $in: ids.map(oid) },
			locked: true,
		});
		expect(held + (await inPool()).length).toBe(2);
	});

	test("one item added twice goes in once", async () => {
		const ids = await stake(giver);
		const results = await Promise.all([add(giver, ids), add(giver, ids)]);
		expect(results.filter(({ status }) => status === 201)).toHaveLength(1);
		expect(await inPool()).toHaveLength(2);
		expect(await itemsOf(giver)).toBe(0);
	});

	test("two members add: both land", async () => {
		const [a, b] = await Promise.all([stake(giver), stake(member)]);
		const results = await Promise.all([add(giver, a), add(member, b)]);
		expect(results.map(({ status }) => status)).toEqual([201, 201]);
		expect(await inPool()).toHaveLength(4);
	});

	test("adding and disbanding: the giver ends with the items", async () => {
		const ids = await stake(giver);
		const [res, gone] = await Promise.all([add(giver, ids), disband()]);
		expect(res.status).toBeLessThan(500);
		expect(gone.status).toBeLessThan(300);
		expect(await inPool()).toHaveLength(0);
		expect(await itemsOf(giver)).toBe(2);
	});

	test("the draw and disbanding: won once, or back with the giver", async () => {
		const g = await given(await pooled());
		expect((await enter(member, g)).status).toBe(200);
		await expire(g);
		const [gone] = await Promise.all([disband(), drawExpiredGiveaways()]);
		expect(gone.status).toBeLessThan(300);
		await drawExpiredGiveaways();
		const { returnedToHost, status } = await stored(g);
		expect(status).toBe("ended");
		expect(await itemsOf(giver)).toBe(returnedToHost ? 2 : 0);
		expect(await itemsOf(member)).toBe(returnedToHost ? 0 : 2);
		expect(await inPool()).toHaveLength(0);
		expect(await heldRowsOf(g.id)).toHaveLength(0);
	});

	test("starting one and losing the rank: before it, or not at all", async () => {
		const ids = await pooled();
		const [res] = await Promise.all([start(officer, ids), demote(officer)]);
		expect(res.status).toBeLessThan(500);
		expect(await inPool()).toHaveLength(res.status < 300 ? 0 : 2);
	});
});
