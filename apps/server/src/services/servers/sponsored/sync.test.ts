// Sponsored servers by GameServer id (#672 S2) against the real database:
// the sync job backfills rows from active Startup orders (idempotent, no
// rows for unmatched orders), ends rows whose order is over or moved, leaves
// staff choices alone; the sponsor lookup uses the row and falls back to the old
// IP match only while a server has no row.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	GameServerModel,
	mongoose,
	ProfileModel,
	SponsoredServerModel,
	StartupOrderModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { findServerSponsor } from "./lookup";
import { syncSponsoredServers } from "./sync";

const OWNER = new mongoose.Types.ObjectId();
const OWNER_STEAM = "76561198000000501";
const DAY = 86_400_000;
let orderNumber = 0;

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[GameServerModel, SponsoredServerModel, StartupOrderModel].map((m) =>
			m.syncIndexes()
		)
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearTestDatabase();
	await ProfileModel.create({
		name: "Owner",
		steamId: OWNER_STEAM,
		userId: OWNER,
	});
});

const server = (address: string) =>
	GameServerModel.create({ address, region: "SEA" });

const order = (ip: string, extra: Record<string, unknown> = {}) => {
	orderNumber += 1;
	return StartupOrderModel.create({
		amountCents: 1000,
		gamemode: "MvM",
		ip,
		nextPaymentAt: new Date(Date.now() + 10 * DAY),
		number: orderNumber,
		plan: "Monthly",
		region: "SEA",
		status: "active",
		userId: OWNER,
		...extra,
	});
};

