// Missions sent in for review, the staff side (#1490): who may read and
// decide, the list, and that approve, test, changes and decline each save the
// right thing, write the staff log and tell the maker.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	MissionPoolDecision,
	MissionSubmissionDetail,
	MissionSubmissionPage,
} from "@hype/contracts/mission-submissions";
import {
	newBot,
	newMission,
	newWave,
	newWaveSpawn,
} from "@hype/contracts/mvm/mission";
import { exportPop } from "@hype/contracts/mvm/pop-export";

import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	STAFF_ID,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";

const { recordMissionLoad } = await import(
	"../../../services/servers/mission-pools/game-read"
);
const {
	GameServerModel,
	MapPoolModel,
	MapPoolServerModel,
	MissionPoolModel,
	NotificationModel,
	RewardTicketGrantModel,
	RoleGrantModel,
	ServerMissionModel,
	WorkshopSubmissionModel,
} = db;
const { ObjectId } = db.mongoose.Types;
const admin = buildApp("admin");
const mod = buildApp("mod");
const BASE = "/admin/mission-submissions";
const NAME = "mvm_decoy_night_shift";
const someId = String(new ObjectId());
const POP = exportPop({
	...newMission(),
	waves: [{ ...newWave(), spawns: [{ ...newWaveSpawn(), spawner: newBot() }] }],
});

beforeAll(connect, 60_000);
beforeEach(freshData);
afterAll(disconnect);

/** A mission of the player that waits for staff; answers its id. */
async function waiting(
	mission: Record<string, unknown> = {},
	entry: Record<string, unknown> = {}
): Promise<string> {
	const doc = await WorkshopSubmissionModel.create({
		author: true,
		mission: {
			allowCopy: false,
			checks: [{ level: "warning", message: "Wave 1 is long" }],
			credits: 100,
			map: "mvm_decoy",
			missionId: new ObjectId(),
			missionName: NAME,
			name: "Night shift",
			needsRafmod: false,
			popfile: POP,
			slug: "AAAAAAAAAA",
			submittedAt: new Date(),
			tests: [],
			tier: "normal",
			version: 1,
			waveCount: 1,
			waveList: [{ credits: 100, robots: 16, tanks: 0 }],
			...mission,
		},
		missionTypes: ["Normal"],
		title: "The night shift",
		type: "Mission",
		userId: PLAYER_ID,
		...entry,
	});
	return String(doc._id);
}

const addServer = async (address = "203.0.113.7:27015") =>
	String((await GameServerModel.create({ address, region: "SEA" }))._id);

const post = (id: string, what: string, body: unknown, app = admin) =>
	send(app, "POST", `${BASE}/${id}/${what}`, body);

async function good<T>(res: Response): Promise<T> {
	const body = await res.json();
	expect({ body, status: res.status }).toMatchObject({ status: 200 });
	return body as T;
}
const list = async (query = "") =>
	await good<MissionSubmissionPage>(await send(mod, "GET", BASE + query));
const detail = async (id: string) =>
	await good<MissionSubmissionDetail>(await send(mod, "GET", `${BASE}/${id}`));

const refused = async (res: Response) => [res.status, await errorCode(res)];
const news = () =>
	NotificationModel.find({ recipientId: PLAYER_ID })
		.select("message payload title type")
		.lean();
const everyServer = [{ scope: "global" }];
const approval = { targets: everyServer, tier: "advanced", version: 1 };

describe("roles", () => {
	const DECISIONS: [what: string, body: unknown, mods: boolean][] = [
		["approve", approval, false],
		["test", { serverId: someId, version: 1 }, false],
		["changes", { reason: "Too hard", version: 1 }, true],
		["decline", { reason: "Too hard", version: 1 }, true],
	];

	test("a player reads and decides nothing", async () => {
		const user = buildApp("user");
		const id = await waiting();
		for (const path of [BASE, `${BASE}/${id}`]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await send(user, "GET", path)).status).toBe(403);
		}
		for (const [what, body] of DECISIONS) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			expect((await post(id, what, body, user)).status).toBe(403);
		}
		expect((await detail(id)).result).toBe("pending");
	});

	test("a mod sends back and declines; pools are for admins", async () => {
		for (const [what, body, mods] of DECISIONS) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			const res = await post(await waiting(), what, body, mod);
			expect([what, res.status]).toEqual([what, mods ? 200 : 403]);
		}
	});
});

