/**
 * Generated game references (the plugins are the source of truth):
 *
 *   - player commands  → apps/fumadocs/content/docs/commands.mdx (between the
 *     `generated:commands` markers; the rest of the page is hand-written)
 *   - staff commands   → docs/ops/staff-commands.md (RegAdminCmd + admin flag)
 *   - convars          → docs/game/CONVARS.md (CreateConVar)
 *   - /commands seed   → docs/game/server-commands.txt, the bulk-import format
 *     of POST /servers/admin/commands/bulk (`command|aliases|description|type`),
 *     used by `db:seed:demo` and pasted by root on the admin commands page.
 *   - /commands list   → apps/server/src/services/servers/commands.generated.json,
 *     every player and staff command plus the live server's stock and
 *     third-party ones (docs/game/live-commands); the API syncs the site's
 *     list from it at each start (titantf/titan#103, commands-site.ts).
 *
 * Each plugin of game/plugins.txt is walked through its include graph (like
 * spcomp), comments are stripped, and every `RegConsoleCmd` / `RegAdminCmd` /
 * `CreateConVar` call is read. A registration whose command name cannot be
 * resolved statically throws, so a new registration pattern fails the drift
 * check instead of silently disappearing from the docs.
 *
 *   bun scripts/game/docs-gen.ts          # rewrite the generated files
 *   bun scripts/game/docs-gen.ts --check  # exit 1 when a file is stale
 *
 * The check also runs as `bun run game:test` (scripts/game/docs-gen.test.ts,
 * CI `game` / backend job) and `bun run docs:check`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

import { toPosix } from "../lib/posix-path";
import {
	PLAYER_PREFIX,
	renderServerCommands,
	renderSiteCommands,
	sectionOf,
} from "./commands-site";
import { devPages } from "./docs-gen-dev-commands";
import { idPages } from "./docs-gen-ids";
import { nativePages } from "./docs-gen-natives";
import { liveOnlyCommands } from "./live-commands";
import { listedPlugins, ROOT, resolveInclude, SCRIPTING } from "./plugin-deps";

/* --------------------------------- sources -------------------------------- */

const INCLUDE_RE =
	/^\s*#\s*(?:try)?include\s*(?<bracket>[<"])(?<name>[^>"]+)[>"]/u;
const VENDOR_INCLUDE = join(SCRIPTING, "include");
const TITAN_INCLUDE = join(VENDOR_INCLUDE, "titan");

export interface SourceFile {
	/** Comment-free text (string literals kept, line breaks kept). */
	code: string;
	/** Path relative to the scripting directory. */
	rel: string;
}

/** Remove // and block comments, keeping strings and line numbers intact. */
export function stripComments(text: string): string {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const c = text[i];
		const next = text[i + 1];
		if (c === '"' || c === "'") {
			let j = i + 1;
			while (j < text.length && text[j] !== c && text[j] !== "\n") {
				j += text[j] === "\\" ? 2 : 1;
			}
			out += text.slice(i, j + 1);
			i = j + 1;
		} else if (c === "/" && next === "/") {
			while (i < text.length && text[i] !== "\n") {
				i += 1;
			}
		} else if (c === "/" && next === "*") {
			const end = text.indexOf("*/", i + 2);
			const stop = end === -1 ? text.length : end + 2;
			out += text.slice(i, stop).replace(/[^\n]/gu, " ");
			i = stop;
		} else {
			out += c;
			i += 1;
		}
	}
	return out;
}

/**
 * The plugin's own source files in include order: the main file and every
 * file it includes, except the stock SourceMod / third-party includes (the
 * titan includes are kept; they declare natives, not commands).
 */
