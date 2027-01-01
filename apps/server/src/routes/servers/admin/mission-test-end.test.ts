// The end of a staff test of a mission (#1490): what the test server plays
// after a new version of an approved mission is sent back, after the maker or
// staff take the mission off the Workshop, and after staff accept it.
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { addVoters } from "../../../testing/staff-vote";
import {
	connect,
	db,
	disconnect,
	errorCode,
	freshData,
	PLAYER_ID,
	PLAYER_STEAM,
	STAFF_ID,
	STAFF_STEAM,
} from "./maps-commands.testing";
import {
	addServer,
	approval,
	approve,
	good,
	logged,
	NAME,
	POP,
	post,
	waiting,
} from "./mission-submissions.testing";

const { closeSubmission, deleteSubmission } = await import(
	"../../../services/workshop/submissions"
);
const { MissionPoolModel, ServerMissionModel, WorkshopSubmissionModel } = db;

const OTHER_NAME = `${NAME}_two`;
const NEW_POP = `${POP}\n// 2`;
const MOD = { id: String(STAFF_ID), role: "mod", steamId: STAFF_STEAM };

beforeAll(connect, 60_000);
beforeEach(async () => {
	await freshData();
	await addVoters();
});
afterAll(disconnect);

const tryOn = (id: string, serverId: string, version = 1) =>
	post(id, "test", { serverId, version });

const played = async (serverId: string) => {
	const pool = await MissionPoolModel.findOne({ serverIds: serverId }).lean();
	return pool?.entries.map(({ mission, on }) => [mission, on]);
};

/** Approved for this server alone; then its maker sends in version 2. */
async function withNewVersion(serverId: string, missionName: string) {
	const id = await waiting();
	const here = [{ scope: "server", serverId }];
	await approve(id, { ...approval, targets: here });
	await WorkshopSubmissionModel.updateOne(
		{ _id: id },
		{
			$set: {
				"mission.approvedName": NAME,
				"mission.missionName": missionName,
				"mission.popfile": NEW_POP,
				"mission.version": 2,
				result: "pending",
			},
		}
	);
	return id;
}

test("a new version sent back stops; the approved one plays on", async () => {
	const serverId = await addServer();
	const id = await withNewVersion(serverId, OTHER_NAME);
	await good(await tryOn(id, serverId, 2));
	expect(await played(serverId)).toEqual([
		[NAME, true],
		[OTHER_NAME, true],
	]);
	await good(await post(id, "changes", { reason: "Too hard", version: 2 }));
	expect(await played(serverId)).toEqual([
		[NAME, true],
		[OTHER_NAME, false],
	]);
});

test("a test never replaces the file staff approved", async () => {
	const serverId = await addServer();
	const id = await withNewVersion(serverId, NAME);
	const res = await tryOn(id, serverId, 2);
	expect([res.status, await errorCode(res)]).toEqual([
		409,
		"MISSION_PLAYS_ELSEWHERE",
	]);
	const stored = await ServerMissionModel.findOne({ name: NAME })
		.select("+popfile")
		.lean();
	expect(stored?.popfile).toBe(POP);
});

test("the test ends when the maker closes the Workshop page", async () => {
	const serverId = await addServer();
	const id = await waiting();
	await good(await tryOn(id, serverId));
	const maker = {
		id: String(PLAYER_ID),
		role: "user",
		steamId: PLAYER_STEAM,
	};
	await closeSubmission(maker, id, "");
	expect(await played(serverId)).toEqual([[NAME, false]]);
});

test("the test ends when a moderator removes the submission", async () => {
	const serverId = await addServer();
	const id = await waiting();
	await good(await tryOn(id, serverId));
	await deleteSubmission(MOD, id, "Spam");
	expect(await played(serverId)).toEqual([[NAME, false]]);
	expect(await logged(`switched off ${NAME}: staff removed it`)).toBe(true);
});

/** The maker sends the mission in again, as this version. */
const sendAgain = (id: string, version: number) =>
	WorkshopSubmissionModel.updateOne(
		{ _id: id },
		{ $set: { "mission.version": version, result: "pending" } }
	);

const playedByAll = async () => {
	const pool = await MissionPoolModel.findOne({ forAll: true }).lean();
	return pool?.entries.find(({ mission }) => mission === NAME)?.on;
};

test("accepted for all servers, it plays on the server of a failed test", async () => {
	const serverId = await addServer();
	const id = await waiting();
	await good(await tryOn(id, serverId));
	await good(await post(id, "changes", { reason: "Too hard", version: 1 }));
	expect(await played(serverId)).toEqual([[NAME, false]]);
	await sendAgain(id, 2);
	await approve(id, { ...approval, version: 2 });
	// Its own pool would win over the pool of all servers.
	expect(await played(serverId)).toEqual([]);
	expect(await playedByAll()).toBe(true);
	expect(await logged(`took out ${NAME}: staff accepted it after a test`)).toBe(
		true
	);
});

test("an accepted mission staff take down stops everywhere (#6580)", async () => {
	const id = await waiting();
	await approve(id, approval);
	expect(await playedByAll()).toBe(true);
	await closeSubmission(MOD, id, "Broken on this map");
	expect(await playedByAll()).toBe(false);
	expect(await logged(`switched off ${NAME}: staff took it down`)).toBe(true);
});

test("an accepted mission staff remove stops on its server (#6580)", async () => {
	const serverId = await addServer();
	const id = await waiting();
	const here = [{ scope: "server", serverId }];
	await approve(id, { ...approval, targets: here });
	await deleteSubmission(MOD, id, "Spam");
	expect(await played(serverId)).toEqual([[NAME, false]]);
});

test("accepted for another server, it leaves the test server", async () => {
	const tested = await addServer();
	const picked = await addServer("203.0.113.8:27015");
	const id = await waiting();
	await good(await tryOn(id, tested));
	const there = [{ scope: "server", serverId: picked }];
	await approve(id, { ...approval, targets: there });
	expect(await played(tested)).toEqual([]);
	expect(await played(picked)).toEqual([[NAME, true]]);
});

test("accepted for the test server, it plays on there", async () => {
	const serverId = await addServer();
	const id = await waiting();
	await good(await tryOn(id, serverId));
	const here = [{ scope: "server", serverId }];
	await approve(id, { ...approval, targets: here });
	expect(await played(serverId)).toEqual([[NAME, true]]);
});

test("a server that had the approved version gets the new one", async () => {
	const serverId = await addServer();
	const id = await withNewVersion(serverId, OTHER_NAME);
	await good(await tryOn(id, serverId, 2));
	await approve(id, { ...approval, version: 2 });
	expect(await played(serverId)).toEqual([[OTHER_NAME, true]]);
});
