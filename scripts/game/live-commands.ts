/**
 * Commands of the live server that no titan plugin source registers: stock
 * SourceMod, Ultimate Mapchooser, the third-party plugins and the ported ones
 * the live server runs (titantf/titan#103). They come from the snapshot in
 * docs/game/live-commands/ (read from each plugin's source or docs, see its
 * README), so the site's /commands page lists them next to the commands
 * docs-gen reads from the titan plugins.
 *
 * Each table row is `| `sm_x` | [aliases |] type | flag | description | ...`.
 * Rows of type `server` (console hooks between plugins) are left out; type
 * `plus` is a Titan+ perk behind an admin flag, not a staff command; rows of
 * one section with the same type, flag and description are aliases of one
 * command. A row with no description is left out too: the page never shows a
 * command without saying what it does, and the command appears once its row
 * gets one.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type CommandSource, PLUS_CATEGORY } from "./commands-site";
import { ROOT } from "./plugin-deps";

export const LIVE_COMMAND_FILES = [
	"docs/game/live-commands/titan.md",
	"docs/game/live-commands/third-party.md",
	"docs/game/live-commands/server-plugins.md",
	"docs/game/live-commands/fight-plugins.md",
] as const;

/** The /commands type of the player commands of these plugins. */
export const LIVE_PLAYER_CATEGORY = "More server plugins";

const SECTION_RE = /^## (?<name>.+)$/u;
const NAME_RE = /`(?<name>sm_[^`]+)`/gu;
const FLAG_RE = /`(?<flag>[a-z])`/gu;
const EVERYONE_RE = /^none\b/u;
/** The pipe that opens and the one that closes a table row. */
const EDGE_PIPES_RE = /^\||\|$/gu;

interface Columns {
	aliases: number | null;
	description: number;
	flag: number;
	type: number;
}

/** Column positions from a table header (`Aliases` is in titan.md only). */
function columnsOf(header: string[]): Columns | null {
	const at = (name: string) => header.indexOf(name);
	const [type, flag, description] = [at("Type"), at("Flag"), at("Description")];
	if (at("Command") !== 0 || type < 0 || flag < 0 || description < 0) {
		return null;
	}
	const aliases = at("Aliases");
	return { aliases: aliases < 0 ? null : aliases, description, flag, type };
}

const cellsOf = (line: string) =>
	line
		.trim()
		.replace(EDGE_PIPES_RE, "")
		.split("|")
		.map((c) => c.trim());

const namesIn = (cell: string) =>
	[...cell.matchAll(NAME_RE)].map((m) => m.groups?.name ?? "");

/**
 * Admin flags as docs-gen writes them (`fn`), "" for staff whose flag the
 * plugin sets itself, null for everyone.
 */
function accessOf(type: string, flag: string): string | null {
	if (type === "player" || EVERYONE_RE.test(flag)) {
		return null;
	}
	return [...flag.matchAll(FLAG_RE)].map((m) => m.groups?.flag ?? "").join("");
}

/** The /commands type of a row, when it is not its plugin's section. */
function categoryOf(type: string, admin: string | null): string | undefined {
	if (type === "plus") {
		return PLUS_CATEGORY;
	}
	return admin === null ? LIVE_PLAYER_CATEGORY : undefined;
}

/** Player and staff commands of one snapshot file, aliases merged. */
export function parseLiveCommands(text: string): CommandSource[] {
	const byKey = new Map<string, CommandSource>();
	let section = "";
	let columns: Columns | null = null;
	for (const line of text.split("\n")) {
		const heading = SECTION_RE.exec(line)?.groups?.name;
		if (heading) {
			section = heading.trim();
			columns = null;
			continue;
		}
		if (!line.startsWith("|")) {
			columns = null;
			continue;
		}
		const cells = cellsOf(line);
		if (!columns) {
			columns = columnsOf(cells);
			continue;
		}
		const [first = ""] = namesIn(cells[0] ?? "");
		const type = cells[columns.type] ?? "";
		if (!first || type === "server") {
			continue;
		}
		const help = cells[columns.description] ?? "";
		if (!help) {
			continue;
		}
		const admin = accessOf(type, cells[columns.flag] ?? "");
		const aliases =
			columns.aliases === null ? [] : namesIn(cells[columns.aliases] ?? "");
		const key = [section, admin, help].join("\u0000");
		const existing = byKey.get(key);
		if (existing) {
			existing.names.push(first, ...aliases);
		} else {
			byKey.set(key, {
				admin,
				help,
				names: [first, ...aliases],
				plugin: section,
				section: categoryOf(type, admin),
			});
		}
	}
	return [...byKey.values()];
}

/**
 * The snapshot's commands that the titan plugins do not register (`known`
 * holds every name docs-gen read, lower case). A row is left out when any of
 * its names is known: the plugin source wins.
 */
export function liveOnlyCommands(known: ReadonlySet<string>): CommandSource[] {
	return LIVE_COMMAND_FILES.flatMap((file) =>
		parseLiveCommands(readFileSync(join(ROOT, file), "utf8"))
	).filter((c) => !c.names.some((n) => known.has(n.toLowerCase())));
}
