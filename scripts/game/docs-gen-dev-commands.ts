/**
 * Developer command reference (titantf/titan#1258): one page per plugin
 * section under apps/fumadocs/content/docs/developer/commands, listing every
 * `RegConsoleCmd` / `RegAdminCmd` of the plugins in game/plugins.txt with its
 * parameters (docs-gen-dev-params.ts), the admin flag it needs and one
 * example. docs-gen.ts writes the pages and drift-checks them
 * (`bun run docs:gen --check`); the player page (commands.mdx) stays as is.
 */
import { PLAYER_PREFIX } from "./commands-site";
import { ADMIN_FLAGS, type Command, type Convar } from "./docs-gen";
import { consoleData } from "./docs-gen-console";
import { devConfigPages } from "./docs-gen-dev-config";
import {
	byPlugin,
	bySection,
	code,
	DEV_URL,
	folderFiles,
	type Page,
	slugOf,
	sourceLink,
	table,
	text,
} from "./docs-gen-dev-mdx";
import {
	type ArgRead,
	type CommandParams,
	commandParams,
	documentedArgs,
} from "./docs-gen-dev-params";

const GENERATOR = "docs-gen-dev-commands.ts";
const FOLDER = "commands";
const CHOICE_RE = /^<(?<first>[\w.-]+)\s*[|/]/u;
const OPTIONAL_RE = /^\[/u;
const NUMBER_RE = /^\d+$/u;

/** A command with its parameters, read once per generation. */
interface Row {
	command: Command;
	params: CommandParams;
	plugin: string;
}

const flagName = (letter: string) =>
	Object.entries(ADMIN_FLAGS).find(([, l]) => l === letter)?.[0] ?? letter;

/** `everyone` for RegConsoleCmd, else the flags as written in RegAdminCmd. */
function permission(admin: string | null): string {
	if (admin === null) {
		return "everyone";
	}
	return `${code([...admin].map(flagName).join("|"))} (${code(admin)})`;
}

const position = (r: ArgRead) =>
	NUMBER_RE.test(r.position) ? Number(r.position) : Number.MAX_SAFE_INTEGER;

function readLabel(r: ArgRead): string {
	let where = `arg ${code(r.position)}`;
	if (r.position === "all") {
		where = "all args";
	} else if (NUMBER_RE.test(r.position)) {
		where = `arg ${r.position}`;
	}
	const name = r.name ? ` → ${code(r.name)}` : "";
	const via = r.via ? ` (in ${code(r.via)})` : "";
	return `${where}${name}${via}`;
}

const sortedReads = (p: CommandParams) =>
	[...p.reads].sort((a, b) => position(a) - position(b));

/** The parameters cell: documented arguments, usage lines, GetCmdArg reads. */
function paramsCell(p: CommandParams): string {
	if (!p.found) {
		return "Callback not found in the plugin's sources";
	}
	const parts: string[] = [];
	if (p.helpArgs.length > 0) {
		parts.push(p.helpArgs.map(code).join(" "));
	} else {
		parts.push(...p.usages.map((u) => `usage: ${code(u)}`));
	}
	if (p.reads.length > 0) {
		parts.push(`reads ${sortedReads(p).map(readLabel).join(", ")}`);
	}
	return parts.length > 0 ? parts.join("<br />") : "No parameters";
}

/** An example argument: optional ones left out, a choice list's first entry. */
function exampleArg(token: string): string | null {
	if (OPTIONAL_RE.test(token)) {
		return null;
	}
	return CHOICE_RE.exec(token)?.groups?.first ?? token;
}

/** The command as typed (`!name` in chat for `sm_` commands) with its arguments. */
function example(c: Command, p: CommandParams): string {
	const [primary = ""] = c.names;
	let args = documentedArgs(p);
	if (args.length === 0) {
		// One placeholder per argument number, named after the variable it fills.
		const named = new Map<string, string>();
		for (const r of sortedReads(p)) {
			if (NUMBER_RE.test(r.position) && r.name && !named.has(r.position)) {
				named.set(r.position, `<${r.name}>`);
			}
		}
		args = [...named.values()];
	}
	const parts = args.map(exampleArg).filter((a): a is string => a !== null);
	return [PLAYER_PREFIX(primary), ...parts].join(" ");
}

function commandRow({ command: c, params }: Row): string[] {
	const [primary = "", ...aliases] = c.names;
	const also =
		aliases.length > 0 ? `<br />also ${aliases.map(code).join(", ")}` : "";
	const help = c.help ? `${text(c.help)}<br />` : "";
	return [
		`${code(primary)}${also}`,
		paramsCell(params),
		permission(c.admin),
		code(example(c, params)),
		`${help}${sourceLink(c.source)}`,
	];
}

const HEAD = ["Command", "Parameters", "Permission", "Example", "Description"];

function sectionPage(section: string, rows: Row[]): Page {
	const plugins = [...byPlugin(rows).keys()];
	const body = [
		`Commands registered by ${plugins.map(code).join(", ")} (${rows.length}). How the columns are read: [Commands](${DEV_URL}/${FOLDER}).`,
	];
	for (const [plugin, list] of byPlugin(rows)) {
		body.push(`## ${plugin}`, table(plugin, HEAD, list.map(commandRow)));
	}
	return {
		body,
		description: `The ${rows.length} commands of the ${section} plugins, with parameters, permission and an example.`,
		slug: slugOf(section),
		title: section,
	};
}

function indexPage(rows: Row[], sections: Map<string, Row[]>): Page {
	const flags = Object.entries(ADMIN_FLAGS)
		.map(([flag, letter]): [string, string, number] => [
			flag,
			letter,
			rows.filter((r) => r.command.admin?.includes(letter)).length,
		])
		.filter(([, , n]) => n > 0)
		.map(([flag, letter, n]) => [code(flag), code(letter), String(n)]);
	const everyone = rows.filter((r) => r.command.admin === null).length;
	return {
		body: [
			`Every command the titan.tf server plugins register (${rows.length} commands in ${sections.size} sections), generated from the plugin code. The player list is [Commands](/docs/commands).`,
			[
				"- **Parameters**: `<required>` and `[optional]` arguments from the help text, else the `Usage:` line the command prints. `reads arg 1 → name` is a `GetCmdArg` call in the callback (or a plugin function it calls) and the variable it fills; `all args` is `GetCmdArgString`. **No parameters**: the callback reads no argument.",
				"- **Permission**: **everyone** for `RegConsoleCmd`; for `RegAdminCmd` the `ADMFLAG_*` flags it is registered with and their admin letter. Every admin has every flag but root (`a` to `t`); no one has root (`z`) on the game servers (titantf/titan#1312).",
				"- **Example**: the command as typed in chat (`!name` for `sm_name`; console-only names as they are), optional arguments left out and the first entry of a choice list filled in.",
			].join("\n"),
			"## Sections",
			table(
				"command sections",
				["Section", "Plugins", "Commands"],
				[...sections].map(([section, list]) => [
					`[${text(section)}](${DEV_URL}/${FOLDER}/${slugOf(section)})`,
					[...byPlugin(list).keys()].map(code).join(", "),
					String(list.length),
				])
			),
			"## Admin flags",
			`${everyone} commands are open to everyone. The others are registered with these flags:`,
			table("admin flags", ["Flag", "Letter", "Commands"], flags),
		],
		description:
			"Every command of the titan.tf plugins with its parameters, permission and an example, by plugin section.",
		slug: "index",
		title: "Commands",
	};
}

/** The command reference files ([repo path, content]) for docs-gen.ts. */
export function devCommandPages(commands: Command[]): [string, string][] {
	const rows = commands.map(
		(command): Row => ({
			command,
			params: commandParams(command),
			plugin: command.plugin,
		})
	);
	const sections = bySection(rows);
	const pages = [
		indexPage(rows, sections),
		...[...sections].map(([section, list]) => sectionPage(section, list)),
	];
	const slugs = new Set(pages.map((p) => p.slug));
	if (slugs.size !== pages.length) {
		throw new Error(
			`docs-gen-dev: two command sections share a page name (${[...sections.keys()].join(", ")})`
		);
	}
	return folderFiles(FOLDER, "Commands", pages, GENERATOR);
}

/**
 * The command and config reference files and the data of the admin console
 * box, the one entry docs-gen.ts calls.
 */
export const devPages = (
	commands: Command[],
	convars: Convar[]
): [string, string][] => [
	...devCommandPages(commands),
	...devConfigPages(convars),
	...consoleData(commands, convars),
];
