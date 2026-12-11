// The presence service's settings and health answer (the gateway client is
// in presence-gateway.test.ts).
import { describe, expect, test } from "bun:test";
import type { PresenceIo } from "../src/presence";
import {
	DEFAULT_HEALTH_HOST,
	DEFAULT_HEALTH_PORT,
	DEFAULT_PRESENCE_TEXT,
	healthResponse,
	presenceConfig,
} from "../src/presence";

const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.fake01.do-not-log-this-token-value";

const fileIo = (content: string, mode = 0o10_0400): PresenceIo => ({
	mode: () => mode,
	readFile: () => content,
});

const missingIo: PresenceIo = {
	mode: () => 0,
	readFile: () => {
		throw new Error(`ENOENT ${TOKEN}`);
	},
};

describe("presenceConfig", () => {
	test("needs a token, and a problem never holds one", () => {
		for (const value of [undefined, "", "   "]) {
			expect(presenceConfig({ DISCORD_BOT_TOKEN: value })).toEqual({
				problem: "DISCORD_BOT_TOKEN is missing.",
			});
		}
		const bad = presenceConfig({ DISCORD_BOT_TOKEN: TOKEN, PORT: "nope" });
		expect(JSON.stringify(bad)).not.toContain(TOKEN);
	});

	test("refuses a value that is not shaped like a bot token, without echoing it", () => {
		for (const value of ["hunter2-not-a-token", "a.b.c", `${TOKEN}.extra`]) {
			const result = presenceConfig({ DISCORD_BOT_TOKEN: value });
			expect("problem" in result && result.problem).toContain(
				"does not look like a bot token"
			);
			expect(JSON.stringify(result)).not.toContain(value);
		}
	});

	test("defaults: Playing titan.tf, health on 127.0.0.1:3020", () => {
		expect(presenceConfig({ DISCORD_BOT_TOKEN: ` ${TOKEN} ` })).toEqual({
			config: {
				activity: { name: DEFAULT_PRESENCE_TEXT, type: 0 },
				dmHelp: true,
				host: DEFAULT_HEALTH_HOST,
				port: DEFAULT_HEALTH_PORT,
				token: TOKEN,
				warnings: [],
			},
		});
		expect(DEFAULT_PRESENCE_TEXT).toBe("titan.tf");
		expect(DEFAULT_HEALTH_HOST).toBe("127.0.0.1");
	});

	test("takes the text, type, host and port, and drops a Bot prefix", () => {
		expect(
			presenceConfig({
				DISCORD_BOT_TOKEN: `Bot ${TOKEN}`,
				DISCORD_PRESENCE_TEXT: "  Mann vs. Machine ",
				DISCORD_PRESENCE_TYPE: "3",
				HOST: "0.0.0.0",
				PORT: "4000",
			})
		).toEqual({
			config: {
				activity: { name: "Mann vs. Machine", type: 3 },
				dmHelp: true,
				host: "0.0.0.0",
				port: 4000,
				token: TOKEN,
				warnings: [],
			},
		});
	});

	test("DISCORD_DM_HELP turns the DM help card off; anything but on or off is refused", () => {
		const dmHelp = (value: string) => {
			const result = presenceConfig({
				DISCORD_BOT_TOKEN: TOKEN,
				DISCORD_DM_HELP: value,
			});
			return "config" in result ? result.config.dmHelp : result.problem;
		};
		expect(dmHelp("off")).toBe(false);
		expect(dmHelp(" OFF ")).toBe(false);
		expect(dmHelp("on")).toBe(true);
		expect(dmHelp("")).toBe(true);
		expect(dmHelp("yes")).toBe("DISCORD_DM_HELP must be on or off.");
	});

	test("refuses an unknown activity type or port", () => {
		for (const type of ["1", "4", "x", "-1"]) {
			expect(
				"problem" in
					presenceConfig({
						DISCORD_BOT_TOKEN: TOKEN,
						DISCORD_PRESENCE_TYPE: type,
					})
			).toBe(true);
		}
		for (const port of ["0", "70000", "3.5"]) {
			expect(
				"problem" in presenceConfig({ DISCORD_BOT_TOKEN: TOKEN, PORT: port })
			).toBe(true);
		}
	});

	test("caps the activity text at 128 characters", () => {
		const result = presenceConfig({
			DISCORD_BOT_TOKEN: TOKEN,
			DISCORD_PRESENCE_TEXT: "x".repeat(300),
		});
		expect("config" in result && result.config.activity.name.length).toBe(128);
	});
});

describe("presenceConfig with a token file", () => {
	test("reads and trims the file", () => {
		const result = presenceConfig(
			{ DISCORD_BOT_TOKEN_FILE: "/run/secrets/discord_bot_token" },
			fileIo(`${TOKEN}\n`)
		);
		expect("config" in result && result.config.token).toBe(TOKEN);
		expect("config" in result && result.config.warnings).toEqual([]);
	});

	test("refuses both the token and the file", () => {
		expect(
			presenceConfig(
				{ DISCORD_BOT_TOKEN: TOKEN, DISCORD_BOT_TOKEN_FILE: "/x" },
				fileIo(TOKEN)
			)
		).toEqual({
			problem: "Set DISCORD_BOT_TOKEN or DISCORD_BOT_TOKEN_FILE, not both.",
		});
	});

	test("a file that cannot be read is a problem that names no value", () => {
		const result = presenceConfig({ DISCORD_BOT_TOKEN_FILE: "/x" }, missingIo);
		expect(result).toEqual({
			problem: "DISCORD_BOT_TOKEN_FILE cannot be read.",
		});
	});

	test("an empty file is a missing token", () => {
		expect(
			presenceConfig({ DISCORD_BOT_TOKEN_FILE: "/x" }, fileIo("\n"))
		).toEqual({ problem: "DISCORD_BOT_TOKEN is missing." });
	});

	test("warns when group or others can read the file", () => {
		const result = presenceConfig(
			{ DISCORD_BOT_TOKEN_FILE: "/x" },
			fileIo(TOKEN, 0o10_0644)
		);
		expect("config" in result && result.config.warnings).toEqual([
			"DISCORD_BOT_TOKEN_FILE is readable by group or others; chmod it 400 for the service user.",
		]);
	});
});

describe("healthResponse", () => {
	const health = (connected: boolean, error: string | null = null) =>
		healthResponse(new Request("http://x/health"), () => ({
			connected,
			error,
		}));

	test("200 connected true while online, 503 false otherwise", async () => {
		const up = health(true);
		expect(up.status).toBe(200);
		expect(await up.json()).toEqual({ connected: true });
		const down = health(false);
		expect(down.status).toBe(503);
		expect(await down.json()).toEqual({ connected: false });
	});

	test("503 with the reason after Discord refused the token", async () => {
		const refused = health(
			false,
			"Discord closed the gateway with 4004: authentication failed"
		);
		expect(refused.status).toBe(503);
		expect(await refused.json()).toEqual({
			connected: false,
			error: "Discord closed the gateway with 4004: authentication failed",
		});
	});

	test("404 for any other path", () => {
		expect(
			healthResponse(new Request("http://x/"), () => ({
				connected: true,
				error: null,
			})).status
		).toBe(404);
	});
});
