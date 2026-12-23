// The server console on the site refuses a command that loads a map on hold.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { HELD_MAPS } from "@hype/contracts/held-maps";

import {
	buildApp,
	connect,
	db,
	disconnect,
	freshData,
	send,
} from "./maps-commands.testing";

const { GameServerModel, RconCommandModel } = db;
const HELD = { map: "mvm_test_held", reason: "it crashes the server" };

beforeAll(async () => {
	await connect();
	HELD_MAPS.push(HELD);
}, 60_000);
beforeEach(freshData);
afterAll(async () => {
	HELD_MAPS.splice(HELD_MAPS.indexOf(HELD), 1);
	await disconnect();
});

describe("POST /admin/rcon", () => {
	const queue = async (command: string) => {
		const server = await GameServerModel.create({
			address: "203.0.113.7:27015",
			region: "SEA",
		});
		return send(buildApp("admin"), "POST", "/admin/rcon", {
			command,
			serverId: String(server._id),
		});
	};

	for (const command of [
		"sm_map mvm_test_held",
		'sm_setnextmap "MVM_Test_Held"',
		"sm_votemap mvm_decoy mvm_test_held",
		"changelevel mvm_test_held",
	]) {
		test(`${command}: refused with the reason, nothing queued`, async () => {
			const res = await queue(command);
			expect(res.status).toBe(400);
			expect(await res.text()).toContain(
				"This map is on hold because it crashes the server"
			);
			expect(await RconCommandModel.countDocuments()).toBe(0);
		});
	}

	test("another map is queued as before", async () => {
		expect((await queue("sm_map mvm_decoy")).status).toBe(201);
		expect(await RconCommandModel.countDocuments()).toBe(1);
	});
});