describe("syncSponsoredServers", () => {
	test("an empty database: nothing to do, twice", async () => {
		const zero = { created: 0, ended: 0, skipped: 0, unmatched: 0, updated: 0 };
		expect(await syncSponsoredServers()).toEqual(zero);
		expect(await syncSponsoredServers()).toEqual(zero);
	});

	test("backfills matched orders once and counts the unmatched ones", async () => {
		const exact = await server("203.0.113.10:27015");
		const bare = await server("203.0.113.11:27015");
		await server("203.0.113.12:27015");
		await server("203.0.113.12:27016");
		const a = await order("203.0.113.10:27015", { plan: "Annually" });
		await order("203.0.113.11");
		await order("203.0.113.12"); // two servers on that host: ambiguous
		await order("198.51.100.1:27015"); // no such server
		await order("203.0.113.10:27015", { status: "cancelled" });

		const first = await syncSponsoredServers();
		expect(first).toMatchObject({ created: 2, unmatched: 2, updated: 0 });
		expect(await SponsoredServerModel.countDocuments({})).toBe(2);
		const row = await SponsoredServerModel.findOne({
			gameServerId: exact._id,
		}).lean();
		expect(row).toMatchObject({
			active: true,
			plan: "Annually",
			source: "order",
			steamId: OWNER_STEAM,
		});
		expect(String(row?.orderId)).toBe(String(a._id));
		expect(
			await SponsoredServerModel.exists({ gameServerId: bare._id })
		).not.toBeNull();

		const second = await syncSponsoredServers();
		expect(second).toMatchObject({ created: 0, ended: 0, updated: 0 });
		expect(await SponsoredServerModel.countDocuments({})).toBe(2);
	});

	test("an order that ends ends its row; the row is kept", async () => {
		const s = await server("203.0.113.20:27015");
		const o = await order("203.0.113.20:27015");
		await syncSponsoredServers();
		await StartupOrderModel.updateOne(
			{ _id: o._id },
			{ $set: { status: "expired" } }
		);
		expect(await syncSponsoredServers()).toMatchObject({ ended: 1 });
		const row = await SponsoredServerModel.findOne({
			gameServerId: s._id,
		}).lean();
		expect(row?.active).toBe(false);
		expect(row?.endedAt).toBeInstanceOf(Date);
	});

	test("adopted rows and staff removals win over the order", async () => {
		const adopted = await server("203.0.113.30:27015");
		const removed = await server("203.0.113.31:27015");
		await SponsoredServerModel.create({
			gameServerId: adopted._id,
			source: "adopted",
			steamId: OWNER_STEAM,
			userId: OWNER,
		});
		await order("203.0.113.30:27015");
		const o = await order("203.0.113.31:27015");
		await SponsoredServerModel.create({
			active: false,
			gameServerId: removed._id,
			orderId: o._id,
			removedById: new mongoose.Types.ObjectId(),
			source: "order",
			userId: OWNER,
		});
		expect(await syncSponsoredServers()).toMatchObject({
			created: 0,
			skipped: 2,
			updated: 0,
		});
		const rows = await SponsoredServerModel.find({}).lean();
		expect(rows.map((r) => [r.source, r.active]).sort()).toEqual([
			["adopted", true],
			["order", false],
		]);
	});

	test("a sponsor staff edited and then removed stays off until a new order", async () => {
		const now = Date.now();
		const other = new mongoose.Types.ObjectId();
		const removed = async (address: string, userId: typeof OWNER) => {
			const s = await server(address);
			const o = await order(address, { startedAt: new Date(now - 9 * DAY) });
			// As "Edit sponsor" and then "Remove" leave it: without the order.
			await SponsoredServerModel.create({
				active: false,
				endedAt: new Date(now - DAY),
				gameServerId: s._id,
				removedById: new mongoose.Types.ObjectId(),
				source: "adopted",
				userId,
			});
			const row = () =>
				SponsoredServerModel.findOne({ gameServerId: s._id }).lean();
			return { order: o, row };
		};
		const same = await removed("203.0.113.32:27015", OWNER);
		// Staff had given this one to another player: it goes back to who pays.
		const given = await removed("203.0.113.33:27015", other);
		expect(await syncSponsoredServers()).toMatchObject({
			skipped: 1,
			updated: 1,
		});
		expect((await same.row())?.active).toBe(false);
		const back = await given.row();
		expect(back?.active).toBe(true);
		expect(String(back?.userId)).toBe(String(OWNER));

		await StartupOrderModel.updateOne(
			{ _id: same.order._id },
			{ $set: { status: "expired" } }
		);
		await order("203.0.113.32:27015", { startedAt: new Date(now) });
		await syncSponsoredServers();
		expect(await same.row()).toMatchObject({ active: true, source: "order" });
	});

	test("an adopted row past its paid time ends", async () => {
		const s = await server("203.0.113.40:27015");
		await SponsoredServerModel.create({
			gameServerId: s._id,
			paidUntil: new Date(Date.now() - DAY),
			source: "adopted",
			userId: OWNER,
		});
		expect(await syncSponsoredServers()).toMatchObject({ ended: 1 });
	});

	test("an active order keeps its server when its address matches none", async () => {
		const renamed = await server("203.0.113.41:27015");
		const shared = await server("203.0.113.42:27015");
		const deleted = await server("203.0.113.43:27015");
		const a = await order("203.0.113.41:27015");
		await order("203.0.113.42");
		await order("203.0.113.43:27015");
		expect(await syncSponsoredServers()).toMatchObject({ created: 3 });

		await GameServerModel.updateOne(
			{ _id: renamed._id },
			{ $set: { address: "203.0.113.44:27015" } }
		);
		await server("203.0.113.42:27016"); // the bare host is ambiguous now
		await GameServerModel.deleteOne({ _id: deleted._id });
		// The order is paid for another month meanwhile.
		const paidUntil = new Date(Date.now() + 40 * DAY);
		await StartupOrderModel.updateOne(
			{ _id: a._id },
			{ $set: { nextPaymentAt: paidUntil } }
		);

		// Only the row of the deleted server ends.
		expect(await syncSponsoredServers()).toMatchObject({
			created: 0,
			ended: 1,
			unmatched: 3,
			updated: 1,
		});
		const active = await SponsoredServerModel.find({ active: true }).lean();
		expect(active.map((r) => String(r.gameServerId)).sort()).toEqual(
			[renamed, shared].map((s) => String(s._id)).sort()
		);
		expect(
			active.find((r) => String(r.gameServerId) === String(renamed._id))
				?.paidUntil
		).toEqual(paidUntil);
	});

	test("an order that moves to another server leaves the old one", async () => {
		const from = await server("203.0.113.45:27015");
		const to = await server("203.0.113.46:27015");
		const o = await order("203.0.113.45:27015");
		await syncSponsoredServers();
		await StartupOrderModel.updateOne(
			{ _id: o._id },
			{ $set: { ip: "203.0.113.46:27015" } }
		);
		expect(await syncSponsoredServers()).toMatchObject({
			created: 1,
			ended: 1,
		});
		expect(await findServerSponsor(from)).toBeNull();
		expect(await findServerSponsor(to)).toMatchObject({
			userId: String(OWNER),
		});
	});

	test("a new owner's time begins after the last owner's, the same owner's with the order", async () => {
		const other = new mongoose.Types.ObjectId();
		const now = new Date();
		const ended = new Date(now.getTime() - DAY);
		const ordered = new Date(now.getTime() - 3 * DAY);
		const rowOf = async (
			address: string,
			fields: Record<string, unknown>
		): Promise<string> => {
			const s = await server(address);
			await SponsoredServerModel.create({
				gameServerId: s._id,
				orderId: new mongoose.Types.ObjectId(),
				source: "order",
				startedAt: new Date(now.getTime() - 30 * DAY),
				...fields,
			});
			await order(address, { startedAt: ordered });
			return String(s._id);
		};
		const over = { active: false, endedAt: ended };
		const afterOther = await rowOf("203.0.113.47:27015", {
			...over,
			userId: other,
		});
		// The last owner's row did not end yet: it does in this run.
		const fromOther = await rowOf("203.0.113.48:27015", { userId: other });
		const again = await rowOf("203.0.113.49:27015", { ...over, userId: OWNER });

		expect(await syncSponsoredServers(now)).toMatchObject({ updated: 3 });
		const rows = await SponsoredServerModel.find({ userId: OWNER }).lean();
		const since = new Map(
			rows.map((r) => [String(r.gameServerId), r.startedAt])
		);
		expect(since.get(afterOther)).toEqual(ended);
		expect(since.get(fromOther)).toEqual(now);
		expect(since.get(again)).toEqual(ordered);
	});
});

