// Staff "Make sponsored" / "Remove sponsor" on the registry (#672 S4, #956):
// root only, the row is adopted without an order, removing keeps the row,
// every action is in the staff log, and the registry list shows the owner.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { RegistrySponsor } from "@hype/contracts/staff-sponsored-servers";

import { listedServerSponsors } from "../../../services/servers/sponsored/listed";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_ID,
	send,
} from "./maps-commands.testing";

const { GameServerModel, SponsoredServerModel } = db;
const root = buildApp("root");
const admin = buildApp("admin");

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

const newServer = () =>
	GameServerModel.create({ address: "203.0.113.70:27015", region: "SEA" });
const path = (id: unknown) => `/admin/registry/${String(id)}/sponsor`;

describe("make sponsored", () => {
	test("admin is refused; root adopts the server for a player", async () => {
		const server = await newServer();
		const body = {
			note: "MvM x1000 for the event",
			ownerId: String(PLAYER_ID),
			paidUntil: "2027-03-01T00:00:00.000Z",
			plan: "Annually",
		};
		expect((await send(admin, "PUT", path(server._id), body)).status).toBe(403);

		const res = await send(root, "PUT", path(server._id), body);
		expect(res.status).toBe(200);
		const sponsor = (await res.json()) as RegistrySponsor;
		expect(sponsor).toMatchObject({
			note: "MvM x1000 for the event",
			ownerId: String(PLAYER_ID),
			ownerName: "Requester",
			ownerSteamId: PLAYER_STEAM,
			paidUntil: "2027-03-01T00:00:00.000Z",
			plan: "Annually",
			source: "adopted",
		});

		const row = await SponsoredServerModel.findOne({
			gameServerId: server._id,
		}).lean();
		expect(row?.active).toBe(true);
		expect(row?.orderId ?? null).toBeNull();
		expect(row?.steamId).toBe(PLAYER_STEAM);

		const logs = await logMessages();
		expect(logs.some((m) => m.includes("sponsored by Requester"))).toBe(true);
	});

	test("plan defaults to Monthly and no end date; a second save keeps one row", async () => {
		const server = await newServer();
		const first = await send(root, "PUT", path(server._id), {
			ownerId: String(PLAYER_ID),
		});
		expect(first.status).toBe(200);
		expect(await first.json()).toMatchObject({
			paidUntil: null,
			plan: "Monthly",
		});
		const again = await send(root, "PUT", path(server._id), {
			ownerId: String(PLAYER_ID),
			plan: "Biannually",
		});
		expect(again.status).toBe(200);
		expect(
			await SponsoredServerModel.countDocuments({ gameServerId: server._id })
		).toBe(1);
	});

	test("an edit keeps the start of the owner's time; a new owner or a new start does not", async () => {
		const server = await newServer();
		const startedAt = new Date("2026-11-01T00:00:00.000Z");
		const startOf = async () =>
			(
				await SponsoredServerModel.findOne({ gameServerId: server._id }).lean()
			)?.startedAt?.getTime();
		const backdate = () =>
			SponsoredServerModel.updateOne(
				{ gameServerId: server._id },
				{ $set: { startedAt } }
			);
		const save = async (ownerId: unknown, note = "") => {
			const res = await send(root, "PUT", path(server._id), {
				note,
				ownerId: String(ownerId),
				paidUntil: "2027-03-01T00:00:00.000Z",
			});
			expect(res.status).toBe(200);
			return (await res.json()) as RegistrySponsor;
		};
		await save(PLAYER_ID);
		await backdate();

		expect(await save(PLAYER_ID, "Paid for longer")).toMatchObject({
			note: "Paid for longer",
			paidUntil: "2027-03-01T00:00:00.000Z",
			startedAt: startedAt.toISOString(),
		});
		expect(await startOf()).toBe(startedAt.getTime());

		// The same player again after staff removed them: a new start.
		await send(root, "DELETE", path(server._id));
		await save(PLAYER_ID);
		expect(await startOf()).toBeGreaterThan(startedAt.getTime());

		await backdate();
		await save(STAFF_ID);
		expect(await startOf()).toBeGreaterThan(startedAt.getTime());
		expect(
			await SponsoredServerModel.countDocuments({ gameServerId: server._id })
		).toBe(1);
	});

	test("unknown server or player → 404", async () => {
		const server = await newServer();
		const missing = new db.mongoose.Types.ObjectId();
		const noServer = await send(root, "PUT", path(missing), {
			ownerId: String(PLAYER_ID),
		});
		expect(noServer.status).toBe(404);
		const noPlayer = await send(root, "PUT", path(server._id), {
			ownerId: String(missing),
		});
		expect(noPlayer.status).toBe(404);
		expect(await SponsoredServerModel.countDocuments({})).toBe(0);
	});

	test("a bad owner id or plan → 400", async () => {
		const server = await newServer();
		const res = await send(root, "PUT", path(server._id), {
			ownerId: "nope",
			plan: "Weekly",
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBeDefined();
	});
});

describe("the staff note", () => {
	/** A sponsor who pays by order, as the sync job writes it. */
	const paidServer = async () => {
		const server = await newServer();
		const orderId = new db.mongoose.Types.ObjectId();
		await SponsoredServerModel.create({
			active: true,
			gameServerId: server._id,
			orderId,
			paidUntil: new Date("2027-03-01T12:34:56.000Z"),
			plan: "Monthly",
			source: "order",
			startedAt: new Date("2026-11-01T00:00:00.000Z"),
			steamId: PLAYER_STEAM,
			userId: PLAYER_ID,
		});
		const row = () =>
			SponsoredServerModel.findOne({ gameServerId: server._id }).lean();
		return { orderId, row, server };
	};

	test("a new note keeps the paid order, its date and its start", async () => {
		const { orderId, row, server } = await paidServer();
		const body = { note: " Asked for a map vote ", ownerId: String(PLAYER_ID) };
		expect((await send(admin, "PATCH", path(server._id), body)).status).toBe(
			403
		);
		const res = await send(root, "PATCH", path(server._id), body);
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({
			note: "Asked for a map vote",
			paidUntil: "2027-03-01T12:34:56.000Z",
			source: "order",
			startedAt: "2026-11-01T00:00:00.000Z",
		});
		expect(String((await row())?.orderId)).toBe(String(orderId));
		const logs = await logMessages();
		expect(logs.some((m) => m.includes("changed the note"))).toBe(true);
	});

	test("a note for somebody who is not the sponsor changes nothing", async () => {
		const { row, server } = await paidServer();
		const res = await send(root, "PATCH", path(server._id), {
			note: "For the last owner",
			ownerId: String(STAFF_ID),
		});
		expect(res.status).toBe(404);
		expect((await row())?.note ?? "").toBe("");
	});

	test("a new date is staff's own: the order lets go", async () => {
		const { row, server } = await paidServer();
		const res = await send(root, "PUT", path(server._id), {
			ownerId: String(PLAYER_ID),
			paidUntil: "2027-06-01T00:00:00.000Z",
		});
		expect(await res.json()).toMatchObject({ source: "adopted" });
		expect((await row())?.orderId ?? null).toBeNull();
	});
});

describe("remove sponsor", () => {
	test("sets active false, keeps the row, logs; a second remove → 404", async () => {
		const server = await newServer();
		await send(root, "PUT", path(server._id), { ownerId: String(PLAYER_ID) });
		expect((await send(admin, "DELETE", path(server._id))).status).toBe(403);

		const res = await send(root, "DELETE", path(server._id));
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ removed: true });
		const row = await SponsoredServerModel.findOne({
			gameServerId: server._id,
		}).lean();
		expect(row?.active).toBe(false);
		expect(row?.endedAt).toBeInstanceOf(Date);
		expect(String(row?.removedById)).toHaveLength(24);
		const logs = await logMessages();
		expect(logs.some((m) => m.includes("removed the sponsor"))).toBe(true);

		expect((await send(root, "DELETE", path(server._id))).status).toBe(404);
	});
});

