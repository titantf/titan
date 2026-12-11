// Register (or update) the bot's slash commands with Discord.
//
//   DISCORD_APPLICATION_ID=<application id> DISCORD_BOT_TOKEN=<bot token> \
//     bun run register [--guild <server id> [--clear-global]] [--check] [--dry-run]
//
// DISCORD_CLIENT_SECRET (the application's OAuth2 client secret) works instead
// of the bot token.
//
// Global (no --guild) is the normal choice for the live bot: one list that
// shows in every server the application is in (Discord can take up to an hour).
// The commands must live in ONE list only: Discord shows a server's members the
// global list plus that server's list, so a command in both shows twice. So a
// global registration also empties every server list of this application, and
// --guild refuses while global commands exist (--clear-global empties them
// first). --check only reads and reports where a command shows twice.
// The bot token is used only here, from a trusted machine: the running bot
// never needs it.
import { COMMAND_DEFINITIONS } from "./definitions";
import { createDiscordApi } from "./discord-rest";
import { checkCommands, syncCommands } from "./register-sync";
import { registerTarget } from "./register-target";

const target = registerTarget(process.argv.slice(2), process.env);

if ("error" in target) {
	console.error(target.error);
	process.exit(2);
}
if (target.mode === "dry-run") {
	console.log(JSON.stringify(COMMAND_DEFINITIONS, null, 2));
	process.exit(0);
}

const slash = (names: string[]) =>
	names.map((n) => `/${n}`).join(" ") || "none";

try {
	const api = await createDiscordApi(target.auth, target.appId);

	if (target.mode === "check") {
		const report = await checkCommands(api, target.appId, target.guildId);
		console.log(`Global: ${slash(report.global)}`);
		for (const g of report.guilds) {
			console.log(`Server ${g.guildId}: ${slash(g.names)}`);
		}
		if (report.skipped > 0) {
			console.log(
				`${report.skipped} server(s) not readable (the application is not installed there).`
			);
		}
		for (const d of report.doubled) {
			console.error(
				`Shown twice in server ${d.guildId}: ${slash(d.names)}. Fix: bun run register (global), which empties the server list.`
			);
		}
		process.exit(report.doubled.length > 0 ? 1 : 0);
	}

	const result = await syncCommands(api, target, COMMAND_DEFINITIONS);
	if (!result.ok) {
		console.error(result.error);
		process.exit(2);
	}
	console.log(
		`Registered ${result.registered.length} commands (${result.scope}): ${slash(result.registered)}`
	);
	for (const c of result.cleared) {
		console.log(
			`Emptied the ${c.list} list (${c.count} commands) so nothing shows twice.`
		);
	}
	if (result.skipped > 0) {
		console.log(
			`${result.skipped} server(s) not readable (the application is not installed there).`
		);
	}
} catch (err) {
	console.error(err instanceof Error ? err.message : "Registration failed.");
	process.exit(1);
}
