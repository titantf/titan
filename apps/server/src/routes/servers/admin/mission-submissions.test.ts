// Missions sent in for review, the staff side (#1490): who may read and
// decide, the list, and that the staff vote (#1824), a test and asking for
// changes each save the right thing, write the staff log and tell the maker.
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

import { addVoters, settleByVote } from "../../../testing/staff-vote";
import {
	buildApp,
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	logMessages,
	PLAYER_ID,
	STAFF_STEAM,
	send,
} from "./maps-commands.testing";
import {
	addServer,
	approval,
	approve,
	BASE,
	good,
	logged,
	NAME,
	POP,
	post,
	waiting,
} from "./mission-submissions.testing";

const { recordMissionLoad } = await import(
	"../../../services/servers/mission-pools/game-read"
);
const {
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
const mod = buildApp("mod");
const someId = String(new ObjectId());

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	await addVoters();
});
afterAll(disconnect);

const list = async (query = "") =>
	await good<MissionSubmissionPage>(await send(mod, "GET", BASE + query));
const detail = async (id: string) =>
	await good<MissionSubmissionDetail>(await send(mod, "GET", `${BASE}/${id}`));

const refused = async (res: Response) => [res.status, await errorCode(res)];
const news = () =>
	NotificationModel.find({ recipientId: PLAYER_ID })
		.select("message payload title type")
		.lean();