export function pluginSources(pluginSource: string): SourceFile[] {
	const seen = new Set<string>();
	const files: SourceFile[] = [];
	const walk = (file: string) => {
		if (seen.has(file)) {
			return;
		}
		seen.add(file);
		const text = readFileSync(file, "utf8");
		const own =
			!file.startsWith(VENDOR_INCLUDE) || file.startsWith(TITAN_INCLUDE);
		if (own) {
			files.push({
				code: stripComments(text),
				rel: toPosix(relative(SCRIPTING, file)),
			});
		}
		for (const line of text.split("\n")) {
			const inc = line.match(INCLUDE_RE);
			if (inc) {
				const target = resolveInclude(file, inc[1] ?? "<", inc[2] ?? "");
				if (target) {
					walk(target);
				}
			}
		}
	};
	walk(join(SCRIPTING, pluginSource));
	return files;
}

/* --------------------------------- parsing -------------------------------- */

/** Split a call's argument list (from just after `(`) at top-level commas. */
export function readArgs(
	code: string,
	start: number
): { args: string[]; end: number } {
	const args: string[] = [];
	let depth = 0;
	let current = "";
	let i = start;
	while (i < code.length) {
		const c = code[i] ?? "";
		if (c === '"' || c === "'") {
			let j = i + 1;
			while (j < code.length && code[j] !== c) {
				j += code[j] === "\\" ? 2 : 1;
			}
			current += code.slice(i, j + 1);
			i = j + 1;
			continue;
		}
		if (c === "(" || c === "[" || c === "{") {
			depth += 1;
		} else if (c === ")" || c === "]" || c === "}") {
			if (depth === 0) {
				args.push(current.trim());
				return { args, end: i + 1 };
			}
			depth -= 1;
		} else if (c === "," && depth === 0) {
			args.push(current.trim());
			current = "";
			i += 1;
			continue;
		}
		current += c;
		i += 1;
	}
	throw new Error("unterminated argument list");
}

const LITERAL_RE = /"(?<body>(?:[^"\\]|\\.)*)"/gu;
const ONLY_LITERALS_RE = /^\s*(?:"(?:[^"\\]|\\.)*"\s*)+$/u;

const ESCAPE_RE = /\\(?<char>.)/gu;
const SP_EXT_RE = /\.sp$/u;

const unescapeLiteral = (s: string) => s.replace(ESCAPE_RE, "$1");

/** Value of a string-literal argument (adjacent literals joined), else null. */
export function literal(arg: string | undefined): string | null {
	if (!(arg && ONLY_LITERALS_RE.test(arg))) {
		return null;
	}
	return [...arg.matchAll(LITERAL_RE)]
		.map((m) => unescapeLiteral(m[1] ?? ""))
		.join("");
}

const literalsOf = (block: string) =>
	[...block.matchAll(LITERAL_RE)].map((m) => unescapeLiteral(m[1] ?? ""));

/** Top-level `{ … }` groups of an initializer body (without the outer braces). */
function braceGroups(body: string): string[] {
	const groups: string[] = [];
	let depth = 0;
	let start = -1;
	let i = 0;
	while (i < body.length) {
		const c = body[i];
		if (c === '"') {
			let j = i + 1;
			while (j < body.length && body[j] !== '"') {
				j += body[j] === "\\" ? 2 : 1;
			}
			i = j + 1;
			continue;
		}
		if (c === "{") {
			if (depth === 0) {
				start = i + 1;
			}
			depth += 1;
		} else if (c === "}") {
			depth -= 1;
			if (depth === 0) {
				groups.push(body.slice(start, i));
			}
		}
		i += 1;
	}
	return groups;
}

/** Initializer body of `ident[]…[] = { … }` declared in the file. */
function arrayInitializer(code: string, ident: string): string | null {
	const decl = new RegExp(`\\b${ident}\\s*(?:\\[[^\\]]*\\]\\s*)+=\\s*\\{`, "u");
	const m = decl.exec(code);
	if (!m) {
		return null;
	}
	const open = m.index + m[0].length;
	const { args, end } = readArgs(code, open);
	return args.length > 0 ? code.slice(open, end - 1) : null;
}