describe("findServerSponsor", () => {
	test("no row: the old IP match, address or bare host", async () => {
		const s = await server("203.0.113.50:27015");
		expect(await findServerSponsor(s)).toBeNull();
		await order("203.0.113.50", { steamId: OWNER_STEAM });
		expect(await findServerSponsor(s)).toEqual({
			steamId: OWNER_STEAM,
			userId: String(OWNER),
		});
	});

	test("a row decides by GameServer id, whatever the IP says", async () => {
		const s = await server("203.0.113.60:27015");
		const other = new mongoose.Types.ObjectId();
		const row = await SponsoredServerModel.create({
			gameServerId: s._id,
			source: "adopted",
			steamId: "76561198000000502",
			userId: other,
		});
		await order("203.0.113.60:27015", { steamId: OWNER_STEAM });
		expect(await findServerSponsor(s)).toEqual({
			steamId: "76561198000000502",
			userId: String(other),
		});

		await SponsoredServerModel.updateOne(
			{ _id: row._id },
			{ $set: { active: false } }
		);
		// Inactive row: no sponsor, and no fallback to the IP match.
		expect(await findServerSponsor(s)).toBeNull();
	});

	test("an order row lasts while its order is active", async () => {
		const s = await server("203.0.113.61:27015");
		const o = await order("203.0.113.61:27015", { steamId: OWNER_STEAM });
		await syncSponsoredServers();
		expect(await findServerSponsor(s)).toMatchObject({
			userId: String(OWNER),
		});
		await StartupOrderModel.updateOne(
			{ _id: o._id },
			{ $set: { status: "cancelled" } }
		);
		expect(await findServerSponsor(s)).toBeNull();
	});

	test("an adopted row past its paid time gives no perks", async () => {
		const s = await server("203.0.113.62:27015");
		await SponsoredServerModel.create({
			gameServerId: s._id,
			paidUntil: new Date(Date.now() - DAY),
			source: "adopted",
			userId: OWNER,
		});
		expect(await findServerSponsor(s)).toBeNull();
	});
});
