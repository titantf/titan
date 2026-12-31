/**
 * The site's /commands data, written by docs-gen.ts with the other game
 * references (the plugins are the source of truth):
 *
 *   - docs/game/server-commands.txt: player commands in the bulk-import
 *     format of POST /servers/admin/commands/bulk
 *     (`command|aliases|description|type`), used by `db:seed:demo`.
 *   - apps/server/src/services/servers/commands.generated.json: every player
 *     and staff command, plus the live server's commands no titan plugin
 *     registers (stock SourceMod and third-party plugins, live-commands.ts).
 *     The API syncs GET /api/servers/commands from it at
 *     each start (job `server-command-sync`), so a release that adds, changes
 *     or removes a command updates the list with no manual import
 *     (titantf/titan#103).
 */
import { PLUGIN_SECTIONS } from "./plugin-sections";

/** The fields of a docs-gen `Command` this file reads. */
export interface CommandSource {
	/**
	 * Single-letter SourceMod admin flags (`z` = root); "" = staff, with the
	 * flag set by the plugin itself; null = everyone.
	 */
	admin: string | null;
	help: string;
	names: string[];
	plugin: string;
	/** The /commands type of a player command, when not its plugin's section. */
	section?: string;
}

/** One row of GET /api/servers/commands (the `server_commands` collection). */
export interface SiteCommand {
	alias: string;
	category: string;
	command: string;
	description: string;
}

type Usage = (name: string, help: string) => string;

/** The /commands type of every staff command (one filter chip on the page). */
export const STAFF_CATEGORY = "Staff";
/** The /commands type of what only Titan+ members (and staff) can use. */
export const PLUS_CATEGORY = "Titan+";
/** The admin flag every Titan+ member has (custom6). */
const PLUS_FLAG = "t";

const SM_PREFIX_RE = /^sm_/u;
const LAST_ALIAS_RE = /,[^,]*$/u;
const SENTENCE_END_RE = /[.!?]$/u;
/** The `alias` field of a stored command holds at most 256 characters. */
const ALIAS_MAX = 256;

export const sectionOf = (plugin: string) => PLUGIN_SECTIONS[plugin] ?? plugin;

/** `sm_x` is typed as `!x` in chat; other names are listed as the console has them. */
export const PLAYER_PREFIX = (name: string) =>
	SM_PREFIX_RE.test(name) ? `!${name.replace(SM_PREFIX_RE, "")}` : name;

/**
 * The commands with the names a player reaches in chat. SourceMod runs `!x` as
 * the command `x` when a plugin has one, and only else as `sm_x`: `!em` is the
 * emote menu (`em`, titan-effects), not the backpack (`sm_em`, titan-items). A
 * command with both names (`tp`, `sm_tp`) keeps both.
 */
export function chatCommands<T extends CommandSource>(commands: T[]): T[] {
	const bare = new Map(
		commands.flatMap((c) =>
			c.names
				.filter((name) => !SM_PREFIX_RE.test(name))
				.map((name) => [name, c] as const)
		)
	);
	const reached = (c: T, name: string) =>
		(bare.get(name.replace(SM_PREFIX_RE, "")) ?? c) === c;
	return commands.map((c) =>
		c.admin === null
			? { ...c, names: c.names.filter((name) => reached(c, name)) }
			: c
	);
}

const clean = (s: string) => s.replaceAll("|", "/").trim();

/** The `command` field of a stored command holds at most 128 characters. */
const COMMAND_MAX = 128;
/** An argument with many choices, like `<escort/protect/.../stop>`. */
const LONG_CHOICE_RE =
	/(?<open>[<[])(?<first>[^/<>[\]]+)\/(?<second>[^/<>[\]]+)(?:\/[^/<>[\]]+){2,}(?<close>[>\]])/gu;

/**
 * The usage line as stored. One too long for the field keeps its first two
 * choices of each long argument (`<escort/protect/…>`); the description
 * still lists them all.
 */
function commandLine(usageLine: string): string {
	const line = clean(usageLine);
	return line.length > COMMAND_MAX
		? line.replace(LONG_CHOICE_RE, "$<open>$<first>/$<second>/…$<close>")
		: line;
}

function aliasList(aliases: string[]): string {
	const alias = aliases.join(", ");
	return alias.length > ALIAS_MAX
		? `${alias.slice(0, ALIAS_MAX - 4).replace(LAST_ALIAS_RE, "")}, …`
		: alias;
}

/** A player command as typed in chat (`!name`), filed under its plugin's section. */
function playerRow(c: CommandSource, usage: Usage): SiteCommand {
	const [primary = "", ...aliases] = c.names.map(PLAYER_PREFIX);
	return {
		alias: clean(aliasList(aliases)),
		category: c.section ?? sectionOf(c.plugin),
		command: commandLine(usage(primary, c.help)),
		description: clean(c.help),
	};
}

/** A staff command by its console name (`sm_name`), with the admin flag it needs. */
function staffRow(c: CommandSource, usage: Usage): SiteCommand {
	const [primary = "", ...aliases] = c.names;
	const help = clean(c.help);
	const access = c.admin
		? `Staff only (admin flag ${c.admin}).`
		: "Staff only.";
	const sentence = SENTENCE_END_RE.test(help) ? help : `${help}.`;
	return {
		alias: clean(aliasList(aliases)),
		category: STAFF_CATEGORY,
		command: commandLine(usage(primary, c.help)),
		description: help ? `${sentence} ${access}` : access,
	};
}

/** A perk behind the admin flag of Titan+ members, not a staff command. */
export const isPlus = (c: CommandSource) =>
	c.admin === PLUS_FLAG && (c.section ?? sectionOf(c.plugin)) === PLUS_CATEGORY;

/** The description of a Titan+ perk: what it does and who can use it. */
export function plusHelp(help: string): string {
	const sentence = SENTENCE_END_RE.test(help) ? help : `${help}.`;
	return `${sentence} Titan+ only.`;
}

/** A Titan+ perk behind an admin flag: members type it like a player command. */
function plusRow(c: CommandSource, usage: Usage): SiteCommand {
	const row = playerRow(c, usage);
	return { ...row, description: plusHelp(row.description) };
}

function siteRow(c: CommandSource, usage: Usage): SiteCommand {
	if (c.admin === null) {
		return playerRow(c, usage);
	}
	return isPlus(c) ? plusRow(c, usage) : staffRow(c, usage);
}

/** Bulk-import lines for POST /servers/admin/commands/bulk (player commands). */
export function renderServerCommands(
	commands: CommandSource[],
	usage: Usage
): string {
	return `${commands
		.filter((c) => c.admin === null)
		.map((c) => {
			const row = playerRow(c, usage);
			return [row.command, row.alias, row.description, row.category].join("|");
		})
		.join("\n")}\n`;
}

/**
 * Every player and staff command, in plugin order, for the /commands sync. A
 * command two plugins answer (game/collisions.allow.json) is listed once,
 * under the first: the stored list is keyed by the command.
 */
export function siteCommands(
	commands: CommandSource[],
	usage: Usage
): SiteCommand[] {
	const rows = new Map<string, SiteCommand>();
	for (const c of commands) {
		const row = siteRow(c, usage);
		const key = row.command.toLowerCase();
		if (!rows.has(key)) {
			rows.set(key, row);
		}
	}
	return [...rows.values()];
}

export const renderSiteCommands = (commands: CommandSource[], usage: Usage) =>
	`${JSON.stringify(siteCommands(commands, usage), null, "\t")}\n`;