describe("reading", () => {
	test("waiting ones oldest first, in pages, without the file", async () => {
		const start = Date.now() - 3_600_000;
		const ids: string[] = [];
		for (let n = 0; n < 22; n += 1) {
			ids.push(
				// biome-ignore lint/performance/noAwaitInLoops: in order
				await waiting({ submittedAt: new Date(start + n * 1000) })
			);
		}
		await waiting({}, { result: "closed_mod" });
		await waiting({}, { deleted: true });
		// A mission of the old site has no copy from the Mission Maker.
		await WorkshopSubmissionModel.create({
			title: "An old mission",
			type: "Mission",
			userId: PLAYER_ID,
		});

		const first = await list();
		expect(first.pending).toBe(22);
		expect(first.items.map((row) => row.id)).toEqual(ids.slice(0, 20));
		expect(first.items[0]).toMatchObject({
			decidedBy: null,
			maker: { id: String(PLAYER_ID), name: "Requester" },
			missionName: NAME,
			result: "pending",
			title: "The night shift",
		});
		expect(first.items[0]).not.toHaveProperty("popfile");
		const next = await list(`?cursor=${first.nextCursor}`);
		expect(next.items.map((row) => row.id)).toEqual(ids.slice(20));
		expect(next.nextCursor).toBeNull();

		expect((await list("?result=closed_mod")).items).toHaveLength(1);
		expect((await list("?map=mvm_other")).items).toEqual([]);
		expect((await list(`?userId=${someId}`)).items).toEqual([]);
	});

	test("one with its file, its waves and the servers", async () => {
		const serverId = await addServer();
		expect(await detail(await waiting())).toMatchObject({
			checks: [{ level: "warning", message: "Wave 1 is long" }],
			mapKnown: true,
			popfile: POP,
			servers: [{ hasMap: null, id: serverId, warnings: [] }],
			waveList: [{ credits: 100, robots: 16, tanks: 0 }],
		});
		const other = await waiting({ map: "mvm_never_heard_of" });
		expect((await detail(other)).mapKnown).toBe(false);
	});

	test("says what would go wrong on a server", async () => {
		const serverId = await addServer();
		await recordMissionLoad(new ObjectId(serverId), {
			hash: null,
			installedOff: 0,
			map: "mvm_decoy",
			missing: [],
			missingCount: 0,
			nav: false,
			offered: 1,
			playable: 1,
			rafmod: false,
		});
		const id = await waiting({ needsRafmod: true });
		const found = async () => {
			const [server] = (await detail(id)).servers;
			return [server?.hasMap, server?.warnings.map(({ kind }) => kind)];
		};
		expect(await found()).toEqual([null, ["nav", "rafmod"]]);

		const pool = await MapPoolModel.create({
			maps: [{ map: "mvm_bigrock" }],
			name: "Bigrock only",
		});
		await MapPoolServerModel.create({ poolId: pool._id, serverId });
		expect(await found()).toEqual([false, ["map"]]);
	});

	test("404 for one that is gone", async () => {
		const res = await send(mod, "GET", `${BASE}/${someId}`);
		expect(await refused(res)).toEqual([404, "NOT_FOUND"]);
		const gone = await post(someId, "approve", approval);
		expect(await refused(gone)).toEqual([404, "NOT_FOUND"]);
		const removed = await waiting({}, { deleted: true });
		const late = await post(removed, "approve", approval);
		expect(await refused(late)).toEqual([404, "NOT_FOUND"]);
	});
});

