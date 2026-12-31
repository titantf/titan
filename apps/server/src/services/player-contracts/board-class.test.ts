// The class filter of the contracts board: what the class can finish.
import "./player-jobs-on.testing";
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	type PlayerContractCreateInput,
	playerContractBoardQuerySchema,
} from "@hype/contracts/player-contracts";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { createPlayerContract } from "./create";
import { playerContractBoard } from "./read";
import { approveContract } from "./review";
import { design, makeProfile, STAFF, seedLaw } from "./test-helpers";

setDefaultTimeout(60_000);

type Steps = PlayerContractCreateInput["tasks"];

const ANY = { classes: [], gamemodes: [], maps: [], teams: [] };
const KILLS: Steps[number] = { ...ANY, code: "kill", goal: 10 };
const HEALING: Steps[number] = {
	...ANY,
	classes: ["medic"],
	code: "heal",
	goal: 2000,
};

beforeAll(async () => {
	await setupGameTests([
		"ContractOffer",
		"ContractTask",
		"GameContractMeta",
		"LawModule",
		"PlayerContract",
		"PlayerContractAuthor",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
});

/** A live contract with these tasks, by an author of its own; its id. */
async function liveContract(tasks: Steps): Promise<string> {
	const { userId } = await makeProfile({ credits: 100_000 });
	const { contract } = await createPlayerContract(
		String(userId),
		design({ tasks })
	);
	await approveContract(contract.id, STAFF, "Looks fine");
	return contract.id;
}

const boardIds = async (query: Record<string, string>) => {
	const board = await playerContractBoard(
		playerContractBoardQuerySchema.parse(query)
	);
	return board.items.map((item) => item.id).sort();
};

test("a bonus for another class hides nothing, a needed task does (#5336)", async () => {
	const withBonus = await liveContract([KILLS, { ...HEALING, bonus: true }]);
	const needed = await liveContract([KILLS, HEALING]);
	expect(await boardIds({ class: "soldier" })).toEqual([withBonus]);
	expect(await boardIds({ class: "medic" })).toEqual(
		[withBonus, needed].sort()
	);
	// Together with an objective: the bonus is still found by what it asks.
	expect(await boardIds({ class: "soldier", code: "heal" })).toEqual([
		withBonus,
	]);
});
