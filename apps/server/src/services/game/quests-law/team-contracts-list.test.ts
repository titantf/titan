// The public list of running team contracts (#1251,
// routes/progression/team-contracts.ts): every entry of the one pool, from a
// server on the new plugin and from one still on the old events, with the
// reward of its difficulty, until it ends.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_team_contracts_list?replicaSet=rs0 \
//      bun test src/services/game/quests-law/team-contracts-list.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { TEAM_CONTRACT_KINDS } from "@hype/contracts/team-contracts";
import {
	TEAM_CONTRACT_ENTRIES,
	TEAM_CONTRACT_REWARDS,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { runningTeamContracts } from "../../../routes/progression/team-contracts";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["Contract", "ContractRun", "GameSideQuestRun"]);
}, 120_000);

beforeEach(clearGameDb);

describe("running team contracts (#1251)", () => {
	test("the page knows every entry of the pool", () => {
		expect([...TEAM_CONTRACT_KINDS].sort()).toEqual(
			[...TEAM_CONTRACT_ENTRIES].sort()
		);
	});

	test("lists both kinds of contract and an old plugin's, until they end", async () => {
		const goal = await createSimServer(app);
		const former = await createSimServer(app);
		const old = await createSimServer(app);
		const startedAt = goal.now() - 30;
		goal.emit("teamcontracts.start", null, {
			endsAt: startedAt + 900,
			entry: "goal",
			goal: "Get kills",
			runKey: "tc-goal",
			startedAt,
			team: "both",
		});
		await goal.flush();
		former.emit("teamcontracts.start", null, {
			endsAt: startedAt + 240,
			entry: "escort",
			goal: "Walk the Civilian to the marker",
			runKey: "tc-escort",
			startedAt,
			team: "red",
		});
		await former.flush();
		old.emit("sidequests.start", null, {
			endsAt: startedAt + 300,
			goal: "Collect the ducks",
			kind: "ducks",
			runKey: "sq-ducks",
			startedAt,
			team: "blue",
		});
		await old.flush();

		const { contracts } = await runningTeamContracts(new Date());
		expect(contracts.map((c) => [c.kind, c.team])).toEqual([
			["escort", "red"],
			["ducks", "blue"],
			["goal", "both"],
		]);
		expect(contracts[0]?.reward).toEqual({
			difficulty: "normal",
			itemPercent: TEAM_CONTRACT_REWARDS.normalItemPercent,
			xp: TEAM_CONTRACT_REWARDS.normalXp,
		});
		expect(contracts[2]?.reward.xp).toBe(TEAM_CONTRACT_REWARDS.epicXp);

		former.emit("teamcontracts.complete", null, {
			contributors: [],
			entry: "escort",
			outcome: "failed",
			runKey: "tc-escort",
			startedAt,
			team: "red",
		});
		await former.flush();
		const after = await runningTeamContracts(new Date());
		expect(after.contracts.map((c) => c.kind)).toEqual(["ducks", "goal"]);
	});

	test("a contract that a crash cut off goes when the server starts the next one (#3336)", async () => {
		const server = await createSimServer(app);
		const startedAt = server.now() - 60;
		const start = async (runKey: string, entry: string, at: number) => {
			server.emit("teamcontracts.start", null, {
				endsAt: at + 900,
				entry,
				goal: "Get kills",
				runKey,
				startedAt: at,
				team: "red",
			});
			await server.flush();
		};
		const kinds = async () =>
			(await runningTeamContracts(new Date())).contracts.map((c) => c.kind);
		await start("tc-cut", "ducks", startedAt);
		expect(await kinds()).toEqual(["ducks"]);

		await start("tc-next", "escort", startedAt + 30);
		expect(await kinds()).toEqual(["escort"]);

		server.emit("teamcontracts.complete", null, {
			contributors: [],
			entry: "escort",
			outcome: "failed",
			runKey: "tc-next",
			startedAt: startedAt + 30,
			team: "red",
		});
		await server.flush();
		expect(await kinds()).toEqual([]);
	});
});