const lineOf = (code: string, index: number) =>
	code.slice(0, index).split("\n").length;

/* -------------------------------- commands -------------------------------- */

export interface Command {
	/** Single-letter SourceMod admin flags (`z` = root); null = everyone. */
	admin: string | null;
	callback: string;
	help: string;
	/** Registered names, the primary first. */
	names: string[];
	plugin: string;
	/** `file:line` of the first registration. */
	source: string;
}

export const ADMIN_FLAGS: Record<string, string> = {
	ADMFLAG_RESERVATION: "a",
	ADMFLAG_GENERIC: "b",
	ADMFLAG_KICK: "c",
	ADMFLAG_BAN: "d",
	ADMFLAG_UNBAN: "e",
	ADMFLAG_SLAY: "f",
	ADMFLAG_CHANGEMAP: "g",
	ADMFLAG_CONVARS: "h",
	ADMFLAG_CONFIG: "i",
	ADMFLAG_CHAT: "j",
	ADMFLAG_VOTE: "k",
	ADMFLAG_PASSWORD: "l",
	ADMFLAG_RCON: "m",
	ADMFLAG_CHEATS: "n",
	ADMFLAG_CUSTOM1: "o",
	ADMFLAG_CUSTOM2: "p",
	ADMFLAG_CUSTOM3: "q",
	ADMFLAG_CUSTOM4: "r",
	ADMFLAG_CUSTOM5: "s",
	ADMFLAG_CUSTOM6: "t",
	ADMFLAG_ROOT: "z",
};

function adminFlags(expr: string, where: string): string {
	const letters = expr.split("|").map((part) => {
		const letter = ADMIN_FLAGS[part.trim()];
		if (!letter) {
			throw new Error(`${where}: unknown admin flag expression "${expr}"`);
		}
		return letter;
	});
	return letters.join("");
}

interface Registration {
	help: string;
	names: string[];
	/** Distinguishes commands that share a callback and help text. */
	subkey: string;
}

