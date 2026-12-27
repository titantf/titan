// What the tests of "Interested" (#1922) and of the list of who wants to play
// what (#2202) share: real app, real MongoDB, live server state as the plugin
// sends it.
import { beforeEach, expect } from "bun:test";
import {
	INTERESTED_NOTICE,
	type InterestedJoin,
	type InterestedList,
	type InterestedState,
} from "@hype/contracts/interested";
import type { PartyState } from "@hype/contracts/party";

import {
	call,
	makeUser,
	setupAppDatabase,
	type TestUser,
} from "../../market/testing/posts-http";

export const {
	ChallengeNowModel,
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	NotificationModel,
	PartyModel,
	ProfileModel,
	ServerInterestModel,
	ServerLiveModel,
	ServerQueueModel,
	UserModel,
	mongoose,
} = await import("@hype/db");
export const { clearCache } = await import("../../../services/stats/cache");
export const { setFlag } = await import("../../../services/core/flags");
const { seedLive } = await import(
	"../../../services/servers/live-state/testing"
);

type ObjectId = InstanceType<typeof mongoose.Types.ObjectId>;

export const MODE = "mode:dustbowl";
export const MAP = "map:mvm_decoy";
export const MISSION = "mission:mvm_decoy/mvm_decoy_advanced2";
export const SLOTS = 10;

async function clean(): Promise<void> {
	clearCache();
	await Promise.all([
		ChallengeNowModel.deleteMany({}),
		GameServerModel.deleteMany({}),
		MapPoolModel.deleteMany({}),
		MapPoolServerModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		PartyModel.deleteMany({}),
		ServerInterestModel.deleteMany({}),
		ServerLiveModel.deleteMany({}),
		ServerQueueModel.deleteMany({}),
	]);
	await setFlag("challengeNow", true, new mongoose.Types.ObjectId());
}

/** Every test starts with an empty database and Challenge now on. */
export function setupInterested(): void {
	setupAppDatabase();
	beforeEach(clean);
}

/** What the server says now. */
export async function live(
	id: ObjectId,
	{
		hostname = "[SG] Dustbowl #1",
		map = "cp_dustbowl",
		mission = "",
		steamIds = [] as string[],
	} = {}
) {
	await seedLive(id, {
		hostname,
		map,
		mission,
		playerList: steamIds.map((steamId, n) => ({
			class: 3,
			name: `P${n}`,
			score: 0,
			sessionTime: 60,
			steamId,
			team: 2,
		})),
		players: steamIds.length,
		slots: SLOTS,
	});
	clearCache();
}

let port = 28_515;
export async function makeServer(
	now: Parameters<typeof live>[1] = {},
	tags: string[] = []
): Promise<ObjectId> {
	port += 1;
	const { _id } = await GameServerModel.create({
		address: `203.0.113.10:${port}`,
		tags,
	});
	await live(_id, now);
	return _id;
}

/** An MvM server that may play mvm_decoy, on another map now. */
export async function makeMvmServer(): Promise<ObjectId> {
	const pool = await MapPoolModel.create({
		maps: [
			{ group: "", map: "mvm_coaltown" },
			{ group: "", map: "mvm_decoy" },
		],
		name: "MvM",
	});
	const id = await makeServer({ hostname: "MvM #1", map: "mvm_coaltown" }, [
		"mvm",
	]);
	await MapPoolServerModel.create({
		poolId: pool._id,
		readPoolId: pool._id,
		serverId: id,
	});
	clearCache();
	return id;
}

export const makeUsers = (count: number) =>
	Promise.all(Array.from({ length: count }, () => makeUser()));
export const strangers = (count: number, first: number) =>
	Array.from({ length: count }, (_, n) => `76561198900000${first + n}`);
export const asUser = (user?: TestUser) => (user ? { user } : {});

export async function answer<T>(res: Response): Promise<T> {
	expect(res.status).toBe(200);
	return (await res.json()) as T;
}
export const post = (target: string, user?: TestUser) =>
	call("POST", "/servers/interested", { body: { target }, ...asUser(user) });
export const press = async (target: string, user: TestUser) =>
	answer<InterestedState>(await post(target, user));
export const pressAll = (target: string, users: readonly TestUser[]) =>
	Promise.all(users.map((user) => press(target, user)));
export const leave = async (target: string, user: TestUser) =>
	answer<InterestedState>(
		await call("POST", "/servers/interested/leave", { body: { target }, user })
	);
export const read = async (target: string, user?: TestUser) =>
	answer<InterestedState>(
		await call(
			"GET",
			`/servers/interested?target=${encodeURIComponent(target)}`,
			asUser(user)
		)
	);
export const join = async (target: string, user: TestUser) =>
	answer<InterestedJoin>(
		await call(
			"GET",
			`/servers/interested/join?target=${encodeURIComponent(target)}`,
			{ user }
		)
	);

export const noticesOf = (user: TestUser) =>
	NotificationModel.find({
		recipientId: user.id,
		type: INTERESTED_NOTICE,
	}).lean();
/** How many notices each of them has. */
export const told = (users: readonly TestUser[]) =>
	Promise.all(users.map(async (user) => (await noticesOf(user)).length));

export const list = async (user?: TestUser) =>
	(
		await answer<InterestedList>(
			await call("GET", "/servers/interested/list", asUser(user))
		)
	).items;
export const party = async (path: string, user: TestUser, body: unknown) =>
	(
		await answer<PartyState>(
			await call("POST", `/servers/party${path}`, { body, user })
		)
	).party;
export const queue = (user: TestUser, target: string) =>
	call("POST", "/servers/queue", { body: { target }, user });
