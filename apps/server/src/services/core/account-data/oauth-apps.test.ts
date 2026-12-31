// What account deletion does with the apps a player registered for Login with
// Titan (#6258): they go, with what other players shared with them.
//
// Run: bun test src/services/core/account-data/oauth-apps.test.ts
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const db = await import("@hype/db");
const { mongoose, OauthAccessTokenModel, OauthClientModel, OauthConsentModel } =
	db;
await import("../../../services");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

const newId = () => new mongoose.Types.ObjectId();

/** An app of `owner` that `player` shares with, and a token it was given. */
async function sharedApp(
	owner: ReturnType<typeof newId>,
	player: ReturnType<typeof newId>,
	clientId: string
) {
	await OauthClientModel.create({ clientId, name: clientId, userId: owner });
	await OauthConsentModel.create({ clientId, userId: player });
	await OauthAccessTokenModel.create({
		clientId,
		expiresAt: new Date(Date.now() + 3_600_000),
		token: `token-${clientId}`,
		userId: player,
	});
}

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("the apps of a deleted account go with what others shared with them", async () => {
	const [gone, other, player] = [newId(), newId(), newId()];
	await sharedApp(gone, player, "app-one");
	await sharedApp(gone, player, "app-two");
	await sharedApp(other, player, "app-that-stays");

	const erase = () =>
		eraseAccount({ steamId: "76561198671000001", userId: gone });
	const tally = await erase();
	expect(tally.failed).toEqual([]);
	expect(tally.deleted.oauthClient).toBe(2);
	const stays = ["app-that-stays"];
	expect(await OauthClientModel.distinct("clientId")).toEqual(stays);
	expect(await OauthConsentModel.distinct("clientId")).toEqual(stays);
	expect(await OauthAccessTokenModel.distinct("clientId")).toEqual(stays);

	// A second run finds nothing more.
	expect((await erase()).deleted.oauthClient).toBeUndefined();
	expect(await OauthConsentModel.distinct("clientId")).toEqual(stays);
});