const REG_RE = /\b(?<fn>RegConsoleCmd|RegAdminCmd)\s*\(/gu;
const INDEXED_RE =
	/^(?<name>\w+)\s*\[\s*\w+\s*\](?<zeroSubscript>\s*\[\s*0\s*\])?$/u;
const WEB_REGISTER_RE = /\bWeb_Register\s*\(/gu;

/**
 * Names behind a non-literal first argument. Handles `arr[i]` / `arr[i][0]`
 * over a string-array initializer of the same file, and the two table-driven
 * registrations (titan-server/links.sp, titan-store/web.sp).
 */
function resolveNames(
	file: SourceFile,
	nameArg: string,
	helpArg: string | undefined,
	where: string
): Registration[] {
	const name = literal(nameArg);
	if (name !== null) {
		return [{ help: literal(helpArg) ?? "", names: [name], subkey: "" }];
	}
	const m = INDEXED_RE.exec(nameArg);
	if (m?.[1] === "names" && file.rel === "titan-server/links.sp") {
		const body = arrayInitializer(file.code, "g_Links");
		return braceGroups(body ?? "").map((group) => {
			const [, commands = "", help = ""] = literalsOf(group);
			return { help, names: commands.split(" ").filter(Boolean), subkey: help };
		});
	}
	if (m?.[1] === "names" && file.rel === "titan-store/web.sp") {
		const regs: Registration[] = [];
		for (const call of file.code.matchAll(WEB_REGISTER_RE)) {
			const { args } = readArgs(file.code, (call.index ?? 0) + call[0].length);
			const [path, title, commands] = args.map(literal);
			if (path && title && commands) {
				regs.push({
					help: `Open the website's ${title} page (${path}) in the MOTD`,
					names: commands.split(",").filter(Boolean),
					subkey: path,
				});
			}
		}
		return regs;
	}
	if (m?.[1]) {
		const body = arrayInitializer(file.code, m[1]);
		if (body !== null) {
			const help = literal(helpArg) ?? "";
			if (m[2]) {
				// `arr[i][0]`: one command per row, the row's second string names it.
				return braceGroups(body).map((group) => {
					const [cmd = "", label = ""] = literalsOf(group);
					return {
						help: label ? `${help}: ${label}` : help,
						names: [cmd],
						subkey: label,
					};
				});
			}
			return [{ help, names: literalsOf(body), subkey: "" }];
		}
	}
	throw new Error(
		`${where}: cannot resolve the command name "${nameArg}" (teach scripts/game/docs-gen.ts this pattern)`
	);
}

const CALLBACK_PREFIX_RE = /^Command_/u;
const SM_PREFIX_RE = /^sm_/u;

function primaryFirst(names: string[], callback: string): string[] {
	const wanted = callback.replace(CALLBACK_PREFIX_RE, "").toLowerCase();
	const unique = [...new Set(names)];
	const primary = unique.find((n) => n.replace(SM_PREFIX_RE, "") === wanted);
	return primary ? [primary, ...unique.filter((n) => n !== primary)] : unique;
}

export function pluginCommands(pluginSource: string): Command[] {
	const plugin = pluginSource.replace(SP_EXT_RE, "");
	const byKey = new Map<string, Command>();
	for (const file of pluginSources(pluginSource)) {
		for (const call of file.code.matchAll(REG_RE)) {
			const index = (call.index ?? 0) + call[0].length;
			const where = `${file.rel}:${lineOf(file.code, index)}`;
			const { args } = readArgs(file.code, index);
			const admin = call[1] === "RegAdminCmd";
			const [nameArg = "", callback = ""] = args;
			const helpArg = admin ? args[3] : args[2];
			const flags = admin ? adminFlags(args[2] ?? "", where) : null;
			for (const reg of resolveNames(file, nameArg, helpArg, where)) {
				const key = [callback, reg.help, flags, reg.subkey].join("\u0000");
				const existing = byKey.get(key);
				if (existing) {
					existing.names.push(...reg.names);
				} else {
					byKey.set(key, {
						admin: flags,
						callback,
						help: reg.help,
						names: [...reg.names],
						plugin,
						source: where,
					});
				}
			}
		}
	}
	return [...byKey.values()].map((c) => ({
		...c,
		names: primaryFirst(c.names, c.callback),
	}));
}

export function allCommands(): Command[] {
	return listedPlugins().flatMap(pluginCommands);
}

const ARG_RE = /<[^<>]+>|\[[^[\]]+\]/gu;

/** `<required>` / `[optional]` arguments quoted in the help text. */
export function commandArgs(help: string): string[] {
	return help.match(ARG_RE) ?? [];
}

/* --------------------------------- convars -------------------------------- */

export interface Convar {
	configFile: string | null;
	default: string;
	description: string;
	max: string | null;
	min: string | null;
	name: string;
	plugin: string;
	protected: boolean;
	source: string;
}

const CONVAR_RE = /\bCreateConVar\s*\(/gu;
const DEFINE_STRING_RE =
	/^\s*#define\s+(?<name>\w+)\s+(?<value>"(?:[^"\\]|\\.)*")/gmu;
const AUTOEXEC_RE = /\bAutoExecConfig\s*\(\s*true\s*,\s*"(?<config>[^"]+)"/u;
const FLOAT_TRAILING_RE = /\.0$/u;

const bound = (has: string | undefined, value: string | undefined) =>
	has?.trim() === "true" ? (value ?? "").replace(FLOAT_TRAILING_RE, "") : null;

export function pluginConvars(pluginSource: string): Convar[] {
	const plugin = basename(pluginSource, ".sp");
	const files = pluginSources(pluginSource);
	const defines = new Map<string, string>();
	let configFile: string | null = null;
	for (const file of files) {
		for (const m of file.code.matchAll(DEFINE_STRING_RE)) {
			defines.set(m[1] ?? "", literal(m[2]) ?? "");
		}
		const auto = AUTOEXEC_RE.exec(file.code);
		if (auto?.[1]) {
			configFile = `cfg/sourcemod/${auto[1]}.cfg`;
		}
	}
	const out: Convar[] = [];
	for (const file of files) {
		for (const call of file.code.matchAll(CONVAR_RE)) {
			const index = (call.index ?? 0) + call[0].length;
			const where = `${file.rel}:${lineOf(file.code, index)}`;
			const { args } = readArgs(file.code, index);
			const name = literal(args[0]);
			const value = literal(args[1]) ?? defines.get(args[1] ?? "");
			if (name === null || value === undefined) {
				throw new Error(`${where}: CreateConVar arguments are not literal`);
			}
			out.push({
				configFile,
				default: value,
				description: literal(args[2]) ?? "",
				max: bound(args[6], args[7]),
				min: bound(args[4], args[5]),
				name,
				plugin,
				protected: (args[3] ?? "").includes("FCVAR_PROTECTED"),
				source: where,
			});
		}
	}
	return out;
}

export const allConvars = () => listedPlugins().flatMap(pluginConvars);

/** A server-own plugin (setup.sh builds it), for CONVARS.md only. */
const serverConvars = () =>
	pluginConvars("../../../../server/plugins/brofist.sp");

/* -------------------------------- rendering ------------------------------- */

const MDX_ESCAPE_RE = /[<>{}|\\]/gu;
const MD_CELL_RE = /[\\|]/gu;

/** Text for an MDX table cell (no JSX, no expressions, no column breaks). */
const mdxText = (s: string) => s.replace(MDX_ESCAPE_RE, (c) => `\\${c}`);
const mdText = (s: string) => s.replace(MD_CELL_RE, (c) => `\\${c}`);
/** Inline code for a table cell (a pipe would still split the column; a backslash is literal). */
const inlineCode = (s: string) => `\`${s.replaceAll("|", "\\|")}\``;

const usage = (name: string, help: string) =>
	[name, ...commandArgs(help)].join(" ");

function groupByPlugin<T extends { plugin: string }>(rows: T[]) {
	const groups = new Map<string, T[]>();
	for (const row of rows) {
		groups.set(row.plugin, [...(groups.get(row.plugin) ?? []), row]);
	}
	return groups;
}

export const COMMANDS_START =
	"{/* generated:commands:start — bun run docs:gen (scripts/game/docs-gen.ts); do not edit by hand */}";
export const COMMANDS_END = "{/* generated:commands:end */}";

/**
 * Names registered by more than one command (case-insensitive, like the
 * engine). SourceMod runs every hook of a shared command, so both handlers
 * fire and the player sees whichever menu drew last.
 */
export function sharedNames(commands: Command[]): Map<string, Command[]> {
	const byName = new Map<string, Command[]>();
	for (const c of commands) {
		for (const n of new Set(c.names.map((name) => name.toLowerCase()))) {
			byName.set(n, [...(byName.get(n) ?? []), c]);
		}
	}
	return new Map([...byName].filter(([, cs]) => cs.length > 1));
}

/** Intentional overlaps (`command:<name>`) of game/collisions.allow.json. */
function allowedCommandOverlaps(): Set<string> {
	const { allow } = JSON.parse(
		readFileSync(join(ROOT, "game/collisions.allow.json"), "utf8")
	) as { allow: Record<string, string> };
	return new Set(
		Object.keys(allow)
			.filter((k) => k.startsWith("command:"))
			.map((k) => k.slice("command:".length).toLowerCase())
	);
}

/** Throws when two commands share a name that is not allowlisted. */
export function assertOneOwnerPerName(
	commands: Command[],
	allowed: Set<string> = allowedCommandOverlaps()
): void {
	const shared = [...sharedNames(commands)].filter(([n]) => !allowed.has(n));
	if (shared.length > 0) {
		throw new Error(
			`command names registered by more than one handler (give each one owner, or allowlist it in game/collisions.allow.json): ${shared
				.map(([n, cs]) => `${n} (${cs.map((c) => c.source).join(", ")})`)
				.join("; ")}`
		);
	}
}

export function renderPlayerCommands(commands: Command[]): string {
	const player = commands.filter((c) => c.admin === null);
	const lines = [
		COMMANDS_START,
		"",
		`Every command the titan.tf server plugins register for players: ${player.length} commands, ${player.reduce((n, c) => n + c.names.length, 0)} names including aliases, grouped by feature. A \`!name\` command also works as \`/name\` (silent) or \`sm_name\` in the console; names without \`!\` are console commands. \`<argument>\` is required, \`[argument]\` optional.`,
		"",
	];
	for (const [plugin, rows] of groupByPlugin(player)) {
		lines.push(`### ${sectionOf(plugin)}`, "");
		lines.push("| Command | Aliases | Description |", "| --- | --- | --- |");
		for (const c of rows) {
			const [primary = "", ...aliases] = c.names.map(PLAYER_PREFIX);
			lines.push(
				`| ${inlineCode(usage(primary, c.help))} | ${aliases.map(inlineCode).join(", ")} | ${c.help ? mdxText(c.help) : ""} |`
			);
		}
		lines.push("");
	}
	lines.push(COMMANDS_END);
	return lines.join("\n");
}

export function renderStaffCommands(commands: Command[]): string {
	const staff = commands.filter((c) => c.admin !== null);
	const letters = Object.entries(ADMIN_FLAGS)
		.filter(([, l]) => staff.some((c) => c.admin?.includes(l)))
		.map(
			([flag, l]) => `\`${l}\` ${flag.replace("ADMFLAG_", "").toLowerCase()}`
		)
		.join(", ");
	const lines = [
		"<!-- Generated by scripts/game/docs-gen.ts (bun run docs:gen). Do not edit by hand. -->",
		"# Staff commands (titan-* plugins)",
		"",
		`Every \`RegAdminCmd\` of the plugins in \`game/plugins.txt\` (${staff.length} commands). Run them in the server console or chat (\`!name\` / \`/name\`) with an admin that has the listed flag; every admin has every flag but root (\`a\` to \`t\`), and no one has root (\`z\`) on the game servers (titantf/titan#1312). Flags used: ${letters}. Titan+ subscribers get \`r\` and \`t\` (custom4, custom6) from the website roles. Player commands are on the docs site (\`apps/fumadocs/content/docs/commands.mdx\`); the game-server runbook is [game-servers.md](game-servers.md).`,
		"",
	];
	for (const [plugin, rows] of groupByPlugin(staff)) {
		lines.push(`## ${plugin} (${sectionOf(plugin)})`, "");
		lines.push(
			"| Command | Aliases | Flag | Description |",
			"| --- | --- | --- | --- |"
		);
		for (const c of rows) {
			const [primary = "", ...aliases] = c.names;
			lines.push(
				`| ${inlineCode(usage(primary, c.help))} | ${aliases.map(inlineCode).join(", ")} | \`${c.admin}\` | ${mdText(c.help)} |`
			);
		}
		lines.push("");
	}
	return lines.join("\n");
}

export function renderConvars(convars: Convar[]): string {
	const lines = [
		"<!-- Generated by scripts/game/docs-gen.ts (bun run docs:gen). Do not edit by hand. -->",
		"# Convars of the titan-* plugins",
		"",
		`Every \`CreateConVar\` of the plugins in \`game/plugins.txt\` and of \`game/server/plugins/brofist.sp\` (${convars.length} convars). A plugin with a config file writes it with the defaults on first start (\`AutoExecConfig\`), and SourceMod runs those files **after** \`server.cfg\`: set such a convar in its plugin config file, the others in \`server.cfg\`. Example values per file: [titan-env.example.cfg](../../game/tf/cfg/titan-env.example.cfg); runbook: [game-servers.md](../ops/game-servers.md). **Every URL convar defaults to production (\`https://titan.tf\`, \`zeus.titan.tf\`)**: a staging or test server must override all of them.`,
		"",
	];
	for (const [plugin, rows] of groupByPlugin(convars)) {
		const config = rows[0]?.configFile;
		lines.push(
			`## ${plugin}`,
			"",
			config
				? `Config file: \`${config}\`.`
				: "No config file: set these in `server.cfg`.",
			""
		);
		lines.push(
			"| Convar | Default | Bounds | Description |",
			"| --- | --- | --- | --- |"
		);
		for (const v of rows) {
			const bounds =
				v.min === null && v.max === null
					? ""
					: `${v.min ?? "−∞"} … ${v.max ?? "∞"}`;
			const desc = v.protected
				? `${mdText(v.description)} (protected: value hidden from clients)`
				: mdText(v.description);
			lines.push(
				`| \`${v.name}\` | ${v.default === "" ? '`""`' : inlineCode(v.default)} | ${bounds} | ${desc} |`
			);
		}
		lines.push("");
	}
	return lines.join("\n");
}

/* ---------------------------------- files --------------------------------- */

export const OUTPUTS = {
	commandsMdx: "apps/fumadocs/content/docs/commands.mdx",
	convars: "docs/game/CONVARS.md",
	serverCommands: "docs/game/server-commands.txt",
	siteCommands: "apps/server/src/services/servers/commands.generated.json",
	staff: "docs/ops/staff-commands.md",
} as const;

function spliceGenerated(page: string, block: string): string {
	const start = page.indexOf(COMMANDS_START);
	const end = page.indexOf(COMMANDS_END);
	if (start === -1 || end === -1 || end < start) {
		throw new Error(
			`${OUTPUTS.commandsMdx}: the generated:commands markers are missing`
		);
	}
	return page.slice(0, start) + block + page.slice(end + COMMANDS_END.length);
}

/** Expected content of every generated file, by repo-relative path. */
export function generate(): Map<string, string> {
	const commands = allCommands();
	assertOneOwnerPerName(commands);
	const known = new Set(
		commands.flatMap((c) => c.names.map((n) => n.toLowerCase()))
	);
	const convars = allConvars();
	const page = readFileSync(join(ROOT, OUTPUTS.commandsMdx), "utf8");
	return new Map([
		[
			OUTPUTS.commandsMdx,
			spliceGenerated(page, renderPlayerCommands(commands)),
		],
		[OUTPUTS.staff, renderStaffCommands(commands)],
		[OUTPUTS.convars, renderConvars([...convars, ...serverConvars()])],
		[OUTPUTS.serverCommands, renderServerCommands(commands, usage)],
		[
			OUTPUTS.siteCommands,
			renderSiteCommands([...commands, ...liveOnlyCommands(known)], usage),
		],
		...idPages(),
		...nativePages(),
		...devPages(commands, convars),
	]);
}

/** Generated files whose committed content differs from the plugins. */
export function staleOutputs(): string[] {
	const stale: string[] = [];
	for (const [path, content] of generate()) {
		let current = "";
		try {
			current = readFileSync(join(ROOT, path), "utf8");
		} catch {
			// missing counts as stale
		}
		if (current !== content) {
			stale.push(path);
		}
	}
	return stale;
}

if (import.meta.main) {
	if (process.argv.includes("--check")) {
		const stale = staleOutputs();
		for (const path of stale) {
			console.error(`${path} is out of date: run bun run docs:gen`);
		}
		if (stale.length > 0) {
			process.exit(1);
		}
		console.log("docs-gen: commands, staff commands and convars are current");
	} else {
		for (const [path, content] of generate()) {
			mkdirSync(dirname(join(ROOT, path)), { recursive: true });
			writeFileSync(join(ROOT, path), content);
			console.log(`wrote ${path}`);
		}
	}
}
