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
 *   - Multi-Mod modes  → packages/contracts/src/staff-server-multi-mod.generated.ts,
 *     the game modes of game/custom/hub/map-cfg that staff import in the panel
 *     (multi-mod-modes.ts, titantf/titan#690).
 *   - Slender packs    → apps/fumadocs/content/docs/servers/game-modes.mdx
 *     (between its markers), which bosses each pack has (docs-gen-slender.ts).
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
import { dirname, join } from "node:path";

import {
	chatCommands,
	isPlus,
	renderServerCommands,
	renderSiteCommands,
} from "./commands-site";
import { allCommands, assertOneOwnerPerName } from "./docs-gen-commands";
import { allConvars, serverConvars } from "./docs-gen-convars";
import { devPages } from "./docs-gen-dev-commands";
import { idPages } from "./docs-gen-ids";
import { nativePages } from "./docs-gen-natives";
import { slenderPages } from "./docs-gen-slender";
import {
	COMMANDS_END,
	COMMANDS_START,
	renderConvars,
	renderPlayerCommands,
	renderStaffCommands,
	usage,
} from "./docs-gen-tables";
import { liveOnlyCommands } from "./live-commands";
import { MULTI_MOD_FILE, renderMultiModModes } from "./multi-mod-modes";
import { ROOT } from "./plugin-deps";

export {
	ADMIN_FLAGS,
	allCommands,
	assertOneOwnerPerName,
	type Command,
	commandArgs,
	pluginCommands,
	sharedNames,
} from "./docs-gen-commands";
export { allConvars, type Convar, pluginConvars } from "./docs-gen-convars";
export {
	literal,
	literalsOf,
	pluginSources,
	readArgs,
	type SourceFile,
	stripComments,
} from "./docs-gen-source";
export {
	COMMANDS_END,
	COMMANDS_START,
	renderConvars,
	renderPlayerCommands,
	renderStaffCommands,
} from "./docs-gen-tables";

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
	const inChat = chatCommands(commands);
	const liveOnly = liveOnlyCommands(known);
	const convars = allConvars();
	const page = readFileSync(join(ROOT, OUTPUTS.commandsMdx), "utf8");
	return new Map([
		[
			OUTPUTS.commandsMdx,
			spliceGenerated(
				page,
				renderPlayerCommands([...inChat, ...liveOnly.filter(isPlus)])
			),
		],
		[OUTPUTS.staff, renderStaffCommands(commands)],
		[OUTPUTS.convars, renderConvars([...convars, ...serverConvars()])],
		[OUTPUTS.serverCommands, renderServerCommands(inChat, usage)],
		[OUTPUTS.siteCommands, renderSiteCommands([...inChat, ...liveOnly], usage)],
		[MULTI_MOD_FILE, renderMultiModModes()],
		...idPages(),
		...nativePages(),
		...devPages(commands, convars),
		...slenderPages(),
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
