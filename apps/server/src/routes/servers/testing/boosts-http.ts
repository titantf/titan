// Servers, members and boosts for the tests of server boosts (#429) and server
// levels (#6311): real app, real MongoDB, and the boost engine the game reads.
import { beforeEach, expect } from "bun:test";
import type {
	MyServerBoosts,
	ServerBoostList,
} from "@hype/contracts/server-boosts";

import type { GameServerDoc } from "../../../services/game/core/trust";
import {
	call,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../../market/testing/posts-http";

const {
	GameServerModel,
	mongoose,
	ProfileModel,
	ServerBoostLevelModel,
	ServerBoostModel,
	ServerLiveModel,
} = await import("@hype/db");
const { clearCache } = await import("../../../services/stats/cache");
const { seedLive } = await import(
	"../../../services/servers/live-state/testing"
);
const { toServerCtx } = await import("../../../services/game/core/trust");
const { clearBoostCache, serverBoostState } = await import(
	"../../../services/game/economy/boosts"
);

export type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** Each test starts without servers and boosts. Call it once in a test file. */
export function setupBoosts(): void {
	setupAppDatabase();
	beforeEach(async () => {
		forget();
		await Promise.all([
			GameServerModel.deleteMany({}),
			ServerBoostLevelModel.deleteMany({}),
			ServerBoostModel.deleteMany({}),
			ServerLiveModel.deleteMany({}),
		]);
	});
}

function forget() {
	clearCache();
	clearBoostCache();
}

let port = 28_015;
export async function makeServer(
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

export const setPlus = (user: TestUser, inMs: number) =>
	ProfileModel.updateOne(
		{ userId: user.id },
		{ $set: { plusUntil: new Date(Date.now() + inMs) } }
	);

export async function makeMember(role = "user"): Promise<TestUser> {
	const user = await makeUser(role);
	await setPlus(user, 30 * DAY);
	return user;
}

export const put = (user: TestUser, slot: number | string, serverId: unknown) =>
	call("PUT", `/servers/boosts/slots/${slot}`, {
		body: { serverId: serverId === null ? null : String(serverId) },
		user,
	});

export async function mine(res: Response | Promise<Response>) {
	const answer = await res;
	expect(answer.status).toBe(200);
	return (await answer.json()) as MyServerBoosts;
}
export const readMine = (user: TestUser) =>
	mine(call("GET", "/servers/boosts/me", { user }));

export async function page() {
	forget();
	const res = await call("GET", "/servers/boosts");
	expect(res.status).toBe(200);
	return (await res.json()) as ServerBoostList;
}
export const list = async () => (await page()).servers;

/** As if everything this member placed was placed `ms` earlier. */
export async function backdate(user: TestUser, ms: number) {
	for (const row of await ServerBoostModel.find({ userId: user.id }).lean()) {
		// biome-ignore lint/performance/noAwaitInLoops: two rows at most
		await ServerBoostModel.updateOne(
			{ _id: row._id },
			{ $set: { placedAt: new Date(row.placedAt.getTime() - ms) } }
		);
	}
	forget();
}

export async function gameServer(id: ObjectId) {
	const doc = await GameServerModel.findById(id).lean();
	return toServerCtx(doc as unknown as GameServerDoc);
}
/** What the boost engine adds on this server, without its 10 second cache. */
export async function xpEnd(id: ObjectId) {
	clearBoostCache();
	return (await serverBoostState(await gameServer(id))).serverBoost ?? null;
}
