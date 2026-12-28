// GET /api/servers/playercount counts the servers of the public list only.
import { afterAll, beforeAll, expect, test } from "bun:test";

import { GameServerModel, mongoose } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { getPlayerCount } from "./live";
import { seedLive } from "./live-state/testing";

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a server that is switched off is not in the player count", async () => {
	const listed = await GameServerModel.create({ address: "10.8.0.1:27015" });
	const off = await GameServerModel.create({
		address: "10.8.0.2:27015",
		enabled: false,
	});
	await seedLive(listed._id, { connecting: 1, players: 3 });
	await seedLive(off._id, { players: 5 });
	expect(await getPlayerCount()).toMatchObject({ ingame: 4, servers: 1 });
});