describe("registry list", () => {
	test("shows the active sponsor of a server, null otherwise", async () => {
		const sponsored = await newServer();
		const plain = await GameServerModel.create({
			address: "203.0.113.71:27015",
			region: "EU",
		});
		await send(root, "PUT", path(sponsored._id), {
			ownerId: String(PLAYER_ID),
		});
		const res = await send(admin, "GET", "/admin/registry");
		expect(res.status).toBe(200);
		const { items } = (await res.json()) as {
			items: { id: string; sponsor: RegistrySponsor | null }[];
		};
		const byId = new Map(items.map((i) => [i.id, i.sponsor]));
		expect(byId.get(String(sponsored._id))?.ownerName).toBe("Requester");
		expect(byId.get(String(plain._id))).toBeNull();
	});
});

describe("server list sponsor (#956)", () => {
	test("shows the owner until the paid time ends or staff remove it", async () => {
		const server = await newServer();
		const other = await GameServerModel.create({
			address: "203.0.113.72:27015",
			region: "SEA",
		});
		const ids = [server._id, other._id];
		expect((await listedServerSponsors(ids)).size).toBe(0);

		const res = await send(root, "PUT", path(server._id), {
			ownerId: String(PLAYER_ID),
			paidUntil: "2027-03-01T00:00:00.000Z",
		});
		expect(res.status).toBe(200);

		const now = Date.parse("2027-02-01T00:00:00.000Z");
		const listed = await listedServerSponsors(ids, now);
		// The feed's player reference (#1169): colour, level and badge too.
		expect(listed.get(String(server._id))).toMatchObject({
			badge: null,
			id: String(PLAYER_ID),
			level: expect.any(Number),
			name: "Requester",
			nameColor: expect.any(String),
			steamId: PLAYER_STEAM,
		});
		expect(listed.has(String(other._id))).toBe(false);

		const later = Date.parse("2027-03-02T00:00:00.000Z");
		expect((await listedServerSponsors(ids, later)).size).toBe(0);

		expect((await send(root, "DELETE", path(server._id))).status).toBe(200);
		expect((await listedServerSponsors(ids, now)).size).toBe(0);
	});
});
