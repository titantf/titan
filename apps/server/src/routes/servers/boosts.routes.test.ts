// Server boosts over HTTP (#429): real app, real MongoDB, and the boost engine
// the game reads.
import { beforeEach, describe, expect, test } from "bun:test";
import type {
	MyServerBoosts,
	ServerBoostList,
} from "@hype/contracts/server-boosts";

import type { GameServerDoc } from "../../services/game/core/trust";
import {
	call,
	codeOf,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../market/testing/posts-http";

const {
	GameServerModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerBoostModel,
	ServerLiveModel,
	ServerLogModel,
} = await import("@hype/db");
const { clearCache } = await import("../../services/stats/cache");
const { seedLive } = await import("../../services/servers/live-state/testing");
const { getServerViews } = await import("../../services/servers/live");
const { toServerCtx } = await import("../../services/game/core/trust");
const { buildBoostsSection, clearBoostCache, serverBoostState } = await import(
	"../../services/game/economy/boosts"
);

setupAppDatabase();

type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

const REMOVED = /removed the server boost of/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

beforeEach(async () => {
	forget();
	await Promise.all([
		GameServerModel.deleteMany({}),
		ServerBoostModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
	]);
});

function forget() {
	clearCache();
	clearBoostCache();
}

let port = 28_015;
async function makeServer(
	hostname = "Dustbowl",
	region = "SEA"
): Promise<ObjectId> {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.10:${port}`,
		region,
	});
	await seedLive(_id, { hostname, map: "cp_dustbowl", slots: 24 });
	return _id;
}

const setPlus = (user: TestUser, inMs: number) =>
	ProfileModel.updateOne(
		{ userId: user.id },
		{ $set: { plusUntil: new Date(Date.now() + inMs) } }
	);

async function makeMember(role = "user"): Promise<TestUser> {
	const user = await makeUser(role);
	await setPlus(user, 30 * DAY);
	return user;
}

const put = (user: TestUser, slot: number | string, serverId: unknown) =>
	call("PUT", `/servers/boosts/slots/${slot}`, {
		body: { serverId: serverId === null ? null : String(serverId) },
		user,
	});

async function mine(res: Response | Promise<Response>) {
	const answer = await res;
	expect(answer.status).toBe(200);
	return (await answer.json()) as MyServerBoosts;
}
const readMine = (user: TestUser) =>
	mine(call("GET", "/servers/boosts/me", { user }));

async function page() {
	forget();
	const res = await call("GET", "/servers/boosts");
	expect(res.status).toBe(200);
	return (await res.json()) as ServerBoostList;
}
const list = async () => (await page()).servers;

/** As if everything this member placed was placed `ms` earlier. */
async function backdate(user: TestUser, ms: number) {
	for (const row of await ServerBoostModel.find({ userId: user.id }).lean()) {
		// biome-ignore lint/performance/noAwaitInLoops: two rows at most
		await ServerBoostModel.updateOne(
			{ _id: row._id },
			{ $set: { placedAt: new Date(row.placedAt.getTime() - ms) } }
		);
	}
	forget();
}

async function gameServer(id: ObjectId) {
	const doc = await GameServerModel.findById(id).lean();
	return toServerCtx(doc as unknown as GameServerDoc);
}
/** What the boost engine adds on this server, without its 10 second cache. */
async function xpEnd(id: ObjectId) {
	clearBoostCache();
	return (await serverBoostState(await gameServer(id))).serverBoost ?? null;
}

describe("placing", () => {
	test("needs a sign-in and active Titan+", async () => {
		const server = await makeServer();
		expect((await call("GET", "/servers/boosts/me")).status).toBe(401);
		const anonymous = await call("PUT", "/servers/boosts/slots/1", {
			body: { serverId: String(server) },
		});
		expect(anonymous.status).toBe(401);

		const user = await makeUser();
		const refused = await put(user, 1, server);
		expect(refused.status).toBe(403);
		expect(await codeOf(refused)).toBe("PLUS_REQUIRED");
		await setPlus(user, -HOUR);
		expect((await put(user, 1, server)).status).toBe(403);
		expect(await ServerBoostModel.countDocuments()).toBe(0);
		expect(await readMine(user)).toMatchObject({ plus: false });
	});

	test("two boosts, also on the same server; a third slot does not exist", async () => {
		const server = await makeServer();
		const user = await makeMember();
		await mine(put(user, 1, server));
		const both = await mine(put(user, 2, server));
		expect(both.boosts.map((boost) => boost.server?.id)).toEqual([
			String(server),
			String(server),
		]);
		expect((await put(user, 3, server)).status).toBe(400);

		const [shown] = await list();
		expect(shown?.boosts).toHaveLength(2);
		expect(shown?.boosts[0]?.player.steamId).toBe(user.steamId);
	});

	test("+20% XP for 48 hours from the newest boost, never more", async () => {
		const server = await makeServer();
		const [first, second] = [await makeMember(), await makeMember()];
		expect(await xpEnd(server)).toBeNull();

		await mine(put(first, 1, server));
		await backdate(first, 40 * HOUR);
		await mine(put(second, 1, server));
		const end = await xpEnd(server);
		const hours = ((end?.endsAt ?? 0) - Date.now()) / HOUR;
		expect(hours).toBeGreaterThan(47.9);
		expect(hours).toBeLessThanOrEqual(48);

		const section = await buildBoostsSection(await gameServer(server));
		expect(section.xp.event).toEqual({
			active: true,
			bonusPct: 20,
			name: "Server boost",
		});

		// The newest one ages past the first, which has 8 hours left, then both end.
		await backdate(second, 48 * HOUR);
		const rest = (((await xpEnd(server))?.endsAt ?? 0) - Date.now()) / HOUR;
		expect(rest).toBeGreaterThan(7.9);
		expect(rest).toBeLessThanOrEqual(8);
		await backdate(first, 8 * HOUR);
		expect(await xpEnd(server)).toBeNull();
		// The boosts stay on the server without the XP.
		const [shown] = await list();
		expect(shown?.boosts).toHaveLength(2);
		expect(shown?.xpEndsAt).toBeNull();
	});

	test("the same boost waits 7 days, also after it was removed", async () => {
		const [here, there] = [await makeServer("Here"), await makeServer("There")];
		const user = await makeMember();
		await mine(put(user, 1, here));
		const moved = await put(user, 1, there);
		expect(moved.status).toBe(409);
		expect(await codeOf(moved)).toBe("BOOST_WAIT");

		const removed = await mine(put(user, 1, null));
		expect(removed.boosts[0]?.server).toBeNull();
		expect(removed.boosts[0]?.freeAt).not.toBeNull();
		expect(await xpEnd(here)).toBeNull();
		expect((await put(user, 1, here)).status).toBe(409);
		// The other boost has a clock of its own.
		await mine(put(user, 2, there));

		await backdate(user, 7 * DAY);
		const again = await mine(put(user, 1, there));
		expect(again.boosts[0]?.server?.id).toBe(String(there));
		expect(await xpEnd(there)).not.toBeNull();
	});

	test("a repeat on the same server does not restart the 48 hours", async () => {
		const server = await makeServer();
		const user = await makeMember();
		await mine(put(user, 1, server));
		await backdate(user, HOUR);
		const before = await ServerBoostModel.findOne({ userId: user.id }).lean();
		await mine(put(user, 1, server));
		const after = await ServerBoostModel.findOne({ userId: user.id }).lean();
		expect(after?.placedAt).toEqual(before?.placedAt as Date);
	});

	test("two requests at once for one slot: one wins", async () => {
		const [here, there] = [await makeServer("Here"), await makeServer("There")];
		const user = await makeMember();
		const race = async () => {
			const answers = await Promise.all([
				put(user, 1, here),
				put(user, 1, there),
			]);
			return answers.map((res) => res.status).sort();
		};
		expect(await race()).toEqual([200, 409]);
		expect(await ServerBoostModel.countDocuments()).toBe(1);
		// The same for a boost that was placed before.
		await backdate(user, 8 * DAY);
		await mine(put(user, 1, null));
		expect(await race()).toEqual([200, 409]);
		expect(await ServerBoostModel.countDocuments()).toBe(1);
	});
});

describe("boosts that stop counting", () => {
	test("Titan+ ends: they sleep, and come back with Titan+", async () => {
		const server = await makeServer();
		const user = await makeMember();
		await mine(put(user, 1, server));
		await setPlus(user, -HOUR);
		expect(await xpEnd(server)).toBeNull();
		expect(await list()).toEqual([]);
		const asleep = await readMine(user);
		expect(asleep.plus).toBe(false);
		expect(asleep.boosts[0]?.server?.id).toBe(String(server));

		await setPlus(user, DAY);
		expect(await xpEnd(server)).not.toBeNull();
		expect(await list()).toHaveLength(1);

		// Without Titan+ a boost can still be taken off.
		await setPlus(user, -HOUR);
		const removed = await mine(put(user, 1, null));
		expect(removed.boosts[0]?.server).toBeNull();
	});

	test("two servers with one name are told apart by their place", async () => {
		const [hk, eu] = [
			await makeServer("MvM x1000", "HK"),
			await makeServer("MvM x1000", "EU"),
		];
		const user = await makeMember();
		const { boosts, servers } = await mine(put(user, 1, hk));
		expect(servers).toEqual([
			{ id: String(eu), name: "MvM x1000", online: true, region: "EU" },
			{ id: String(hk), name: "MvM x1000", online: true, region: "HK" },
		]);
		expect(boosts[0]?.server?.region).toBe("HK");
		expect((await list()).map((server) => server.region)).toEqual(["HK"]);
	});

	test("two with one name in one place are told apart by address", async () => {
		await makeServer("MvM x1000", "EU");
		await makeServer("MvM x1000", "EU");
		const alone = await makeServer("MvM x1000", "HK");
		const { servers } = await readMine(await makeMember());
		const names = servers.map(({ name }) => name);
		expect(new Set(names).size).toBe(3);
		const marked = names.filter((name) => name.includes("(203.0.113.10:"));
		expect(marked).toHaveLength(2);
		expect(servers.find(({ id }) => id === String(alone))?.name).toBe(
			"MvM x1000"
		);
	});

	test("a server that is off comes last and says so", async () => {
		const [off, on] = [await makeServer("Alpine"), await makeServer("Zebra")];
		await ServerLiveModel.deleteMany({ serverId: off });
		const { servers } = await readMine(await makeMember());
		expect(servers.map(({ id, online }) => [id, online])).toEqual([
			[String(on), true],
			[String(off), false],
		]);
	});

	test("the page tells a server that is down from a check that stopped", async () => {
		const [server, other] = [await makeServer(), await makeServer()];
		await mine(put(await makeMember(), 1, server));
		await ServerLiveModel.deleteMany({ serverId: server });
		const down = await page();
		expect(down.servers[0]?.players).toBeNull();
		expect(down.statusKnown).toBe(true);
		await ServerLiveModel.deleteMany({ serverId: other });
		expect((await page()).statusKnown).toBe(false);
	});

	test("a hidden or removed server: no boost, and the slot is free", async () => {
		const [hidden, other] = [await makeServer("Gone"), await makeServer()];
		const user = await makeMember();
		await mine(put(user, 1, hidden));
		await GameServerModel.updateOne(
			{ _id: hidden },
			{ $set: { enabled: false } }
		);
		expect(await xpEnd(hidden)).toBeNull();
		expect(await list()).toEqual([]);
		const free = await readMine(user);
		expect(free.boosts[0]).toMatchObject({ freeAt: null, server: null });
		expect(free.servers.map((server) => server.id)).toEqual([String(other)]);
		expect((await put(user, 1, hidden)).status).toBe(404);

		await mine(put(user, 1, other));
		await GameServerModel.deleteOne({ _id: other });
		expect((await readMine(user)).boosts[0]?.freeAt).toBeNull();
	});
});

describe("where it shows", () => {
	test("the server list names who boosts it, each member once", async () => {
		const [server, plain] = [await makeServer(), await makeServer()];
		const user = await makeMember();
		await mine(put(user, 1, server));
		await mine(put(user, 2, server));
		const { views } = await getServerViews();
		const boostOf = (id: ObjectId) =>
			views.find((view) => view.serverId === String(id))?.boost;
		expect(boostOf(server)).toMatchObject({
			boosts: 2,
			players: [{ steamId: user.steamId }],
		});
		expect(boostOf(server)?.xpEndsAt).not.toBeNull();
		expect(boostOf(plain)).toBeNull();
		// A short list (the menu) does not carry it.
		const short = await getServerViews(Date.now(), false);
		expect(short.views.every((view) => view.boost === undefined)).toBe(true);
	});
});

describe("staff", () => {
	test("take a boost off with a reason, in the staff log", async () => {
		const server = await makeServer();
		const user = await makeMember();
		await mine(put(user, 1, server));
		const id = (await list())[0]?.boosts[0]?.id;
		const remove = (who: TestUser, reason: string) =>
			call("POST", `/servers/boosts/${id}/remove`, {
				body: { reason },
				user: who,
			});

		expect((await remove(user, "Not allowed")).status).toBe(403);
		const mod = await makeUser("mod");
		expect((await remove(mod, "")).status).toBe(400);
		expect((await remove(mod, "Event server")).status).toBe(200);
		expect(await list()).toEqual([]);
		expect(await xpEnd(server)).toBeNull();
		const line = await ServerLogModel.findOne({
			message: REMOVED,
		}).lean();
		expect(line?.message).toContain(user.steamId);
		expect(line?.message).toContain("Event server");

		// It is gone now, and the member still waits the 7 days.
		expect((await remove(mod, "Event server")).status).toBe(404);
		expect((await put(user, 1, server)).status).toBe(409);

		// One message with the reason, though the removal was sent twice.
		const told = await NotificationModel.find({
			recipientId: user.id,
			type: "boost.removed",
		}).lean();
		expect(told).toHaveLength(1);
		expect(told[0]?.message).toContain("Event server");
		expect(told[0]?.payload).toMatchObject({ href: "/servers/boosts" });
	});

	test("who take their own boost off get no message about it", async () => {
		const mod = await makeMember("mod");
		await mine(put(mod, 1, await makeServer()));
		const id = (await list())[0]?.boosts[0]?.id;
		const res = await call("POST", `/servers/boosts/${id}/remove`, {
			body: { reason: "Wrong server" },
			user: mod,
		});
		expect(res.status).toBe(200);
		expect(
			await NotificationModel.countDocuments({
				recipientId: mod.id,
				type: "boost.removed",
			})
		).toBe(0);
	});
});
