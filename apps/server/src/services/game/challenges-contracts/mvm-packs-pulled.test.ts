// The MvM challenge packs of missions that are out of play (#4456): no pack
// players see is tied to one, and a goal a player tracks is hidden with its
// mission and comes back with what was done.
import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join as pathJoin } from "node:path";

import {
	ChallengeModel,
	ChallengeSetModel,
	UserChallengeModel,
} from "@hype/db";
import { TrackingSectionSchema } from "@hype/game-contract";

import { startLiveSets } from "../../challenges/auto-start";
import { ensureMvmPacks } from "../../challenges/mvm-packs";
import { MVM_SETS } from "../../challenges/mvm-packs-data";
import missionTable from "../../servers/map-pools/missions.json";
import { challengeCatalog, clearCatalogCache } from "./challenge-catalog";
import {
	A,
	emit,
	type Id,
	join,
	sectionOf,
	seedStore,
	setupSuite,
	suite,
} from "./challenges-contracts.fixtures";

setupSuite();
beforeEach(async () => {
	await seedStore();
});

const everything = () => true;

const stepOf = async (stepKey: string) => {
	const step = await ChallengeModel.findOne({ stepKey }).lean();
	if (!step) {
		throw new Error(`no step ${stepKey}`);
	}
	return step;
};

/** The player's row for a goal. */
const rowOf = async (userId: Id, stepKey: string) => {
	const { _id } = await stepOf(stepKey);
	return UserChallengeModel.findOne({ challengeId: _id, userId }).lean();
};

/** The popfiles of missions-pulled.txt: a name per line, then `//` and why. */
const PULLED = new Set(
	readFileSync(
		pathJoin(
			import.meta.dir,
			"../../../../../../game/custom/mvm/missions-pulled.txt"
		),
		"utf8"
	)
		.split("\n")
		.map((line) => (line.split("//")[0] ?? "").trim().toLowerCase())
		.filter(Boolean)
);

/** The missions players can get that count for the set. */
const missionsOf = ({ mission }: (typeof MVM_SETS)[number]) =>
	Object.entries(missionTable)
		.filter(([map]) => mission.maps.some((prefix) => map.startsWith(prefix)))
		.flatMap(([, row]) => row.split(";"))
		.map((entry) => (entry.split("|")[0] ?? "").trim().toLowerCase())
		.filter((popfile) => popfile.includes(mission.popfile ?? ""))
		.filter((popfile) => !PULLED.has(popfile));

describe("the packs of missions that are out of play (#4456)", () => {
	test("no pack players see is tied to a pulled mission only", async () => {
		expect(PULLED.size).toBeGreaterThan(0);
		await ensureMvmPacks(new Date(), everything);
		await ensureMvmPacks();
		const playable = MVM_SETS.filter((set) => missionsOf(set).length > 0);
		expect(playable.length).toBeGreaterThan(0);

		const shown = await ChallengeSetModel.find({ enabled: true }).lean();
		expect(shown.map((set) => set.seasonKey ?? "").sort()).toEqual(
			playable.map((set) => set.key).sort()
		);
		// The list in the game has the same packs.
		clearCatalogCache();
		const listed = (await challengeCatalog()).sets.map((set) => set.id);
		expect(listed.sort()).toEqual(shown.map((set) => String(set._id)).sort());
	});

	test("a tracked goal is hidden with its mission and comes back with what was done", async () => {
		await ensureMvmPacks(new Date(), everything);
		const userId = await join(A);
		await suite.sim.heartbeat();
		await suite.sim.drain();
		await startLiveSets();
		await suite.sim.snapshot(A, { sections: ["challenges"] });
		suite.sim.emit("mvm.challenge.complete", null, {
			challenge: "giant_boss",
			map: "mvm_ma_ep1_3_v4",
			mission: "ep1",
			pack: "ma",
			players: [A],
		});
		await suite.sim.flush();
		const id = String((await rowOf(userId, "ma/ep1/finish"))?._id);
		const pinned = await emit("challenges.pin", A, {
			pinned: true,
			userChallengeId: id,
		});
		expect(pinned.result?.status).toBe("applied");
		const tracked = async () =>
			TrackingSectionSchema.parse(
				sectionOf(
					await suite.sim.snapshot(A, { sections: ["tracking"] }),
					"tracking"
				)
			).items;
		expect(await tracked()).toEqual([{ id, kind: "challenge" }]);

		await ensureMvmPacks(new Date(), (m) => m.name !== "Machine Attacks");
		expect(await tracked()).toEqual([]);
		expect((await rowOf(userId, "ma/ep1/finish"))?.status).toBe("active");
		expect((await rowOf(userId, "ma/ep1/giant_boss"))?.status).toBe(
			"completed"
		);

		await ensureMvmPacks(new Date(), everything);
		expect(await tracked()).toEqual([{ id, kind: "challenge" }]);
	});
});
