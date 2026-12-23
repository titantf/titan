// What the admin console box suggests (titantf/titan#1477): every command and
// setting of TF2, SourceMod and our plugins, the maps, who is on the chosen
// server, and what this staff member ran before. A name that holds a secret
// never gets in, and neither does an earlier command with one.
import {
	isSecretRcon,
	isSecretRconName,
	type RconCatalog,
	type RconContext,
	type RconEntry,
	type RconSource,
} from "@hype/contracts/staff-rcon";
import {
	mongoose,
	NewMapModel,
	RconCommandModel,
	ServerPluginsModel,
} from "@hype/db";
import { isSteamId64, toSteam3 } from "@hype/db/lib/steamid";

import siteCommands from "../commands.generated.json";
import { getLivePings } from "../live";
import {
	SOURCEMOD_CONSOLE,
	type SourceCommand,
	TF2_CONSOLE,
} from "./source-commands";
import titanConsole from "./titan-console.generated.json";

/** An entry before the server's plugins are known. */
interface CatalogRow extends SourceCommand {
	source: RconSource;
}

const RECENT_READ = 100;
const RECENT_MAX = 20;
/** "Staff only (admin flag m)." at the end of a line of the commands page. */
const STAFF_NOTE_RE = /\s*Staff only\b[^.]*\.$/;
const PLUGIN_FILE_RE = /^(?:.*\/)?(.+)\.smx$/;

const titanCommands: SourceCommand[] = titanConsole.commands.map((row) => ({
	args: row.args,
	defaultValue: null,
	description: row.description,
	name: row.name,
	plugin: row.plugin,
	values: [],
}));

const titanSettings: SourceCommand[] = titanConsole.convars.map((row) => ({
	args: "",
	defaultValue: row.default,
	description: row.description,
	name: row.name,
	plugin: row.plugin,
	values:
		row.min === "0" &&
		row.max === "1" &&
		(row.default === "0" || row.default === "1")
			? ["0", "1"]
			: [],
}));

/** Staff commands the commands page has from the live servers. */
const liveStaffCommands: SourceCommand[] = siteCommands
	.filter((row) => row.category === "Staff")
	.map((row) => {
		const [name = "", ...args] = row.command.split(" ");
		return {
			args: args.join(" "),
			defaultValue: null,
			description: row.description.replace(STAFF_NOTE_RE, ""),
			name,
			plugin: null,
			values: [],
		};
	});

const withSource =
	(source: RconSource) =>
	(row: SourceCommand): CatalogRow => ({ ...row, source });

/**
 * Every plugin that has each name (one setting can be in two of ours); none
 * for the game's own and for a plugin we don't know.
 */
const pluginsOf = new Map<string, string[]>();

/** Each name once; the first list that has it says what it does. */
const ROWS: CatalogRow[] = [
	...titanCommands.map(withSource("titan")),
	...titanSettings.map(withSource("titan")),
	...SOURCEMOD_CONSOLE.map(withSource("sourcemod")),
	...liveStaffCommands.map(withSource("titan")),
	...TF2_CONSOLE.map(withSource("tf2")),
].filter((row) => {
	if (isSecretRconName(row.name)) {
		return false;
	}
	const known = pluginsOf.get(row.name);
	pluginsOf.set(row.name, [
		...(known ?? []),
		...(row.plugin ? [row.plugin] : []),
	]);
	return !known;
});

/** Plugins running on the server, by file name; null before its first report. */
async function runningPlugins(serverId: string): Promise<Set<string> | null> {
	const doc = await ServerPluginsModel.findOne({ serverId })
		.select("plugins.file plugins.status reportedAt")
		.lean();
	if (!doc?.reportedAt) {
		return null;
	}
	return new Set(
		doc.plugins
			.filter((plugin) => plugin.status === "running")
			.map((plugin) =>
				(PLUGIN_FILE_RE.exec(plugin.file)?.[1] ?? plugin.file).toLowerCase()
			)
	);
}

function isMissing(name: string, running: Set<string> | null): boolean {
	const plugins = pluginsOf.get(name) ?? [];
	return (
		running !== null &&
		plugins.length > 0 &&
		!plugins.some((plugin) => running.has(plugin))
	);
}

/** Commands, settings and maps for one server. */
export async function rconCatalog(serverId: string): Promise<RconCatalog> {
	const [running, maps] = await Promise.all([
		runningPlugins(serverId),
		NewMapModel.distinct("map"),
	]);
	return {
		entries: ROWS.map(
			({ plugin: _plugin, ...row }): RconEntry => ({
				...row,
				missing: isMissing(row.name, running),
			})
		),
		maps: maps.sort(),
	};
}

/** Who is on the server, and the last commands this staff member ran. */
export async function rconContext(
	serverId: string,
	userId: string
): Promise<RconContext> {
	const [pings, commands] = await Promise.all([
		getLivePings(Date.now(), [new mongoose.Types.ObjectId(serverId)]),
		RconCommandModel.find({
			issuerJob: { $exists: false },
			issuerUserId: userId,
		})
			.sort({ createdAt: -1 })
			.limit(RECENT_READ)
			.select("command")
			.lean(),
	]);
	const players = pings
		.flatMap((ping) => ping.playerList)
		.map((player) => ({
			name: player.name ?? "",
			steam3: isSteamId64(player.steamId) ? toSteam3(player.steamId) : "",
		}))
		.filter((player) => player.name || player.steam3)
		.sort((a, b) => a.name.localeCompare(b.name));
	const recent = [...new Set(commands.map((row) => row.command))]
		.filter((command) => !isSecretRcon(command))
		.slice(0, RECENT_MAX);
	return { players, recent };
}