describe("roles", () => {
	const DECISIONS: [what: string, body: unknown, mods: boolean][] = [
		["proposal", approval, false],
		["test", { serverId: someId, version: 1 }, false],
		["changes", { reason: "Too hard", version: 1 }, true],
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

	test("a mod sends back; pools are for admins", async () => {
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
		const gone = await post(someId, "proposal", approval);
		expect(await refused(gone)).toEqual([404, "NOT_FOUND"]);
		const removed = await waiting({}, { deleted: true });
		const late = await post(removed, "proposal", approval);
		expect(await refused(late)).toEqual([404, "NOT_FOUND"]);
	});
});

describe("approving", () => {
	test("saves the file to the pool, logs it and tells the maker", async () => {
		await addServer();
		const id = await waiting();
		await good(await post(id, "proposal", approval));
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
		expect((await detail(id)).result).toBe("pending");
		await settleByVote(id);
		expect(await detail(id)).toMatchObject({
			approvedVersion: 1,
			decidedBy: { id: expect.any(String) },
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

		expect(
			await logged(`set where mission submission ${id} (${NAME}, version 1`)
		).toBe(true);
		expect(await logged("settled by staff vote")).toBe(true);
		const [told, ...more] = await news();
		expect(more).toEqual([]);
		expect(told).toMatchObject({
			payload: { href: `/workshop/${id}`, workshopId: id },
			type: "mission.submission_approved",
		});
		expect(told?.message).toContain("saved to the mission pool");

		const row = await WorkshopSubmissionModel.findById(id).lean();
		expect(row?.missionTypes).toEqual(["Advanced"]);
		const again = await post(id, "proposal", approval);
		expect(await refused(again)).toEqual([409, "ALREADY_DECIDED"]);
	});

	test("earns the maker Workshop tickets once, for all versions", async () => {
		await addServer();
		const id = await waiting();
		const grants = () =>
			RewardTicketGrantModel.find({ source: "workshop", sourceId: id }).lean();
		await approve(id);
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
		await approve(id, { ...approval, version: 2 });
		expect((await detail(id)).approvedVersion).toBe(2);
		expect(await grants()).toHaveLength(1);
		const earned = await NotificationModel.countDocuments({
			message: { $regex: "You earned" },
		});
		expect(earned).toBe(1);

		// Declined later: the tickets go back, as when a mod closes it.
		await next(3);
		await settleByVote(id, "decline", "Not fair any more");
		expect((await grants())[0]?.active).toBe(false);
	});

	test("not a version staff did not see", async () => {
		const id = await waiting({ version: 2 });
		const res = await post(id, "proposal", approval);
		expect(await refused(res)).toEqual([409, "SUBMISSION_CHANGED"]);
	});

	test("nothing is saved when the name is taken", async () => {
		const id = await waiting({ missionName: "mvm_decoy_advanced" });
		const res = await post(id, "proposal", approval);
		expect(await refused(res)).toEqual([409, "MISSION_NAME_TAKEN"]);
		expect((await detail(id)).result).toBe("pending");
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
		expect(await logMessages()).toEqual([]);
		expect(await news()).toEqual([]);
	});

	test("not a file that breaks the rules of today", async () => {
		const popfile = 'WaveSchedule { LuaScript "x()" }';
		const res = await post(await waiting({ popfile }), "proposal", approval);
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
		const res = await post(id, "proposal", approval);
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
		expect(await logged("for a test")).toBe(true);

		await approve(id);
	});

	test("a test never replaces the version other servers play", async () => {
		const [serverId, otherId] = await Promise.all([
			addServer(),
			addServer("203.0.113.8:27015"),
		]);
		const id = await waiting();
		const storedFile = async () =>
			(
				await ServerMissionModel.findOne({ name: NAME })
					.select("+popfile")
					.lean()
			)?.popfile;
		const sendIn = async (version: number, popfile: string) => {
			await WorkshopSubmissionModel.updateOne(
				{ _id: id },
				{
					$set: {
						"mission.popfile": popfile,
						"mission.version": version,
						result: "pending",
					},
				}
			);
		};
		const tryOn = (server: string, version: number) =>
			post(id, "test", { serverId: server, version });

		// Only the test server has it: each new version can be tested there.
		await good(await tryOn(serverId, 1));
		const second = `${POP}\n// 2`;
		await sendIn(2, second);
		await good(await tryOn(serverId, 2));
		expect(await storedFile()).toBe(second);

		// Another server would get it too.
		await sendIn(3, `${POP}\n// 3`);
		expect(await refused(await tryOn(otherId, 3))).toEqual([
			409,
			"MISSION_PLAYS_ELSEWHERE",
		]);
		await sendIn(2, second);
		await approve(id, { ...approval, version: 2 });
		await sendIn(3, `${POP}\n// 3`);
		expect(await refused(await tryOn(serverId, 3))).toEqual([
			409,
			"MISSION_PLAYS_ELSEWHERE",
		]);
		expect(await storedFile()).toBe(second);
		expect((await detail(id)).tests).toHaveLength(2);

		// The approved file itself may go on a test server.
		await sendIn(4, second);
		await good(await tryOn(serverId, 4));
	});

	test("the test server stops playing what staff send back or decline", async () => {
		const [serverId, otherId] = await Promise.all([
			addServer(),
			addServer("203.0.113.8:27015"),
		]);
		const entriesOf = async (server: string) => {
			const pool = await MissionPoolModel.findOne({ serverIds: server }).lean();
			return pool?.entries.map(({ mission, on }) => [mission, on]);
		};
		const body = { reason: "Too hard", version: 1 };

		const sentBack = await waiting();
		await good(await post(sentBack, "test", { serverId, version: 1 }));
		expect(await entriesOf(serverId)).toEqual([[NAME, true]]);
		await good(await post(sentBack, "changes", body));
		expect(await entriesOf(serverId)).toEqual([[NAME, false]]);
		expect(await logged(`switched off ${NAME}`)).toBe(true);

		const name = `${NAME}_two`;
		const declined = await waiting({ missionName: name });
		await good(await post(declined, "test", { serverId: otherId, version: 1 }));
		await settleByVote(declined, "decline", "It is not a mission");
		expect(await entriesOf(otherId)).toEqual([[name, false]]);
	});

	test("an approved mission plays on when staff send back its new version", async () => {
		const serverId = await addServer();
		const id = await waiting();
		await good(await post(id, "test", { serverId, version: 1 }));
		await approve(id);
		await WorkshopSubmissionModel.updateOne(
			{ _id: id },
			{ $set: { "mission.version": 2, result: "pending" } }
		);
		await good(await post(id, "changes", { reason: "Too hard", version: 2 }));
		const pools = await MissionPoolModel.find({}).lean();
		const own = pools
			.flatMap(({ entries }) => entries)
			.filter(({ mission }) => mission === NAME);
		expect(own.length).toBeGreaterThan(0);
		expect(own.every(({ on }) => on)).toBe(true);
	});

	test("asking for changes ends the vote; both ways tell the maker why", async () => {
		const id = await waiting();
		await good(await post(id, "proposal", approval));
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
		await expect(settleByVote(id)).rejects.toThrow("No open staff vote");
		const twice = await post(id, "changes", { reason: "Again", version: 1 });
		expect(await refused(twice)).toEqual([409, "ALREADY_DECIDED"]);

		const other = await waiting();
		await settleByVote(other, "decline", "It is not a mission");
		expect(await detail(other)).toMatchObject({
			reason: "It is not a mission",
			result: "closed_mod",
		});
		const told = await news();
		expect(told.map(({ type }) => type).sort()).toEqual([
			"mission.submission_changes",
			"mission.submission_declined",
		]);
		expect(told.map(({ message }) => message).join()).toContain(
			"It is not a mission"
		);
		expect(await logged("asked for changes to")).toBe(true);
		expect(await ServerMissionModel.countDocuments({})).toBe(0);
	});
});
