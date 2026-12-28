// Who leaves takes their pets out of the stadiums (#3613): a member who leaves
// the guild, a guild that is gone, a deleted account.
//
// Run: bun test src/services/inventory/pets/stadium-exits.test.ts
import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { PetStadiumModel, PetStadiumReignModel } from "@hype/db";

import { disbandGuild, leaveGuild } from "../../guilds/ranks";
import {
	makePlayer,
	type Player,
	serialOfRow,
	setupHistoryDb,
	whereIs,
} from "../history-test-helpers";
import { playerLeavesStadiums } from "./stadium-exits";
import { makeGuild, openServer, playOn } from "./stadium-testing";
import { placePet } from "./stadiums";
import { givePet } from "./testing";

setupHistoryDb();

const MAP = "pl_upward";
const NOW = new Date("2026-12-28T06:00:00Z");

let holder: Player;
let rival: Player;

beforeEach(async () => {
	// An exit reads the clock, and a pet gets hungry as it runs.
	setSystemTime(NOW);
	holder = await makePlayer("holder");
	rival = await makePlayer("rival");
	await playOn(await openServer([MAP]), MAP, [holder, rival], NOW);
});

afterAll(() => {
	setSystemTime();
});

/** `player` puts a new pet into the stadium; its serial. */
async function enter(player: Player) {
	const { id } = await givePet(player);
	const serial = await serialOfRow(id);
	await placePet(player, MAP, id, NOW);
	return { serial };
}

const stadium = () => PetStadiumModel.findOne({ map: MAP }).lean();

const actorOf = ({ name, steamId, userId }: Player) => ({
	id: String(userId),
	name,
	steamId,
});

test("a member who leaves takes only their pet", async () => {
	await makeGuild("LEAVE", [holder, rival]);
	const stays = await enter(holder);
	const goes = await enter(rival);
	await leaveGuild(actorOf(rival), "LEAVE");
	expect((await whereIs(goes.serial)).location).toBe("inventory");
	expect((await whereIs(stays.serial)).location).toBe("bank");
	expect((await stadium())?.pets).toHaveLength(1);
});

test("disbanded: every pet is home and the stadium is free", async () => {
	await makeGuild("GONE", [holder, rival]);
	const both = [await enter(holder), await enter(rival)];
	await disbandGuild(actorOf(holder), "GONE");
	const places = await Promise.all(
		both.map(async ({ serial }) => (await whereIs(serial)).location)
	);
	expect(places).toEqual(["inventory", "inventory"]);
	expect((await stadium())?.holder ?? null).toBeNull();
	const [reign] = await PetStadiumReignModel.find({ map: MAP }).lean();
	expect(reign?.to ?? null).not.toBeNull();
	expect(reign?.guildName).toBe("Guild GONE");
});

test("a deleted account leaves no pet behind", async () => {
	const { serial } = await enter(holder);
	await playerLeavesStadiums(holder.userId);
	expect((await whereIs(serial)).location).toBe("inventory");
	expect((await stadium())?.holder ?? null).toBeNull();
});