describe("approve", () => {
	test("saves the file to the pool, logs it and tells the maker", async () => {
		await addServer();
		const id = await waiting();
		const result = await good<MissionPoolDecision>(
			await post(id, "approve", approval)
		);
		expect(result).toMatchObject({ added: everyServer, alreadyThere: [] });
		expect(result.submission).toMatchObject({
			approvedVersion: 1,
			decidedBy: { id: String(STAFF_ID) },
			result: "accepted",
			tier: "advanced",
		});

		const stored = await ServerMissionModel.findOne({ name: NAME })
			.select("+popfile")
			.lean();
		expect(stored).toMatchObject({
			label: "Night shift",
			popfile: POP,
			source: "maker",
			tier: "advanced",
		});
		expect(String(stored?.submissionId)).toBe(id);
		expect(String(stored?.makerId)).toBe(String(PLAYER_ID));
		expect(await MissionPoolModel.countDocuments({ forAll: true })).toBe(1);

		expect((await logMessages()).at(-1)).toContain(
			`approved mission submission ${id} (${NAME}, version 1`
		);
		const [told, ...more] = await news();
		expect(more).toEqual([]);
		expect(told).toMatchObject({
			payload: { href: `/workshop/${id}`, workshopId: id },
			type: "mission.submission_approved",
		});
		expect(told?.message).toContain("saved to the mission pool");

		const row = await WorkshopSubmissionModel.findById(id).lean();
		expect(row?.missionTypes).toEqual(["Advanced"]);
		const again = await post(id, "approve", approval);
		expect(await refused(again)).toEqual([409, "ALREADY_DECIDED"]);
	});

	test("earns the maker Workshop tickets once, for all versions", async () => {
		await addServer();
		const id = await waiting();
		const grants = () =>
			RewardTicketGrantModel.find({ source: "workshop", sourceId: id }).lean();
		await good(await post(id, "approve", approval));
		const [grant] = await grants();
		expect(grant).toMatchObject({ active: true });
		expect(String(grant?.userId)).toBe(String(PLAYER_ID));
		expect((await news())[0]?.message).toContain("You earned");

		// The maker sends in the next version.
		const next = (version: number) =>
			WorkshopSubmissionModel.updateOne(
				{ _id: id },
				{ $set: { "mission.version": version, result: "pending" } }
			);
		await next(2);
		await good(await post(id, "approve", { ...approval, version: 2 }));
		expect((await detail(id)).approvedVersion).toBe(2);
		expect(await grants()).toHaveLength(1);
		const earned = await NotificationModel.countDocuments({
			message: { $regex: "You earned" },
		});
		expect(earned).toBe(1);

		// Declined later: the tickets go back, as when a mod closes it.
		await next(3);
		await good(
			await post(id, "decline", { reason: "Not fair any more", version: 3 })
		);
		expect((await grants())[0]?.active).toBe(false);
	});

	test("not a version staff did not see", async () => {
		const id = await waiting({ version: 2 });
		const res = await post(id, "approve", approval);
		expect(await refused(res)).toEqual([409, "SUBMISSION_CHANGED"]);
	});

	test("nothing is saved when the name is taken", async () => {
		const id = await waiting({ missionName: "mvm_decoy_advanced" });
		const res = await post(id, "approve", approval);
		expect(await refused(res)).toEqual([409, "MISSION_NAME_TAKEN"]);
		expect((await detail(id)).result).toBe("pending");
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
		expect(await logMessages()).toEqual([]);
		expect(await news()).toEqual([]);
	});

	test("not a file that breaks the rules of today", async () => {
		const popfile = 'WaveSchedule { LuaScript "x()" }';
		const res = await post(await waiting({ popfile }), "approve", approval);
		expect(await refused(res)).toEqual([422, "MISSION_NEEDS_FIXES"]);
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
	});

	test("staff limited to some servers cannot approve onto others", async () => {
		await addServer();
		await RoleGrantModel.create({
			flags: "b",
			nickname: "Limited admin",
			servers: [someId],
			steamId: STAFF_STEAM,
		});
		const id = await waiting();
		const res = await post(id, "approve", approval);
		expect(await refused(res)).toEqual([403, "OUTSIDE_STAFF_SCOPE"]);
		expect((await detail(id)).result).toBe("pending");
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
	});
});

describe("the other decisions", () => {
	test("a test goes to one server; the mission goes on waiting", async () => {
		const [serverId] = await Promise.all([
			addServer(),
			addServer("203.0.113.8:27015"),
		]);
		const id = await waiting();
		const { added, submission } = await good<MissionPoolDecision>(
			await post(id, "test", { serverId, version: 1 })
		);
		expect(added).toEqual([{ scope: "server", serverId }]);
		expect(submission.result).toBe("pending");
		expect(submission.tests).toEqual([{ at: expect.any(String), serverId }]);
		const [pool, ...others] = await MissionPoolModel.find({}).lean();
		expect(others).toEqual([]);
		expect(pool?.forAll).toBe(false);
		expect(pool?.serverIds.map(String)).toEqual([serverId]);
		// Without a difficulty in the request it has the one of its maker.
		const stored = await ServerMissionModel.findOne({ name: NAME }).lean();
		expect(stored?.tier).toBe("normal");
		expect(await news()).toEqual([]);
		expect((await logMessages()).at(-1)).toContain("for a test");

		await good(await post(id, "approve", approval));
	});

	test("changes and decline need a reason and tell the maker", async () => {
		const id = await waiting();
		const short = await post(id, "changes", { reason: " ", version: 1 });
		expect(short.status).toBe(400);

		const back = await good<MissionSubmissionDetail>(
			await post(id, "changes", { reason: "Wave 1 is too hard", version: 1 })
		);
		expect(back).toMatchObject({
			reason: "Wave 1 is too hard",
			result: "changes",
		});
		const row = await WorkshopSubmissionModel.findById(id).lean();
		expect(row?.remarks).toBe("Wave 1 is too hard");
		const late = await post(id, "decline", { reason: "No", version: 1 });
		expect(late.status).toBe(400);
		const twice = await post(id, "decline", { reason: "Too late", version: 1 });
		expect(await refused(twice)).toEqual([409, "ALREADY_DECIDED"]);

		const other = await waiting();
		const down = await good<MissionSubmissionDetail>(
			await post(other, "decline", { reason: "Not a mission", version: 1 })
		);
		expect(down).toMatchObject({
			reason: "Not a mission",
			result: "closed_mod",
		});
		const told = await news();
		expect(told.map(({ type }) => type).sort()).toEqual([
			"mission.submission_changes",
			"mission.submission_declined",
		]);
		expect(told.map(({ message }) => message).join()).toContain(
			"Not a mission"
		);
		expect(await logMessages()).toHaveLength(2);
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
	});
});
