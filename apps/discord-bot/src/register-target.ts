// Arguments of the registration script (register.ts), checked before anything
// is sent to Discord. Pure, so a mistyped command line is caught in tests.

const SNOWFLAKE = /^\d{15,22}$/u;

/**
 * How register.ts signs in to Discord. A bot token is used as it is; the
 * application's OAuth2 client secret is swapped for a short-lived bearer token
 * (client credentials, scope applications.commands.update). Either one only
 * ever travels to discord.com.
 */
export type RegisterAuth =
	| { kind: "bot"; token: string }
	| { kind: "client"; secret: string };

export type RegisterTarget =
	| { mode: "dry-run" }
	| {
			appId: string;
			auth: RegisterAuth;
			/**
			 * Server mode only: empty the global list first. Without it a server
			 * registration refuses to run while global commands exist, because
			 * Discord would then show every command twice in that server.
			 */
			clearGlobal: boolean;
			/** Absent: global commands. */
			guildId: string | undefined;
			mode: "register" | "check";
	  }
	| { error: string };

/**
 * Where `bun run register` puts the commands. `--guild` without a server id
 * is an error, never a silent fall back to global registration (global
 * commands show up in every server the application is in, after up to an
 * hour). DISCORD_GUILD_ID is used only when `--guild` is not given.
 */
export function registerTarget(
	args: readonly string[],
	env: Record<string, string | undefined>
): RegisterTarget {
	if (args.includes("--dry-run")) {
		return { mode: "dry-run" };
	}
	const check = args.includes("--check");
	const clearGlobal = args.includes("--clear-global");
	const guildAt = args.indexOf("--guild");
	const guildId = guildAt >= 0 ? args[guildAt + 1] : env.DISCORD_GUILD_ID;
	if (guildAt >= 0 && !(guildId && SNOWFLAKE.test(guildId))) {
		return { error: "--guild must be followed by a Discord server id." };
	}
	if (guildId && !SNOWFLAKE.test(guildId)) {
		return { error: "DISCORD_GUILD_ID must be a Discord server id." };
	}
	if (clearGlobal && !guildId) {
		return {
			error:
				"--clear-global only goes with --guild (a global registration replaces the global list anyway).",
		};
	}
	if (check && clearGlobal) {
		return {
			error: "--check only reads; it cannot be combined with --clear-global.",
		};
	}
	const appId = env.DISCORD_APPLICATION_ID ?? env.DISCORD_CLIENT_ID;
	const token = env.DISCORD_BOT_TOKEN;
	const secret = env.DISCORD_CLIENT_SECRET;
	if (!(appId && SNOWFLAKE.test(appId))) {
		return {
			error:
				"Set DISCORD_APPLICATION_ID (the application id) and DISCORD_BOT_TOKEN or DISCORD_CLIENT_SECRET.",
		};
	}
	let auth: RegisterAuth;
	if (token) {
		auth = { kind: "bot", token };
	} else if (secret) {
		auth = { kind: "client", secret };
	} else {
		return {
			error:
				"Set DISCORD_APPLICATION_ID (the application id) and DISCORD_BOT_TOKEN or DISCORD_CLIENT_SECRET.",
		};
	}
	return {
		appId,
		auth,
		clearGlobal,
		guildId: guildId || undefined,
		mode: check ? "check" : "register",
	};
}
