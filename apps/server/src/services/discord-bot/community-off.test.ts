// Discord roles and activity credits with their settings unset, as they ship:
// the routes answer "off" and write nothing.
import { expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;
process.env.DISCORD_ROLE_RULES = "";
process.env.DISCORD_ACTIVITY_CREDITS = "";

const { call } = await bootBotApi();
const {
	DiscordActivityDayModel,
	DiscordManiacRoleModel,
	DiscordRoleStateModel,
	LedgerEntryModel,
} = await import("@hype/db");

const post = async (path: string, body: unknown, token?: string) => {
	const res = await call(path, { body, method: "POST", token });
	return { body: res.body as unknown, status: res.status };
};
const ACTIVITY = {
	slot: Math.floor(Date.now() / 300_000),
	users: [ID.alpha, ID.bravo],
};
const MANIAC = {
	roleId: "900000000000000011",
	state: "made",
	title: "orange",
};
const REPORT = { discordId: ID.bravo, held: 1, outcome: "ok" };

test("off: nobody is due, nothing is paid, nothing is written", async () => {
	expect((await post("/roles/due", {})).body).toEqual({
		enabled: false,
		managed: [],
		members: [],
	});
	expect((await post("/roles/report", REPORT)).body).toEqual({
		enabled: false,
	});
	expect((await post("/roles/joined", { discordId: ID.bravo })).body).toEqual({
		enabled: false,
	});
	expect((await post("/roles/maniac", MANIAC)).body).toEqual({
		enabled: false,
	});
	expect((await post("/activity", ACTIVITY)).body).toEqual({
		credited: 0,
		enabled: false,
	});
	await call("/link/sharing", {
		body: { shared: false },
		discordId: ID.bravo,
		method: "PUT",
	});
	expect(await DiscordRoleStateModel.countDocuments()).toBe(0);
	expect(await DiscordManiacRoleModel.countDocuments()).toBe(0);
	expect(await DiscordActivityDayModel.countDocuments()).toBe(0);
	expect(
		await LedgerEntryModel.countDocuments({ reason: "discord.activity" })
	).toBe(0);
});

test("only the bot's token opens them", async () => {
	for (const [path, body] of [
		["/roles/due", {}],
		["/roles/report", REPORT],
		["/roles/joined", { discordId: ID.bravo }],
		["/roles/maniac", MANIAC],
		["/activity", ACTIVITY],
		["/starboard/post", { messageId: "200000000000000001" }],
	] as const) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential by design
		expect((await post(path, body, "not-the-bots-token")).status).toBe(401);
	}
});
