// Command line of the registration script (register.ts). Nothing is sent to Discord here.
import { describe, expect, test } from "bun:test";

import { registerTarget } from "../src/register-target";

const APP = "1579168657454530781";
const GUILD = "300000000000000001";
const TOKEN = "x".repeat(40);
const ENV = { DISCORD_APPLICATION_ID: APP, DISCORD_BOT_TOKEN: TOKEN };

describe("registerTarget", () => {
	test("--guild <id> registers in that server only", () => {
		expect(registerTarget(["--guild", GUILD], ENV)).toMatchObject({
			clearGlobal: false,
			guildId: GUILD,
			mode: "register",
		});
	});

	test("--guild without a server id is an error, never a global registration", () => {
		for (const args of [["--guild"], ["--guild", ""], ["--guild", "abc"]]) {
			expect(registerTarget(args, ENV)).toEqual({
				error: "--guild must be followed by a Discord server id.",
			});
		}
		// Not even when DISCORD_GUILD_ID is set: the command line asked for a server.
		expect(
			registerTarget(["--guild"], { ...ENV, DISCORD_GUILD_ID: GUILD })
		).toHaveProperty("error");
	});

	test("DISCORD_GUILD_ID is used when --guild is not given", () => {
		expect(
			registerTarget([], { ...ENV, DISCORD_GUILD_ID: GUILD })
		).toMatchObject({ guildId: GUILD });
		expect(
			registerTarget([], { ...ENV, DISCORD_GUILD_ID: "my-server" })
		).toHaveProperty("error");
	});

	test("no server at all registers globally", () => {
		expect(registerTarget([], ENV)).toMatchObject({
			appId: APP,
			guildId: undefined,
			mode: "register",
		});
	});

	test("--clear-global goes only with a server", () => {
		expect(
			registerTarget(["--guild", GUILD, "--clear-global"], ENV)
		).toMatchObject({ clearGlobal: true, guildId: GUILD });
		expect(registerTarget(["--clear-global"], ENV)).toHaveProperty("error");
		expect(
			registerTarget(["--check", "--guild", GUILD, "--clear-global"], ENV)
		).toHaveProperty("error");
	});

	test("--check only reads", () => {
		expect(registerTarget(["--check"], ENV)).toMatchObject({ mode: "check" });
	});

	test("needs a numeric application id and a bot token or client secret", () => {
		expect(registerTarget([], { DISCORD_BOT_TOKEN: "t" })).toHaveProperty(
			"error"
		);
		expect(
			registerTarget([], { ...ENV, DISCORD_APPLICATION_ID: "titan" })
		).toHaveProperty("error");
		expect(registerTarget([], { DISCORD_APPLICATION_ID: APP })).toHaveProperty(
			"error"
		);
		expect(
			registerTarget([], { DISCORD_BOT_TOKEN: "t", DISCORD_CLIENT_ID: APP })
		).toMatchObject({ appId: APP, auth: { kind: "bot", token: "t" } });
		expect(
			registerTarget([], {
				DISCORD_APPLICATION_ID: APP,
				DISCORD_CLIENT_SECRET: "s",
			})
		).toMatchObject({ auth: { kind: "client", secret: "s" } });
	});

	test("--dry-run needs no credentials", () => {
		expect(registerTarget(["--dry-run"], {})).toEqual({ mode: "dry-run" });
	});

	test("an error never repeats the token", () => {
		const result = registerTarget(["--guild"], ENV);
		expect(JSON.stringify(result)).not.toContain(TOKEN);
	});
});
