// The !help menu's command pages (titan-players/help_pure.sp, #1192): the
// entry table is well formed, every entry runs a command that a plugin
// registers (or one of the few that plugins outside this repository add), and
// the "New players" table of the commands docs lists the Key page
// with the same lines.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { allCommands, OUTPUTS } from "./docs-gen";

const ROOT = join(import.meta.dir, "..", "..");
const PURE = "game/tf/addons/sourcemod/scripting/titan-players/help_pure.sp";
const SECTIONS_RE = /g_iHelpItemSection\[\] =\s*\{(?<list>[^}]*)\}/u;
const ACTIONS_RE = /g_sHelpItemActions\[\]\[\] =\s*\{(?<list>[^}]*)\}/u;
const LABELS_RE = /g_sHelpItemLabels\[\]\[\] =\s*\{(?<list>[^}]*)\}/u;
const SECTION_RE = /HELP_SECTION_(?<name>[A-Z]+)/gu;
const STRING_RE = /"(?<text>[^"]+)"/gu;
const ACTION_RE = /^(?:cmd|run):(?<command>sm_\w+)$/u;
const ROW_RE = /^\| (?<command>`![^|]+`) \| (?<text>[^|]+) \|$/u;
const BACKTICK_RE = /`/gu;
const CHAT_PREFIX_RE = /^!/u;
const PAGE_ITEMS = 7;
/**
 * Commands that neither docs-gen list holds: Ultimate Mapchooser (built from
 * its own source, compile-umc.sh), the ported plugins of game/server/plugins
 * and the plugins this repository does not hold (the Hub plugins of
 * TITAN_HUB_PLUGINS, third-party binaries). The menu leaves a command out on a
 * server that does not run it; naming each one here keeps a typo from passing.
 */
const NOT_IN_DOCS = new Set([
	"sm_rtv",
	"sm_nominate",
	"sm_pets",
	"sm_smug",
	"sm_robot",
	"sm_buildinghats",
	"sm_pitch",
	"sm_glow",
	"sm_ks",
]);

/** Every name (command or alias) of the website's command list. */
function siteCommandNames(): Set<string> {
	const rows = JSON.parse(
		readFileSync(join(ROOT, OUTPUTS.siteCommands), "utf8")
	) as { alias: string; command: string }[];
	const names = new Set<string>();
	for (const row of rows) {
		for (const name of [row.command, ...row.alias.split(",")]) {
			if (name.trim() !== "") {
				names.add(name.trim().replace(CHAT_PREFIX_RE, "sm_"));
			}
		}
	}
	return names;
}

function list(re: RegExp, item: RegExp, group: string): string[] {
	const source = readFileSync(join(ROOT, PURE), "utf8");
	const body = source.match(re)?.groups?.list;
	if (!body) {
		throw new Error(`${PURE}: ${re.source} not found`);
	}
	return [...body.matchAll(item)].map((m) => m.groups?.[group] ?? "");
}

interface Entry {
	command: string;
	label: string;
	section: string;
}

function entries(): Entry[] {
	const sections = list(SECTIONS_RE, SECTION_RE, "name");
	const actions = list(ACTIONS_RE, STRING_RE, "text");
	const labels = list(LABELS_RE, STRING_RE, "text");
	if (sections.length !== actions.length || actions.length !== labels.length) {
		throw new Error(
			`${PURE}: ${sections.length} pages, ${actions.length} actions and ${labels.length} lines`
		);
	}
	return actions.map((action, i) => {
		const command = action.match(ACTION_RE)?.groups?.command;
		if (!command) {
			throw new Error(`${PURE}: bad action "${action}"`);
		}
		return { command, label: labels[i] ?? "", section: sections[i] ?? "" };
	});
}

function docsRows(): [string, string][] {
	const page = readFileSync(join(ROOT, OUTPUTS.commandsMdx), "utf8");
	const start = page.indexOf("## New players");
	const end = page.indexOf("\n## ", start + 1);
	if (start === -1 || end === -1) {
		throw new Error(`${OUTPUTS.commandsMdx}: no "New players" section`);
	}
	return page
		.slice(start, end)
		.split("\n")
		.map((line) => line.match(ROW_RE)?.groups)
		.filter((g) => g !== undefined)
		.map((g) => [g.command.replace(BACKTICK_RE, ""), g.text.trim()]);
}

describe("!help command pages", () => {
	const all = entries();
	const commands = allCommands();

	test("every line names its command as typed in chat", () => {
		for (const { command, label } of all) {
			expect(label).toContain(`!${command.slice(3)}`);
		}
	});

	test("every entry runs a command a plugin registers", () => {
		const site = siteCommandNames();
		const missing = all
			.map((e) => e.command)
			.filter(
				(name) =>
					!(
						NOT_IN_DOCS.has(name) ||
						site.has(name) ||
						commands.some((c) => c.names.includes(name))
					)
			);
		expect(missing).toEqual([]);
	});

	test("Key Commands fit one page (keys 1-7)", () => {
		const keys = all.filter((e) => e.section === "KEY");
		expect(keys.length).toBeGreaterThan(0);
		expect(keys.length).toBeLessThanOrEqual(PAGE_ITEMS);
	});

	test("the docs table lists the Key Commands page in its order, with the same lines", () => {
		const expected = all
			.filter((e) => e.section === "KEY")
			.map((e): [string, string] => {
				const colon = e.label.indexOf(": ");
				return [e.label.slice(0, colon), e.label.slice(colon + 2)];
			});
		expect(docsRows()).toEqual(expected);
	});
});
