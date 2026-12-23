/**
 * The staff commands and settings of the titan plugins as data for the admin
 * console box (Servers > RCON, titantf/titan#1477): it completes them while
 * staff type, so a new one shows up there without a second list. docs-gen.ts
 * writes the file and drift-checks it (`bun run docs:gen --check`).
 */
import { type Command, type Convar, commandArgs } from "./docs-gen";

export const CONSOLE_DATA =
	"apps/server/src/services/servers/rcon/titan-console.generated.json";

export function consoleData(
	commands: Command[],
	convars: Convar[]
): [string, string][] {
	const data = {
		commands: commands
			.filter((c) => c.admin !== null)
			.map((c) => ({
				args: commandArgs(c.help).join(" "),
				description: c.help,
				name: c.names[0] ?? "",
				plugin: c.plugin,
			})),
		convars: convars.map((v) => ({
			// A protected value is hidden from players: its default stays out too.
			default: v.protected ? null : v.default,
			description: v.description,
			max: v.max,
			min: v.min,
			name: v.name,
			plugin: v.plugin,
		})),
	};
	return [[CONSOLE_DATA, `${JSON.stringify(data, null, "\t")}\n`]];
}
