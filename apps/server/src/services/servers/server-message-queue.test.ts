// How long a staff message (#2906) may wait for a game server to fetch it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { SERVER_MESSAGE_MAX_AGE_MS } from "@hype/contracts/server-messages";
import { mongoose, RconCommandModel } from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	claimRconCommands,
	expireStaleBroadcasts,
	STAFF_MESSAGE_JOB,
} from "./game";

const DB_URL = process.env.SERVERS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await RconCommandModel.init();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a staff message waits minutes, not half an hour", async () => {
	const serverId = new mongoose.Types.ObjectId();
	const now = new Date();
	const message = (command: string, ageMs: number) => ({
		command,
		createdAt: new Date(now.getTime() - ageMs),
		issuerJob: STAFF_MESSAGE_JOB,
		serverId,
	});
	await RconCommandModel.create([
		message("sm_say old", SERVER_MESSAGE_MAX_AGE_MS + 1000),
		message("sm_say new", SERVER_MESSAGE_MAX_AGE_MS - 1000),
	]);
	const claimed = await claimRconCommands(serverId, 10, now);
	expect(claimed.map((item) => item.command)).toEqual(["sm_say new"]);
	expect(await expireStaleBroadcasts(now)).toBe(1);
});
